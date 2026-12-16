import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ArduinoSerialService,
  parseSerialLine,
  formatSerialError
} from '../src/services/serialService.js';

test('parseSerialLine parses valid SENSOR telemetry with STATE and PUMP', () => {
  const res = parseSerialLine('SENSOR:RAW=406,PCT=88,VALID=1,PUMP=OFF,STATE=MOISTURE_OK', 1000);
  assert.equal(res.kind, 'sensor');
  assert.equal(res.raw, 406);
  assert.equal(res.moisturePct, 88);
  assert.equal(res.valid, true);
  assert.equal(res.hwPumpOn, false);
  assert.equal(res.arduinoState, 'MOISTURE_OK');
  assert.equal(res.receivedAt, 1000);
});

test('parseSerialLine parses dry and pump-active telemetry', () => {
  const res = parseSerialLine('SENSOR:RAW=890,PCT=14,VALID=1,PUMP=ON,STATE=IRRIGATING');
  assert.equal(res.kind, 'sensor');
  assert.equal(res.raw, 890);
  assert.equal(res.moisturePct, 14);
  assert.equal(res.valid, true);
  assert.equal(res.hwPumpOn, true);
  assert.equal(res.arduinoState, 'IRRIGATING');
});

test('parseSerialLine rejects VALID=0 or out-of-range/corrupted SENSOR values without fake readings', () => {
  const invalidFlag = parseSerialLine('SENSOR:RAW=10,PCT=55,VALID=0,PUMP=OFF,STATE=SENSOR_FAULT');
  assert.equal(invalidFlag.kind, 'sensor');
  assert.equal(invalidFlag.valid, false);
  assert.equal(invalidFlag.moisturePct, null);

  const badPct = parseSerialLine('SENSOR:RAW=400,PCT=145,VALID=1,PUMP=OFF');
  assert.equal(badPct.kind, 'sensor');
  assert.equal(badPct.valid, false);
  assert.equal(badPct.moisturePct, null);

  const nonNumeric = parseSerialLine('SENSOR:RAW=NaN,PCT=abc,VALID=1,PUMP=OFF');
  assert.equal(nonNumeric.kind, 'sensor');
  assert.equal(nonNumeric.valid, false);
  assert.equal(nonNumeric.raw, null);
  assert.equal(nonNumeric.moisturePct, null);

  const emptyBody = parseSerialLine('SENSOR:');
  assert.equal(emptyBody.kind, 'malformed');
});

test('parseSerialLine distinguishes EVENT, ALERT, and startup messages from SENSOR lines', () => {
  const started = parseSerialLine('EVENT:PUMP_STARTED');
  assert.equal(started.kind, 'event');
  assert.equal(started.type, 'PUMP_STARTED');

  const stopped = parseSerialLine('EVENT:PUMP_STOPPED');
  assert.equal(stopped.kind, 'event');
  assert.equal(stopped.type, 'PUMP_STOPPED');

  const alert = parseSerialLine('ALERT:PUMP_TIMEOUT_LOCKOUT_RESET_ARDUINO_TO_CLEAR');
  assert.equal(alert.kind, 'alert');
  assert.equal(alert.code, 'PUMP_TIMEOUT_LOCKOUT_RESET_ARDUINO_TO_CLEAR');

  const startup = parseSerialLine('ShetiMitra Arduino Booting...');
  assert.equal(startup.kind, 'startup_or_text');
});

