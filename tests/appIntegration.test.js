import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TRANSLATIONS } from '../src/data/translations.js';
import { DEFAULT_SETTINGS } from '../src/services/storageService.js';
import { buildSimulatedWeather } from '../src/services/weatherService.js';
import { parseSerialLine } from '../src/services/serialService.js';
import { evaluateFarmDecision, RECOMMENDATION_CODES } from '../src/engine/decisionEngine.js';
import { WaterFlowManager, FLOW_STATES } from '../src/engine/waterFlowManager.js';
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
});

test('Hardware Mode decision engine evaluates live Arduino telemetry + simulated weather presets', () => {
  const dryTelemetry = parseSerialLine('SENSOR:RAW=860,PCT=18,VALID=1,PUMP=OFF,STATE=DRY');
  const wetTelemetry = parseSerialLine('SENSOR:RAW=406,PCT=88,VALID=1,PUMP=OFF,STATE=MOISTURE_OK');
  const moistTelemetry = parseSerialLine('SENSOR:RAW=520,PCT=58,VALID=1,PUMP=OFF,STATE=MOISTURE_OK');
  const invalidTelemetry = parseSerialLine('SENSOR:RAW=0,PCT=0,VALID=0,PUMP=OFF,STATE=FAULT');

  const clearWeather = buildSimulatedWeather('clear', 'Pune');
  const heavyRain = buildSimulatedWeather('heavy_rain', 'Pune');

  const dryClear = evaluateFarmDecision({
    moisturePct: dryTelemetry.moisturePct,
    sensorValid: dryTelemetry.valid,
    weather: clearWeather,
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });
  assert.equal(dryClear.code, RECOMMENDATION_CODES.IRRIGATE_NOW);

  const dryRain = evaluateFarmDecision({
    moisturePct: dryTelemetry.moisturePct,
    sensorValid: dryTelemetry.valid,
    weather: heavyRain,
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });
  assert.equal(dryRain.code, RECOMMENDATION_CODES.WAIT_FOR_RAIN);

  const moistClear = evaluateFarmDecision({
    moisturePct: moistTelemetry.moisturePct,
    sensorValid: moistTelemetry.valid,
    weather: clearWeather,
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });
  assert.equal(moistClear.code, RECOMMENDATION_CODES.MOISTURE_SUFFICIENT);

  const wetDrain = evaluateFarmDecision({
    moisturePct: wetTelemetry.moisturePct,
    sensorValid: wetTelemetry.valid,
    weather: clearWeather,
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });
  assert.equal(wetDrain.code, RECOMMENDATION_CODES.CHECK_DRAINAGE);

  const badSensor = evaluateFarmDecision({
    moisturePct: invalidTelemetry.moisturePct,
    sensorValid: invalidTelemetry.valid,
    weather: clearWeather,
    cropId: 'cotton',
    stageId: 'flowering',
    soilId: 'black'
  });
  assert.equal(badSensor.code, RECOMMENDATION_CODES.INSUFFICIENT_DATA);
});

test('Simulation Mode WaterFlowManager still works across all 6 scenarios', async () => {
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
      irrigationDurationSec: 3,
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
