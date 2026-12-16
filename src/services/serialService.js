/**
 * Web Serial API Manager for Arduino UNO R3 (ShetiMitra_Controller.ino).
 *
 * TELEMETRY & SAFETY PRINCIPLES:
 * - Reads real soil moisture & relay telemetry over USB Serial at 9600 baud.
 * - Parses SENSOR, EVENT, ALERT, SAFETY, ACK, and STATUS/startup messages cleanly.
 * - Strict command whitelist: only PUMP:ON, PUMP:OFF, PING, BUZZ:ALERT, BUZZ:OK.
 * - Sends PUMP:OFF on connect and disconnect; keeps PING heartbeat active (~1.5s).
 * - Ensures single-open lock protection and complete reader/writer/port cleanup.
 */

export const ALLOWED_SERIAL_COMMANDS = new Set([
  'PUMP:ON',
  'PUMP:OFF',
  'PING',
  'BUZZ:ALERT',
  'BUZZ:OK'
]);

/**
 * Pure line parser for Arduino serial telemetry.
 * Exported for unit testing and reuse.
 *
 * Supported formats:
 *   SENSOR:RAW=406,PCT=88,VALID=1,PUMP=OFF,STATE=MOISTURE_OK
 *   EVENT:PUMP_STARTED / EVENT:PUMP_STOPPED
 *   ALERT:COMM_LOST_PUMP_OFF / ALERT:PUMP_TIMEOUT_10S_PUMP_OFF
 *   SAFETY:...
 *   ACK:PUMP_ON / ACK:PUMP_OFF / ACK:PONG
 *   STATUS:... / startup text
 */
export function parseSerialLine(rawLine, now = Date.now()) {
  const line = String(rawLine || '').trim();
  if (!line) return null;

  if (line.startsWith('SENSOR:')) {
    const body = line.slice('SENSOR:'.length).trim();
    if (!body) {
      return { kind: 'malformed', rawLine: line, receivedAt: now };
    }

    const pairs = body.split(',');
    const parsed = {};
    for (const pair of pairs) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const k = pair.slice(0, eqIdx).trim().toUpperCase();
      const v = pair.slice(eqIdx + 1).trim();
      if (k && v !== '') {
        parsed[k] = v;
      }
    }

    const hasRaw = parsed.RAW !== undefined && /^-?\d+(\.\d+)?$/.test(parsed.RAW);
    const hasPct = parsed.PCT !== undefined && /^-?\d+(\.\d+)?$/.test(parsed.PCT);
    const rawNum = hasRaw ? Number(parsed.RAW) : NaN;
    const pctNum = hasPct ? Number(parsed.PCT) : NaN;

    const rawInRange = Number.isFinite(rawNum) && rawNum >= 0 && rawNum <= 1023;
    const pctInRange = Number.isFinite(pctNum) && pctNum >= 0 && pctNum <= 100;
    const validFlag = parsed.VALID === '1';
    const valid = validFlag && rawInRange && pctInRange;

    let hwPumpOn = null;
    if (parsed.PUMP === 'ON') hwPumpOn = true;
    else if (parsed.PUMP === 'OFF') hwPumpOn = false;

    const arduinoState = parsed.STATE || null;

    return {
      kind: 'sensor',
      raw: rawInRange ? Math.round(rawNum) : null,
      moisturePct: valid ? Math.round(pctNum) : null,
      valid,
      hwPumpOn,
      arduinoState,
      rawLine: line,
      receivedAt: now
    };
  }

  if (line.startsWith('EVENT:')) {
    const type = line.slice('EVENT:'.length).trim();
    if (!type) return { kind: 'malformed', rawLine: line, receivedAt: now };
    return {
      kind: 'event',
      type,
      rawLine: line,
      receivedAt: now
    };
  }

  if (line.startsWith('ALERT:')) {
    const code = line.slice('ALERT:'.length).trim();
    if (!code) return { kind: 'malformed', rawLine: line, receivedAt: now };
    return {
      kind: 'alert',
      code,
      rawLine: line,
      receivedAt: now
    };
  }

  if (line.startsWith('SAFETY:')) {
    const code = line.slice('SAFETY:'.length).trim();
    return {
      kind: 'safety',
      code: code || line,
      rawLine: line,
      receivedAt: now
    };
  }

  if (line.startsWith('ACK:')) {
    const code = line.slice('ACK:'.length).trim();
    return {
      kind: 'ack',
      code: code || line,
      message: line,
      rawLine: line,
      receivedAt: now
    };
  }

  if (line.startsWith('STATUS:')) {
    return {
      kind: 'status',
      message: line,
      rawLine: line,
      receivedAt: now
    };
  }

  return {
    kind: 'startup_or_text',
    message: line,
    rawLine: line,
    receivedAt: now
  };
}

