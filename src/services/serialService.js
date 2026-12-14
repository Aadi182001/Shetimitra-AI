/**
 * Web Serial API Manager for Arduino UNO R3 (ShetiMitra_Controller.ino).
 *
 * SAFETY PRINCIPLES:
 * - Pump is explicitly commanded OFF upon connection and before disconnection.
 * - Periodic PING heartbeat keeps Arduino safety watchdog satisfied while connected.
 * - No automatic pump restart on reconnect.
 */

export class ArduinoSerialService {
  constructor({ onSensorData, onStatusChange, onMessage, onError }) {
    this.onSensorData = onSensorData || (() => {});
    this.onStatusChange = onStatusChange || (() => {});
    this.onMessage = onMessage || (() => {});
    this.onError = onError || (() => {});

    this.port = null;
    this.reader = null;
    this.writer = null;
    this.isConnected = false;
    this.keepReading = false;
    this.heartbeatTimer = null;
    this.readLoopPromise = null;
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  async connect() {
    if (!ArduinoSerialService.isSupported()) {
      throw new Error('Web Serial API is not supported in this browser. Please use Google Chrome or Microsoft Edge.');
    }

    if (this.isConnected) return;

    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate: 9600 });

    this.writer = this.port.writable.getWriter();
    this.reader = this.port.readable.getReader();
    this.isConnected = true;
    this.keepReading = true;

    this.onStatusChange(true);
    this.onMessage('Connected to Arduino UNO R3 at 9600 baud.');

    // Listen for unexpected USB unplugging
    this.port.addEventListener('disconnect', () => {
      this.handleUnexpectedDisconnect();
    });

    // Safety: ensure pump is OFF immediately when connecting
    await this.sendCommand('PUMP:OFF');

    // Start keep-alive heartbeat for Arduino's 5s communication watchdog
    this.startHeartbeat();

    // Start background serial read loop
    this.readLoopPromise = this.readLoop();
  }

  async disconnect() {
    if (!this.isConnected && !this.port) return;

    // Best-effort safety command before closing port
    try {
      if (this.writer) {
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
    this.onError('USB connection lost! Arduino safety timer will ensure pump is OFF.');
  }

  async cleanup() {
    this.keepReading = false;
    this.isConnected = false;

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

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
    }

    this.onStatusChange(false);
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
    if (!this.isConnected || !this.writer) {
      return false;
    }
    const encoder = new TextEncoder();
    const payload = encoder.encode(`${command.trim()}\n`);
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
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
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
        this.onError(`Serial read error: ${err.message}`);
        await this.cleanup();
      }
    }
  }

  parseLine(line) {
    // Example: SENSOR:RAW=642,PCT=42,VALID=1,PUMP=OFF
    if (line.startsWith('SENSOR:')) {
      const body = line.slice('SENSOR:'.length);
      const pairs = body.split(',');
      const parsed = {};

      for (const pair of pairs) {
        const [k, v] = pair.split('=');
        if (k && v !== undefined) {
          parsed[k.trim()] = v.trim();
        }
      }

      const raw = Number(parsed.RAW);
      const pct = Number(parsed.PCT);
      const valid = parsed.VALID === '1';
      const hwPumpOn = parsed.PUMP === 'ON';

      this.onSensorData({
        raw: Number.isFinite(raw) ? raw : null,
        moisturePct: Number.isFinite(pct) ? pct : null,
        valid,
        hwPumpOn,
        receivedAt: Date.now()
      });
      return;
    }

    if (line.startsWith('SAFETY:')) {
      this.onError(`Arduino Safety Alert: ${line}`);
      return;
    }

    if (line.startsWith('ACK:') || line.startsWith('STATUS:')) {
      this.onMessage(`Arduino: ${line}`);
    }
  }
}