test('ArduinoSerialService handles chunked serial streams, events, alerts, and cleanup with mocked port', async () => {
  const encoder = new TextEncoder();
  const chunks = [
    encoder.encode('Booting Arduino...\r\nSENSOR:RAW=40'),
    encoder.encode('6,PCT=88,VALID=1,PUMP=OFF,STATE=MOISTURE_OK\r\n'),
    encoder.encode('EVENT:PUMP_STARTED\n'),
    encoder.encode('SENSOR:RAW=820,PCT=20,VALID=1,PUMP=ON,STATE=DRY_IRRIGATING\n'),
    encoder.encode('ALERT:PUMP_TIMEOUT_LOCKOUT_RESET_ARDUINO_TO_CLEAR\n')
  ];

  let chunkIdx = 0;
  let readerReleased = false;
  let readerCanceled = false;
  let writerReleased = false;
  let portClosed = false;
  const written = [];
  const listeners = {};

  const mockReader = {
    async read() {
      if (chunkIdx < chunks.length) {
        return { value: chunks[chunkIdx++], done: false };
      }
      return new Promise((resolve) => {
        mockReader._resolveDone = () => resolve({ value: undefined, done: true });
      });
    },
    async cancel() {
      readerCanceled = true;
      mockReader._resolveDone?.();
    },
    releaseLock() {
      readerReleased = true;
    }
  };

  const mockWriter = {
    async write(chunk) {
      written.push(new TextDecoder().decode(chunk));
    },
    releaseLock() {
      writerReleased = true;
    }
  };

  const mockPort = {
    openedOptions: null,
    getInfo() {
      return { usbVendorId: 0x2341, usbProductId: 0x0043 };
    },
    async open(opts) {
      mockPort.openedOptions = opts;
    },
    async close() {
      portClosed = true;
    },
    addEventListener(evt, fn) {
      listeners[evt] = fn;
    },
    removeEventListener(evt, fn) {
      if (listeners[evt] === fn) delete listeners[evt];
    },
    readable: { locked: false, getReader: () => mockReader },
    writable: { locked: false, getWriter: () => mockWriter }
  };

  const mockSerialApi = {
    async requestPort() {
      return mockPort;
    }
  };

  const sensors = [];
  const events = [];
  const alerts = [];
  const statuses = [];

  const svc = new ArduinoSerialService({
    onSensorData: (d) => sensors.push(d),
    onEvent: (e) => events.push(e),
    onAlert: (a) => alerts.push(a),
    onStatusChange: (connected, meta) => statuses.push({ connected, meta })
  });

  await svc.connect(mockSerialApi);
  assert.equal(mockPort.openedOptions.baudRate, 9600);
  assert.equal(svc.isConnected, true);

  // Prevent simultaneous double-open
  await assert.rejects(() => svc.connect(mockSerialApi), /already active/);

  // Wait briefly for readLoop to consume all mocked chunks
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(sensors.length, 2);
  assert.equal(sensors[0].raw, 406);
  assert.equal(sensors[0].moisturePct, 88);
  assert.equal(sensors[0].arduinoState, 'MOISTURE_OK');
  assert.equal(sensors[1].hwPumpOn, true);

  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'PUMP_STARTED');

  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].code, 'PUMP_TIMEOUT_LOCKOUT_RESET_ARDUINO_TO_CLEAR');

  // Ensure PUMP commands are blocked at software level
  assert.equal(await svc.sendCommand('PUMP:ON'), false);
  assert.equal(await svc.sendCommand('PUMP:OFF'), false);
  assert.equal(written.length, 0);

  // Test clean disconnect releases locks and port
  await svc.disconnect();
  assert.equal(svc.isConnected, false);
  assert.equal(readerCanceled, true);
  assert.equal(readerReleased, true);
  assert.equal(writerReleased, true);
  assert.equal(portClosed, true);
  assert.equal(statuses.at(-1).connected, false);
});

test('ArduinoSerialService handles errors and unexpected USB disconnect cleanly', async () => {
  const svc = new ArduinoSerialService();
  await assert.rejects(() => svc.connect(undefined), /Web Serial API is not supported/);

  const busyApi = {
    async requestPort() {
      return { readable: { locked: true }, writable: { locked: false } };
    }
  };
  await assert.rejects(() => svc.connect(busyApi), /already occupied/);

  assert.match(formatSerialError({ name: 'NotFoundError' }), /No Arduino port selected/);
  assert.match(formatSerialError({ name: 'SecurityError' }), /Permission denied/);
  assert.match(formatSerialError({ name: 'InvalidStateError' }), /already occupied/);
});