/**
 * Translates Web Serial DOMExceptions into clear user-facing messages.
 */
export function formatSerialError(err) {
  const name = err?.name || '';
  const msg = String(err?.message || err || 'Unknown serial error.');

  if (name === 'NotFoundError') {
    return 'No Arduino port selected. Click Connect Arduino and pick your USB device (e.g., COM7).';
  }
  if (name === 'SecurityError' || name === 'NotAllowedError') {
    return 'Permission denied to access the USB serial port. Please allow serial access in your browser.';
  }
  if (
    name === 'InvalidStateError' ||
    msg.toLowerCase().includes('already open') ||
    msg.toLowerCase().includes('in use')
  ) {
    return 'Serial port is already occupied by another program (such as Arduino IDE Serial Monitor). Close it and try again.';
  }
  if (name === 'NetworkError' || name === 'NotReadableError') {
    return 'Could not open or read the selected COM port. Check the USB cable, ensure 9600 baud is supported, and verify Arduino is plugged in.';
  }
  return msg;
}

export class ArduinoSerialService {
  constructor({
    onSensorData,
    onEvent,
    onAlert,
    onAck,
    onStatusChange,
    onMessage,
    onError,
    enableHeartbeat = true
  } = {}) {
    this.onSensorData = onSensorData || (() => {});
    this.onEvent = onEvent || (() => {});
    this.onAlert = onAlert || (() => {});
    this.onAck = onAck || (() => {});
    this.onStatusChange = onStatusChange || (() => {});
    this.onMessage = onMessage || (() => {});
    this.onError = onError || (() => {});
    this.enableHeartbeat = enableHeartbeat;

    this.port = null;
    this.portLabel = '';
    this.reader = null;
    this.writer = null;
    this.isConnected = false;
    this.isConnecting = false;
    this.keepReading = false;
    this.heartbeatTimer = null;
    this.readLoopPromise = null;
    this._onPortDisconnect = null;
  }

  static isSupported(serialApi = typeof navigator !== 'undefined' ? navigator.serial : undefined) {
    return Boolean(serialApi && typeof serialApi.requestPort === 'function');
  }

  static isAllowedCommand(command) {
    return ALLOWED_SERIAL_COMMANDS.has(String(command || '').trim().toUpperCase());
  }

  static describePort(port) {
    try {
      const info = port?.getInfo?.();
      if (info && (info.usbVendorId !== undefined || info.usbProductId !== undefined)) {
        const vid = info.usbVendorId !== undefined ? `0x${info.usbVendorId.toString(16).padStart(4, '0')}` : '----';
        const pid = info.usbProductId !== undefined ? `0x${info.usbProductId.toString(16).padStart(4, '0')}` : '----';
        return `Arduino USB (${vid}:${pid})`;
      }
    } catch {
      // Ignore getInfo errors
    }
    return 'Selected Arduino USB device';
  }

  async connect(serialApi = typeof navigator !== 'undefined' ? navigator.serial : undefined) {
    if (!ArduinoSerialService.isSupported(serialApi)) {
      throw new Error(
        'Web Serial API is not supported in this browser. Please open ShetiMitra AI in Google Chrome or Microsoft Edge.'
      );
    }

    // Prevent opening multiple readers/ports simultaneously
    if (this.isConnecting || this.isConnected) {
      throw new Error('Arduino serial connection is already active or connecting.');
    }

    this.isConnecting = true;
    try {
      const port = await serialApi.requestPort();
      if (!port) {
        throw new Error('No serial port selected.');
      }

      if (port.readable?.locked || port.writable?.locked) {
        throw new Error('Serial port is already occupied by an active reader or writer.');
      }

      await port.open({ baudRate: 9600 });

      this.port = port;
      this.portLabel = ArduinoSerialService.describePort(port);
      this.reader = port.readable ? port.readable.getReader() : null;
      this.writer = port.writable ? port.writable.getWriter() : null;

      if (!this.reader) {
        await this.cleanup();
        throw new Error('Selected serial port does not provide a readable data stream.');
      }

      this.isConnected = true;
      this.keepReading = true;

      this._onPortDisconnect = () => {
        this.handleUnexpectedDisconnect();
      };
      if (typeof port.addEventListener === 'function') {
        port.addEventListener('disconnect', this._onPortDisconnect);
      }

      this.onStatusChange(true, { portLabel: this.portLabel });
      this.onMessage(`Connected to ${this.portLabel} at 9600 baud.`);

      // Safety: force pump OFF immediately on connection
      await this.sendCommand('PUMP:OFF').catch(() => {});

      if (this.enableHeartbeat) {
        this.startHeartbeat();
      }

      // Start background serial read loop
      this.readLoopPromise = this.readLoop();
    } catch (err) {
      await this.cleanup({ silentStatus: true });
      throw new Error(formatSerialError(err));
    } finally {
      this.isConnecting = false;
    }
  }

