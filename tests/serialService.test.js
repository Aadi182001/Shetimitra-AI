import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ArduinoSerialService,
  ALLOWED_SERIAL_COMMANDS,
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

test('parseSerialLine distinguishes EVENT, ALERT, ACK, and startup messages from SENSOR lines', () => {
  const started = parseSerialLine('EVENT:PUMP_STARTED');
  assert.equal(started.kind, 'event');
  assert.equal(started.type, 'PUMP_STARTED');

  const stopped = parseSerialLine('EVENT:PUMP_STOPPED');
  assert.equal(stopped.kind, 'event');
  assert.equal(stopped.type, 'PUMP_STOPPED');

  const alert = parseSerialLine('ALERT:PUMP_TIMEOUT_10S_PUMP_OFF');
  assert.equal(alert.kind, 'alert');
  assert.equal(alert.code, 'PUMP_TIMEOUT_10S_PUMP_OFF');

  const ackOn = parseSerialLine('ACK:PUMP_ON');
  assert.equal(ackOn.kind, 'ack');
  assert.equal(ackOn.code, 'PUMP_ON');

  const ackPong = parseSerialLine('ACK:PONG');
  assert.equal(ackPong.kind, 'ack');
  assert.equal(ackPong.code, 'PONG');

  const startup = parseSerialLine('STATUS:READY,PUMP=OFF,STATE=STANDBY');
  assert.equal(startup.kind, 'status');
});

test('ArduinoSerialService whitelists outgoing commands, enables PING heartbeat, and cleans up on disconnect', async () => {
  const encoder = new TextEncoder();
  const chunks = [
    encoder.encode('STATUS:READY,PUMP=OFF,STATE=STANDBY\r\nSENSOR:RAW=40'),
    encoder.encode('6,PCT=88,VALID=1,PUMP=OFF,STATE=MOISTURE_OK\r\n'),
    encoder.encode('ACK:PUMP_ON\nEVENT:PUMP_STARTED\n'),
    encoder.encode('SENSOR:RAW=820,PCT=20,VALID=1,PUMP=ON,STATE=IRRIGATING\n'),
    encoder.encode('ALERT:PUMP_TIMEOUT_10S_PUMP_OFF\n')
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
  const acks = [];
  const statuses = [];

  const svc = new ArduinoSerialService({
    onSensorData: (d) => sensors.push(d),
    onEvent: (e) => events.push(e),
    onAlert: (a) => alerts.push(a),
    onAck: (k) => acks.push(k),
    onStatusChange: (connected, meta) => statuses.push({ connected, meta }),
    enableHeartbeat: true
  });

  await svc.connect(mockSerialApi);
  assert.equal(mockPort.openedOptions.baudRate, 9600);
  assert.equal(svc.isConnected, true);
  assert.ok(svc.heartbeatTimer !== null, 'PING heartbeat timer should start on connect');

  // On connect, PUMP:OFF is sent as safety safeguard
  assert.equal(written[0], 'PUMP:OFF\n');

  // Prevent simultaneous double-open
  await assert.rejects(() => svc.connect(mockSerialApi), /already active/);

  await new Promise((r) => setTimeout(r, 30));

  assert.equal(sensors.length, 2);
  assert.equal(sensors[0].raw, 406);
  assert.equal(sensors[0].moisturePct, 88);
  assert.equal(sensors[1].hwPumpOn, true);

  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'PUMP_STARTED');

  assert.equal(acks.length, 1);
  assert.equal(acks[0].code, 'PUMP_ON');

  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].code, 'PUMP_TIMEOUT_10S_PUMP_OFF');

  // Whitelisted commands succeed; arbitrary commands are blocked
  assert.equal(await svc.sendCommand('PUMP:ON'), true);
  assert.equal(await svc.sendCommand('BUZZ:OK'), true);
  assert.equal(await svc.sendCommand('ARBITRARY:CMD'), false);
  assert.equal(await svc.sendCommand('DIGITAL_WRITE:7:0'), false);
  assert.ok(written.includes('PUMP:ON\n'));
  assert.ok(written.includes('BUZZ:OK\n'));
  assert.ok(!written.some((w) => w.includes('ARBITRARY') || w.includes('DIGITAL_WRITE')));
  assert.deepEqual([...ALLOWED_SERIAL_COMMANDS].sort(), ['BUZZ:ALERT', 'BUZZ:OK', 'PING', 'PUMP:OFF', 'PUMP:ON']);

  // Disconnect sends PUMP:OFF and releases locks and port
  await svc.disconnect();
  assert.equal(written.at(-1), 'PUMP:OFF\n');
  assert.equal(svc.isConnected, false);
  assert.equal(readerCanceled, true);
  assert.equal(readerReleased, true);
  assert.equal(writerReleased, true);
  assert.equal(portClosed, true);
  assert.equal(statuses.at(-1).connected, false);
});

test('ArduinoSerialService handles unexpected USB disconnect and error cases cleanly', async () => {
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

test('Arduino firmware enforces D7 Active-LOW relay, 10s independent timeout, and 5s comm watchdog', () => {
  const ino = fs.readFileSync(
    new URL('../ShetiMitra_Controller/ShetiMitra_Controller.ino', import.meta.url),
    'utf8'
  );
  assert.match(ino, /RELAY_PIN\s*=\s*7/);
  assert.match(ino, /RELAY_ON\s*=\s*LOW/);
  assert.match(ino, /RELAY_OFF\s*=\s*HIGH/);
  assert.match(ino, /COMM_TIMEOUT_MS\s*=\s*5000/);
  assert.match(ino, /MAX_PUMP_RUNTIME_MS\s*=\s*10000/);
  // Repeated PUMP:ON does not extend timer because pumpStartTime is inside if (!pumpIsOn)
  assert.match(ino, /if\s*\(!pumpIsOn\)\s*\{[\s\S]*pumpStartTime\s*=\s*now/);
  assert.match(ino, /ALERT:COMM_LOST_PUMP_OFF/);
  assert.match(ino, /ALERT:PUMP_TIMEOUT_10S_PUMP_OFF/);
});
