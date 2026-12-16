import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TRANSLATIONS } from '../src/data/translations.js';
import { DEFAULT_SETTINGS, loadSettings } from '../src/services/storageService.js';
import { buildSimulatedWeather } from '../src/services/weatherService.js';
import { parseSerialLine } from '../src/services/serialService.js';
import { evaluateFarmDecision, RECOMMENDATION_CODES } from '../src/engine/decisionEngine.js';
import {
  WaterFlowManager,
  FLOW_STATES,
  FIXED_IRRIGATION_SEC
} from '../src/engine/waterFlowManager.js';
import { DEMO_SCENARIOS } from '../src/demo/scenarios.js';

test('index.html has all DOM IDs referenced by src/main.js and translations match', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const mainJs = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const idRefs = [...mainJs.matchAll(/el\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(idRefs.length > 40);
  for (const id of new Set(idRefs)) {
    assert.ok(html.includes(`id="${id}"`), `Missing DOM id in index.html: ${id}`);
  }

  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  const mrKeys = Object.keys(TRANSLATIONS.mr).sort();
  assert.deepEqual(enKeys, mrKeys);
  assert.equal(DEFAULT_SETTINGS.operatingMode, 'suggestion');
  assert.equal(DEFAULT_SETTINGS.irrigationDurationSec, 10);
  assert.equal(FIXED_IRRIGATION_SEC, 10);
});

test('loadSettings enforces fixed 10s duration even if old storage has longer value', () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: () => JSON.stringify({ irrigationDurationSec: 45, operatingMode: 'auto' }),
    setItem: () => {}
  };
  try {
    const loaded = loadSettings();
    assert.equal(loaded.irrigationDurationSec, 10);
    assert.equal(loaded.operatingMode, 'auto');
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('Test A: Suggestion Mode waits for farmer approval, runs 10s pump cycle, then stops', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });

  const dryTelemetry = parseSerialLine('SENSOR:RAW=860,PCT=18,VALID=1,PUMP=OFF,STATE=DRY_NEED_WATER');
  const decision = evaluateFarmDecision({
    moisturePct: dryTelemetry.moisturePct,
    sensorValid: dryTelemetry.valid,
    weather: buildSimulatedWeather('clear', 'Pune'),
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });
  assert.equal(decision.code, RECOMMENDATION_CODES.IRRIGATE_NOW);

  const pumpLog = [];
  const wf = new WaterFlowManager({
    onStateChange: () => {},
    onPumpControl: async (on, reason) => pumpLog.push({ on, reason }),
    onLog: () => {}
  });

  await wf.evaluateFlow({
    decision,
    lakePct: 80,
    wellPct: 85,
    operatingMode: 'suggestion',
    lakeRefillDurationSec: 6,
    onLakeRefilled: () => {}
  });

  // Pump remains OFF before approval
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.WAITING_APPROVAL);
  assert.equal(wf.getSnapshot().pumpRunning, false);
  assert.equal(pumpLog.at(-1).on, false);

  // Farmer approves
  await wf.approveAndStartIrrigation();
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.IRRIGATING);
  assert.equal(wf.getSnapshot().remainingSec, 10);
  assert.equal(pumpLog.at(-1).on, true);

  // Repeated sensor reading mid-cycle must NOT restart the 10s timer
  t.mock.timers.tick(3000);
  assert.equal(wf.getSnapshot().remainingSec, 7);
  await wf.evaluateFlow({
    decision,
    lakePct: 80,
    wellPct: 85,
    operatingMode: 'suggestion',
    lakeRefillDurationSec: 6,
    onLakeRefilled: () => {}
  });
  assert.equal(wf.getSnapshot().remainingSec, 7);

  // Remaining 7 seconds complete -> turns OFF automatically
  t.mock.timers.tick(7000);
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.COMPLETED);
  assert.equal(wf.getSnapshot().pumpRunning, false);
  assert.equal(pumpLog.at(-1).on, false);
  wf.clearTimers();
});

test('Test B: Automatic AI Mode starts 10s cycle automatically and locks against repeated restarts', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });

  const dryTelemetry = parseSerialLine('SENSOR:RAW=860,PCT=18,VALID=1,PUMP=OFF,STATE=DRY_NEED_WATER');
  const decision = evaluateFarmDecision({
    moisturePct: dryTelemetry.moisturePct,
    sensorValid: dryTelemetry.valid,
    weather: buildSimulatedWeather('clear', 'Pune'),
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });

  const pumpLog = [];
  const wf = new WaterFlowManager({
    onStateChange: () => {},
    onPumpControl: async (on, reason) => pumpLog.push({ on, reason }),
    onLog: () => {}
  });

  // On reconnect, safety lock keeps pump OFF until fresh telemetry clears it
  wf.engageReconnectSafetyLock();
  await wf.evaluateFlow({
    decision,
    lakePct: 80,
    wellPct: 85,
    operatingMode: 'auto',
    lakeRefillDurationSec: 6,
    onLakeRefilled: () => {}
  });
  assert.equal(wf.getSnapshot().pumpRunning, false, 'Reconnect lock keeps pump OFF until cleared');

  // Fresh telemetry clears reconnect safety lock -> Automatic mode starts 10s cycle
  wf.clearReconnectSafetyLock();
  await wf.evaluateFlow({
    decision,
    lakePct: 80,
    wellPct: 85,
    operatingMode: 'auto',
    lakeRefillDurationSec: 6,
    onLakeRefilled: () => {}
  });
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.IRRIGATING);
  assert.equal(wf.getSnapshot().remainingSec, 10);
  assert.equal(pumpLog.at(-1).on, true);

  // Finish 10s cycle
  t.mock.timers.tick(10000);
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.COMPLETED);
  assert.equal(pumpLog.at(-1).on, false);

  // New sensor readings while soil is still dry MUST NOT restart pump automatically
  const onCountBefore = pumpLog.filter((p) => p.on).length;
  await wf.evaluateFlow({
    decision,
    lakePct: 80,
    wellPct: 85,
    operatingMode: 'auto',
    lakeRefillDurationSec: 6,
    onLakeRefilled: () => {}
  });
  assert.equal(wf.getSnapshot().pumpRunning, false);
  assert.equal(pumpLog.filter((p) => p.on).length, onCountBefore);
  wf.clearTimers();
});