  async disconnect() {
    if (!this.isConnected && !this.port) return;

    // Best-effort safety stop before closing port
    try {
      if (this.isConnected && this.writer) {
        await this.sendCommand('PUMP:OFF');
      }
    } catch {
      // Ignore write error if already unplugged
    }

    await this.cleanup();
    this.onMessage('Disconnected from Arduino.');
  }

  async handleUnexpectedDisconnect() {
    await this.cleanup();
    this.onError('Arduino USB cable disconnected or port lost. Arduino watchdog ensures relay turns OFF.');
  }

  async cleanup({ silentStatus = false } = {}) {
    const wasConnected = this.isConnected || this.port !== null;
    this.keepReading = false;
    this.isConnected = false;

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (this.port && this._onPortDisconnect && typeof this.port.removeEventListener === 'function') {
      try {
        this.port.removeEventListener('disconnect', this._onPortDisconnect);
      } catch {
        // Ignore listener removal errors
      }
    }
    this._onPortDisconnect = null;

    try {
      if (this.reader) {
        await this.reader.cancel();
        this.reader.releaseLock();
      }
    } catch {
      // Ignore reader cleanup errors
    } finally {
      this.reader = null;
    }

    try {
      if (this.writer) {
        this.writer.releaseLock();
      }
    } catch {
      // Ignore writer cleanup errors
    } finally {
      this.writer = null;
    }

    try {
      if (this.port) {
        await this.port.close();
      }
    } catch {
      // Ignore port close errors
    } finally {
      this.port = null;
      this.portLabel = '';
    }

    if (!silentStatus && wasConnected) {
      this.onStatusChange(false, { portLabel: '' });
    }
  }

  startHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (this.isConnected) {
        this.sendCommand('PING').catch(() => {});
      }
    }, 1500);
  }

  async sendCommand(command) {
    const cleanCmd = String(command || '').trim().toUpperCase();

    if (!ALLOWED_SERIAL_COMMANDS.has(cleanCmd)) {
      this.onMessage(`Blocked non-whitelisted serial command: "${command}"`);
      return false;
    }

    if (!this.isConnected || !this.writer) {
      return false;
    }

    const encoder = new TextEncoder();
    const payload = encoder.encode(`${cleanCmd}\n`);
    await this.writer.write(payload);
    return true;
  }

  async readLoop() {
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (this.keepReading && this.reader) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) {
          const text = typeof value === 'string' ? value : decoder.decode(value, { stream: true });
          buffer += text;
          if (buffer.length > 4096) {
            buffer = buffer.slice(-1024);
          }
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (line) {
              this.parseLine(line);
            }
          }
        }
      }
    } catch (err) {
      if (this.keepReading) {
        this.onError(`Serial read error: ${formatSerialError(err)}`);
        await this.cleanup();
      }
    }
  }

  parseLine(line) {
    const parsed = parseSerialLine(line);
    if (!parsed) return null;

    if (parsed.kind === 'sensor') {
      this.onSensorData(parsed);
      return parsed;
    }

    if (parsed.kind === 'event') {
      this.onEvent(parsed);
      this.onMessage(`Arduino Event: ${parsed.type}`);
      return parsed;
    }

    if (parsed.kind === 'alert' || parsed.kind === 'safety') {
      this.onAlert(parsed);
      this.onError(`Arduino Alert: ${parsed.code}`);
      return parsed;
    }

    if (parsed.kind === 'ack') {
      this.onAck(parsed);
      this.onMessage(`Arduino Ack: ${parsed.code}`);
      return parsed;
    }

    if (parsed.kind === 'malformed') {
      this.onMessage(`Ignored malformed serial line: ${parsed.rawLine}`);
      return parsed;
    }

    this.onMessage(`Arduino: ${parsed.message}`);
    return parsed;
  }
}