test('Tests C, D, E: Rain expected, sufficient moisture, and insufficient water keep pump OFF', async () => {
  const dryDecisionRain = evaluateFarmDecision({
    moisturePct: 18,
    sensorValid: true,
    weather: buildSimulatedWeather('heavy_rain', 'Pune'),
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });
  assert.equal(dryDecisionRain.code, RECOMMENDATION_CODES.WAIT_FOR_RAIN);

  const moistDecision = evaluateFarmDecision({
    moisturePct: 58,
    sensorValid: true,
    weather: buildSimulatedWeather('clear', 'Pune'),
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });
  assert.equal(moistDecision.code, RECOMMENDATION_CODES.MOISTURE_SUFFICIENT);

  const dryClear = evaluateFarmDecision({
    moisturePct: 18,
    sensorValid: true,
    weather: buildSimulatedWeather('clear', 'Pune'),
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });

  const wf = new WaterFlowManager({
    onStateChange: () => {},
    onPumpControl: async () => {},
    onLog: () => {}
  });

  // Test C & D in Auto mode
  for (const dec of [dryDecisionRain, moistDecision]) {
    await wf.evaluateFlow({
      decision: dec,
      lakePct: 80,
      wellPct: 85,
      operatingMode: 'auto',
      lakeRefillDurationSec: 6,
      onLakeRefilled: () => {}
    });
    assert.equal(wf.getSnapshot().flowState, FLOW_STATES.IDLE);
    assert.equal(wf.getSnapshot().pumpRunning, false);
  }

  // Test E: Lake low + Well low
  await wf.evaluateFlow({
    decision: dryClear,
    lakePct: 12,
    wellPct: 10,
    operatingMode: 'auto',
    lakeRefillDurationSec: 6,
    onLakeRefilled: () => {}
  });
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.INSUFFICIENT_WATER);
  assert.equal(wf.getSnapshot().pumpRunning, false);
  wf.clearTimers();
});

test('Test F & Manual Stop: Emergency Stop and Stop Pump halt countdown and prevent auto-restart', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });

  const dryClear = evaluateFarmDecision({
    moisturePct: 18,
    sensorValid: true,
    weather: buildSimulatedWeather('clear', 'Pune'),
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });

  const pumpEvents = [];
  const wf = new WaterFlowManager({
    onStateChange: () => {},
    onPumpControl: async (on, reason) => pumpEvents.push({ on, reason }),
    onLog: () => {}
  });

  await wf.evaluateFlow({
    decision: dryClear,
    lakePct: 80,
    wellPct: 85,
    operatingMode: 'auto',
    lakeRefillDurationSec: 6,
    onLakeRefilled: () => {}
  });
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.IRRIGATING);

  // Manual Stop
  await wf.stopManually({ userInitiated: true });
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.STOPPED_BY_FARMER);
  assert.equal(wf.getSnapshot().pumpRunning, false);
  assert.equal(pumpEvents.at(-1).on, false);

  // Re-trigger via farmer approval, then trigger Emergency Stop
  await wf.approveAndStartIrrigation();
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.IRRIGATING);
  await wf.triggerEmergencyStop();
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.EMERGENCY_STOPPED);
  assert.equal(wf.getSnapshot().pumpRunning, false);
  assert.equal(pumpEvents.at(-1).on, false);

  // New evaluations cannot start pump while emergency lock is active
  await wf.evaluateFlow({
    decision: dryClear,
    lakePct: 80,
    wellPct: 85,
    operatingMode: 'auto',
    lakeRefillDurationSec: 6,
    onLakeRefilled: () => {}
  });
  assert.equal(wf.getSnapshot().flowState, FLOW_STATES.EMERGENCY_STOPPED);
  assert.equal(wf.getSnapshot().pumpRunning, false);
  wf.clearTimers();
});

test('Simulation Mode WaterFlowManager preserves all 6 exhibition scenarios', async () => {
  for (const sc of DEMO_SCENARIOS) {
    const dec = evaluateFarmDecision({
      moisturePct: sc.moisturePct,
      sensorValid: true,
      weather: buildSimulatedWeather(sc.weatherPreset, 'Demo'),
      cropId: sc.cropId,
      stageId: sc.stageId,
      soilId: sc.soilId
    });
    const wf = new WaterFlowManager({
      onStateChange: () => {},
      onPumpControl: async () => {},
      onLog: () => {}
    });
    await wf.evaluateFlow({
      decision: dec,
      lakePct: sc.lakePct,
      wellPct: sc.wellPct,
      operatingMode: 'auto',
      lakeRefillDurationSec: 3,
      onLakeRefilled: () => {}
    });
    const flowState = wf.getSnapshot().flowState;
    wf.clearTimers();

    if (sc.number === 1 || sc.number === 4) assert.equal(flowState, FLOW_STATES.IRRIGATING);
    if (sc.number === 2 || sc.number === 3) assert.equal(flowState, FLOW_STATES.IDLE);
    if (sc.number === 5) assert.equal(flowState, FLOW_STATES.REFILLING_LAKE);
    if (sc.number === 6) assert.equal(flowState, FLOW_STATES.INSUFFICIENT_WATER);
  }
});
