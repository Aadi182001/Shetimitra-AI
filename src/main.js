import './style.css';
import { CROPS, SOIL_TYPES } from './data/crops.js';
import { TRANSLATIONS } from './data/translations.js';
import { loadSettings, saveSettings } from './services/storageService.js';
import { fetchWeatherForLocation, buildSimulatedWeather } from './services/weatherService.js';
import { ArduinoSerialService } from './services/serialService.js';
import { evaluateFarmDecision, RECOMMENDATION_CODES } from './engine/decisionEngine.js';
import {
  WaterFlowManager,
  FLOW_STATES,
  LAKE_MIN_PCT,
  WELL_MIN_PCT
} from './engine/waterFlowManager.js';
import { DEMO_SCENARIOS } from './demo/scenarios.js';

// ============================================================================
// Application State
// ============================================================================
const settings = loadSettings();

const state = {
  lang: settings.lang || 'en',
  cropId: settings.cropId || 'cotton',
  soilId: settings.soilId || 'black',
  stageId: settings.stageId || 'flowering',
  locationQuery: settings.locationQuery || 'Pune',
  operatingMode: settings.operatingMode || 'suggestion', // Default: 'suggestion' | 'auto'
  irrigationDurationSec: settings.irrigationDurationSec || 10,
  lakeRefillDurationSec: settings.lakeRefillDurationSec || 6,

  // Primary Application Mode: 'sim' (Simulation Mode - default) | 'hw' (Hardware Mode)
  sensorSourceMode: 'sim',
  arduinoConnected: false,
  hwSensor: {
    raw: null,
    moisturePct: null,
    valid: false,
    hwPumpOn: false,
    receivedAt: 0
  },

  // Simulated Field & Water Tanks (Well & Lake always remain simulated)
  simMoisturePct: 22,
  simLakePct: 80,
  simWellPct: 85,
  activeScenarioId: null,

  // Weather Data (Live Open-Meteo or Simulated preset in Simulation Mode)
  weatherPreset: 'live', // 'live' | 'clear' | 'light_rain' | 'heavy_rain'
  liveWeather: null,
  weatherError: '',
  currentDecision: null,
  pumpCommandedOn: false
};

// ============================================================================
// DOM Helper & Console Logger
// ============================================================================
const el = (id) => document.getElementById(id);

function logEvent(message, level = 'info') {
  const prefix = `[ShetiMitra ${level.toUpperCase()}]`;
  if (level === 'danger') {
    console.error(prefix, message);
  } else if (level === 'warning') {
    console.warn(prefix, message);
  } else {
    console.info(prefix, message);
  }
}

// ============================================================================
// Services & Water Flow Manager
// ============================================================================
const serialService = new ArduinoSerialService({
  onSensorData: (data) => {
    state.hwSensor = data;
    if (state.sensorSourceMode === 'hw') {
      runEvaluationAndRender();
    }
  },
  onStatusChange: (connected) => {
    state.arduinoConnected = connected;
    if (connected) {
      // Hardware safety: never auto-start pump on connect/reconnect
      waterFlow.engageReconnectSafetyLock();
    } else {
      state.pumpCommandedOn = false;
      state.hwSensor.valid = false;
      waterFlow.stopManually().catch(() => {});
    }
    renderAll();
  },
  onMessage: (msg) => logEvent(msg, 'info'),
  onError: (errMsg) => logEvent(errMsg, 'danger')
});

const waterFlow = new WaterFlowManager({
  onStateChange: () => {
    renderWaterAndMotor();
  },
  onPumpControl: async (turnOn, reason) => {
    state.pumpCommandedOn = turnOn;
    // Strict restriction: never send physical pump commands in Simulation Mode
    if (state.sensorSourceMode === 'hw' && state.arduinoConnected) {
      try {
        await serialService.sendCommand(turnOn ? 'PUMP:ON' : 'PUMP:OFF');
      } catch (err) {
        logEvent(`Serial command failed: ${err.message}`, 'danger');
      }
    } else if (turnOn) {
      logEvent(`Simulated Motor ON (${reason})`, 'info');
    }
    renderWaterAndMotor();
  },
  onLog: (msg, level) => logEvent(msg, level)
});

// ============================================================================
// Helpers
// ============================================================================
function t(key) {
  return TRANSLATIONS[state.lang]?.[key] ?? TRANSLATIONS.en[key] ?? key;
}

function persistSettings() {
  saveSettings({
    lang: state.lang,
    cropId: state.cropId,
    soilId: state.soilId,
    stageId: state.stageId,
    locationQuery: state.locationQuery,
    operatingMode: state.operatingMode,
    irrigationDurationSec: state.irrigationDurationSec,
    lakeRefillDurationSec: state.lakeRefillDurationSec
  });
}

function getActiveWeather() {
  if (state.sensorSourceMode === 'sim' && state.weatherPreset !== 'live') {
    return buildSimulatedWeather(state.weatherPreset, state.locationQuery || 'Demo Farm');
  }
  if (state.liveWeather) {
    return state.liveWeather;
  }
  return buildSimulatedWeather('clear', state.locationQuery || 'Farm');
}

function getActiveMoistureInput() {
  if (state.sensorSourceMode === 'hw') {
    const isFresh =
      state.arduinoConnected &&
      state.hwSensor.valid &&
      Date.now() - state.hwSensor.receivedAt < 6000;
    return {
      isLive: true,
      moisturePct: isFresh ? state.hwSensor.moisturePct : null,
      sensorValid: isFresh,
      raw: isFresh ? state.hwSensor.raw : null
    };
  }
  return {
    isLive: false,
    moisturePct: state.simMoisturePct,
    sensorValid: true,
    raw: null
  };
}

// ============================================================================
// Core Evaluation & Render Loop
// ============================================================================
async function runEvaluationAndRender({ resetCycle = false } = {}) {
  if (resetCycle) {
    waterFlow.resetCycleLock();
  }

  const sensor = getActiveMoistureInput();
  const weather = getActiveWeather();

  const decision = evaluateFarmDecision({
    moisturePct: sensor.moisturePct,
    sensorValid: sensor.sensorValid,
    weather,
    cropId: state.cropId,
    stageId: state.stageId,
    soilId: state.soilId
  });

  state.currentDecision = decision;

  await waterFlow.evaluateFlow({
    decision,
    lakePct: state.simLakePct,
    wellPct: state.simWellPct,
    operatingMode: state.operatingMode,
    irrigationDurationSec: state.irrigationDurationSec,
    lakeRefillDurationSec: state.lakeRefillDurationSec,
    onLakeRefilled: () => {
      state.simWellPct = Math.max(0, state.simWellPct - 40);
      state.simLakePct = Math.min(100, Math.max(70, state.simLakePct + 60));
      el('slider-lake').value = String(state.simLakePct);
      el('slider-well').value = String(state.simWellPct);
      renderWaterAndMotor();
      renderDemoSection();
    }
  });

  renderAll();
}

// ============================================================================
// Rendering Functions
// ============================================================================
function renderAll() {
  renderStaticLanguageLabels();
  renderModeVisibility();
  renderSelectors();
  renderMoistureCard();
  renderWeatherCard();
  renderDecisionCard();
  renderWaterAndMotor();
  renderDemoSection();
}

function renderStaticLanguageLabels() {
  el('txt-app-title').textContent = t('appTitle');
  el('txt-app-subtitle').textContent = t('appSubtitle');
  el('txt-app-sim').textContent = t('appModeSim');
  el('txt-app-hw').textContent = t('appModeHw');
  el('txt-lang-toggle').textContent = t('langToggleLabel');

  // Hardware Bar
  el('txt-hw-panel-title').textContent = t('hardwarePanelTitle');
  el('txt-emergency-stop').textContent = t('emergencyStop');
  el('txt-emergency-banner').textContent = t('emergencyActiveBanner');
  el('txt-clear-emergency').textContent = t('clearEmergencyStop');
  el('txt-hw-safety-note').textContent = t('hwSafetyNote');

  // Farm Profile
  el('txt-farm-profile-title').textContent = t('farmProfileTitle');
  el('txt-crop-label').textContent = t('cropLabel');
  el('txt-soil-label').textContent = t('soilLabel');
  el('txt-stage-label').textContent = t('stageLabel');
  el('txt-location-label').textContent = t('locationLabel');
  el('input-location').placeholder = t('locationPlaceholder');
  el('txt-fetch-weather').textContent = t('fetchWeatherBtn');
  el('txt-opmode-label').textContent = t('operatingModeLabel');
  el('txt-mode-sug-btn').textContent = t('modeSuggestion');
  el('txt-mode-sug-desc').textContent = t('suggestionModeDesc');
  el('txt-mode-auto-btn').textContent = t('modeAuto');
  el('txt-mode-auto-desc').textContent = t('autoModeDesc');
  el('txt-soil-disclaimer').textContent = t('soilNoteDisclaimer');

  // Advanced Settings & Technical Details
  el('txt-advanced-title').textContent = t('advancedSettingsTitle');
  el('txt-irrigation-timer-label').textContent = t('irrigationDurationLabel');
  el('txt-refill-timer-label').textContent = t('lakeRefillDurationLabel');
  el('txt-tech-threshold-label').textContent = t('techThresholdLabel');
  el('txt-tech-raw-label').textContent = t('techRawAdcLabel');

  // Moisture & Weather
  el('txt-moisture-title').textContent = t('cardMoistureTitle');
  el('txt-weather-title').textContent = t('cardWeatherTitle');
  el('txt-updated-label').textContent = t('forecastUpdatedLabel');
  el('txt-temp-label').textContent = t('tempLabel');
  el('txt-humidity-label').textContent = t('humidityLabel');
  el('txt-rain-prob-label').textContent = t('rainProbLabel');
  el('txt-rain-amount-label').textContent = t('rainAmountLabel');

  // AI Card
  el('txt-ai-title').textContent = t('cardAiTitle');
  el('txt-ai-expand-title').textContent = t('aiExpandTitle');
  el('txt-ai-disclaimer').textContent = t('aiDisclaimer');

  // Water Flow & Motor
  el('txt-water-title').textContent = t('cardWaterTitle');
  el('txt-sim-tank-note').textContent = t('simulatedTankNote');
  el('txt-well-label').textContent = t('wellLabel');
  el('txt-lake-label').textContent = t('lakeLabel');
  el('txt-plot-label').textContent = t('cropPlotLabel');
  el('txt-sim-transfer-note').textContent = t('simulatedTransferNote');
  el('txt-pump-pipe-note').textContent = t('pumpPipeNote');

  el('txt-motor-card-title').textContent = t('motorCardTitle');
  el('txt-timer-label').textContent = t('timerLabel');
  el('txt-approve-btn').textContent = t('approvePumpBtn');
  el('txt-stop-btn').textContent = t('stopPumpBtn');
  el('txt-rerun-btn').textContent = t('rerunCycleBtn');

  // Demo Controls
  el('txt-demo-title').textContent = t('demoSectionTitle');
  el('txt-demo-warning').textContent = t('demoWarning');
  el('txt-scenarios-title').textContent = t('demoScenariosTitle');
  el('txt-manual-title').textContent = t('demoManualTitle');
  el('txt-slider-soil').textContent = t('demoSoilSlider');
  el('txt-preset-weather').textContent = t('demoWeatherPreset');
  el('txt-live-weather-btn').textContent = t('useLiveWeatherBtn');
  el('txt-slider-lake').textContent = t('demoLakeSlider');
  el('txt-slider-well').textContent = t('demoWellSlider');

  const presetOpts = el('select-weather-preset').options;
  if (presetOpts.length >= 4) {
    presetOpts[0].textContent = t('weatherLive');
    presetOpts[1].textContent = t('weatherClear');
    presetOpts[2].textContent = t('weatherLight');
    presetOpts[3].textContent = t('weatherHeavy');
  }
}

function renderModeVisibility() {
  const isHw = state.sensorSourceMode === 'hw';

  el('btn-app-sim').classList.toggle('active', !isHw);
  el('btn-app-hw').classList.toggle('active', isHw);

  // Hardware panel appears ONLY in Hardware Mode; Demo Controls appear ONLY in Simulation Mode
  el('hardware-panel').classList.toggle('hidden', !isHw);
  el('demo-controls-panel').classList.toggle('hidden', isHw);

  // Arduino connection status (Hardware Mode)
  const connTxt = el('txt-connect-arduino');
  const connPill = el('arduino-conn-pill');
  if (state.arduinoConnected) {
    connTxt.textContent = t('disconnectArduino');
    connPill.textContent = t('serialConnected');
    connPill.className = 'badge badge-live';
  } else {
    connTxt.textContent = t('connectArduino');
    connPill.textContent = t('serialDisconnected');
    connPill.className = 'badge badge-neutral';
  }

  const snap = waterFlow.getSnapshot();
  el('emergency-banner').classList.toggle('hidden', snap.flowState !== FLOW_STATES.EMERGENCY_STOPPED);
}

function renderSelectors() {
  const cropSel = el('select-crop');
  cropSel.innerHTML = '';
  Object.values(CROPS).forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = `${c.icon} ${c.nameEn} (${c.nameMr})`;
    if (c.id === state.cropId) opt.selected = true;
    cropSel.appendChild(opt);
  });

  const soilSel = el('select-soil');
  soilSel.innerHTML = '';
  Object.values(SOIL_TYPES).forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = state.lang === 'mr' ? `${s.nameMr} (${s.nameEn})` : `${s.nameEn} (${s.nameMr})`;
    if (s.id === state.soilId) opt.selected = true;
    soilSel.appendChild(opt);
  });

  const crop = CROPS[state.cropId] || CROPS.cotton;
  const stageSel = el('select-stage');
  stageSel.innerHTML = '';
  const stages = Object.values(crop.stages);
  if (!crop.stages[state.stageId]) {
    state.stageId = stages[0].id;
  }
  stages.forEach((st) => {
    const opt = document.createElement('option');
    opt.value = st.id;
    opt.textContent = state.lang === 'mr' ? st.nameMr : st.nameEn;
    if (st.id === state.stageId) opt.selected = true;
    stageSel.appendChild(opt);
  });

  el('input-location').value = state.locationQuery;
  el('input-irrigation-sec').value = String(state.irrigationDurationSec);
  el('input-refill-sec').value = String(state.lakeRefillDurationSec);

  const isSug = state.operatingMode === 'suggestion';
  el('btn-mode-suggestion').classList.toggle('active', isSug);
  el('btn-mode-auto').classList.toggle('active', !isSug);

  const prefBadge = el('badge-pref-mode');
  prefBadge.textContent = isSug ? t('modeSuggestion') : t('modeAuto');
  prefBadge.classList.toggle('suggestion', isSug);

  el('val-plot-crop-icon').textContent = crop.icon;
}

function renderMoistureCard() {
  const sensor = getActiveMoistureInput();
  const decision = state.currentDecision;

  const srcBadge = el('badge-sensor-source');
  srcBadge.textContent = sensor.isLive ? t('liveBadge') : t('simulatedBadge');
  srcBadge.className = `badge ${sensor.isLive ? 'badge-live' : 'badge-sim'}`;

  const pctEl = el('val-moisture-pct');
  const barEl = el('bar-moisture');
  const statusEl = el('val-moisture-status');

  if (!sensor.sensorValid || sensor.moisturePct === null) {
    pctEl.textContent = '--%';
    barEl.style.width = '0%';
    statusEl.textContent = t('moistureUnknown');
    statusEl.className = 'status-pill status-unknown';
  } else {
    pctEl.textContent = `${sensor.moisturePct}%`;
    barEl.style.width = `${sensor.moisturePct}%`;

    const cat = decision?.moistureCategory || 'moderate';
    if (cat === 'dry') {
      statusEl.textContent = t('moistureDry');
      statusEl.className = 'status-pill status-dry';
    } else if (cat === 'wet') {
      statusEl.textContent = t('moistureWet');
      statusEl.className = 'status-pill status-wet';
    } else {
      statusEl.textContent = t('moistureModerate');
      statusEl.className = 'status-pill status-moderate';
    }
  }

  // Technical details inside Advanced Settings
  el('val-tech-thresholds').textContent = `< ${decision?.dryThreshold ?? 35}% / ≥ ${decision?.wetThreshold ?? 72}%`;
  el('val-raw-adc').textContent =
    sensor.isLive && sensor.raw !== null ? String(sensor.raw) : t('techNotConnected');
}

function renderWeatherCard() {
  const weather = getActiveWeather();
  const badge = el('badge-weather-source');
  badge.textContent = weather.isSimulated ? t('simulatedWeatherBadge') : t('liveWeatherBadge');
  badge.className = `badge ${weather.isSimulated ? 'badge-sim' : 'badge-live'}`;

  el('val-weather-location').textContent = weather.locationName;
  el('val-weather-updated').textContent = weather.lastUpdated;

  el('val-temp').textContent = `${weather.temperatureC} °C`;
  el('val-humidity').textContent = `${weather.humidityPct} %`;
  el('val-rain-prob').textContent = `${weather.rainProbabilityPct} %`;
  el('val-rain-mm').textContent = `${weather.expectedRainMm} mm`;

  const errEl = el('weather-error-msg');
  if (state.weatherError) {
    errEl.textContent = state.weatherError;
    errEl.classList.remove('hidden');
  } else {
    errEl.classList.add('hidden');
  }
}

function renderDecisionCard() {
  const d = state.currentDecision;
  if (!d) return;

  const titleMap = {
    [RECOMMENDATION_CODES.IRRIGATE_NOW]: t('recIrrigate'),
    [RECOMMENDATION_CODES.WAIT_FOR_RAIN]: t('recWaitRain'),
    [RECOMMENDATION_CODES.MOISTURE_SUFFICIENT]: t('recSufficient'),
    [RECOMMENDATION_CODES.CHECK_DRAINAGE]: t('recDrainage'),
    [RECOMMENDATION_CODES.INSUFFICIENT_DATA]: t('recInsufficientData')
  };

  el('val-ai-recommendation').textContent = titleMap[d.code] || d.code;
  el('val-ai-explanation').textContent = state.lang === 'mr' ? d.explanationMr : d.explanationEn;

  const box = el('ai-recommendation-box');
  box.className = `recommendation-box rec-${d.severity}`;

  const sevBadge = el('badge-ai-severity');
  sevBadge.textContent = d.irrigationRequired ? t('aiBadgeAction') : t('aiBadgeHold');
  sevBadge.className = `badge ${d.irrigationRequired ? 'badge-action' : 'badge-neutral'}`;

  const traceList = el('val-rule-trace');
  traceList.innerHTML = '';
  (d.ruleTrace || []).forEach((line) => {
    const li = document.createElement('li');
    li.textContent = line;
    traceList.appendChild(li);
  });
}

function renderWaterAndMotor() {
  const snap = waterFlow.getSnapshot();
  const d = state.currentDecision;

  // Well & Lake visuals (always simulated)
  el('fill-well').style.height = `${state.simWellPct}%`;
  el('val-well-pct').textContent = `${state.simWellPct}%`;
  const wellOk = state.simWellPct >= WELL_MIN_PCT;
  el('badge-well-status').textContent = wellOk ? t('sufficientWater') : t('lowWater');
  el('badge-well-status').className = `badge ${wellOk ? 'badge-live' : 'badge-danger'}`;

  el('fill-lake').style.height = `${state.simLakePct}%`;
  el('val-lake-pct').textContent = `${state.simLakePct}%`;
  const lakeOk = state.simLakePct >= LAKE_MIN_PCT;
  el('badge-lake-status').textContent = lakeOk ? t('sufficientWater') : t('lowWater');
  el('badge-lake-status').className = `badge ${lakeOk ? 'badge-live' : 'badge-danger'}`;

  // Animated pipes
  const isRefilling = snap.flowState === FLOW_STATES.REFILLING_LAKE;
  const isIrrigating = snap.flowState === FLOW_STATES.IRRIGATING;

  el('pipe-well-lake').classList.toggle('flowing', isRefilling);
  el('pipe-lake-crop').classList.toggle('flowing', isIrrigating);
  el('plot-visual').classList.toggle('irrigating', isIrrigating);

  const refillTimerEl = el('countdown-refill');
  refillTimerEl.classList.toggle('hidden', !isRefilling);
  if (isRefilling) {
    refillTimerEl.textContent = `⏱ ${snap.remainingSec}${t('secondsLeft')}`;
  }

  const irrTimerEl = el('countdown-irrigate');
  irrTimerEl.classList.toggle('hidden', !isIrrigating);
  if (isIrrigating) {
    irrTimerEl.textContent = `⏱ ${snap.remainingSec}${t('secondsLeft')}`;
  }

  // Motor Card
  const isHw = state.sensorSourceMode === 'hw';
  const motorTypeBadge = el('lbl-motor-type');
  motorTypeBadge.textContent = isHw ? t('physicalPumpLabel') : t('simMotorLabel');
  motorTypeBadge.className = `badge ${isHw ? 'badge-live' : 'badge-sim'}`;

  const motorBadge = el('badge-motor-status');
  motorBadge.textContent = isIrrigating ? t('pumpOn') : t('pumpOff');
  motorBadge.className = `motor-pill ${isIrrigating ? 'motor-on' : 'motor-off'}`;

  const timerVal = el('val-motor-timer');
  if (isIrrigating) {
    timerVal.textContent = `${snap.remainingSec}${t('secondsLeft')}`;
  } else if (isRefilling) {
    timerVal.textContent = `${snap.remainingSec}${t('secondsLeft')} (${t('plotRefilling')})`;
  } else {
    timerVal.textContent = `${state.irrigationDurationSec}${t('secondsConfigured')}`;
  }

  // Status message & buttons
  const msgEl = el('val-water-status-msg');
  const approveBtn = el('btn-approve-pump');
  const stopBtn = el('btn-stop-pump');
  const rerunBtn = el('btn-rerun-cycle');

  approveBtn.classList.add('hidden');
  stopBtn.classList.add('hidden');
  rerunBtn.classList.add('hidden');

  if (snap.flowState === FLOW_STATES.EMERGENCY_STOPPED) {
    msgEl.textContent = t('emergencyActiveBanner');
    el('val-plot-status').textContent = t('plotLocked');
  } else if (snap.flowState === FLOW_STATES.REFILLING_LAKE) {
    msgEl.textContent = `${t('refillingMsg')} (${snap.remainingSec}${t('secondsLeft')})`;
    el('val-plot-status').textContent = t('plotRefilling');
  } else if (snap.flowState === FLOW_STATES.WAITING_APPROVAL) {
    msgEl.textContent = t('waitingApprovalMsg');
    approveBtn.classList.remove('hidden');
    el('val-plot-status').textContent = t('plotWaitingApproval');
  } else if (snap.flowState === FLOW_STATES.IRRIGATING) {
    msgEl.textContent = `${t('irrigatingMsg')} (${snap.remainingSec}${t('secondsLeft')})`;
    stopBtn.classList.remove('hidden');
    el('val-plot-status').textContent = t('plotIrrigating');
  } else if (snap.flowState === FLOW_STATES.INSUFFICIENT_WATER) {
    msgEl.textContent = t('insufficientWaterMsg');
    el('val-plot-status').textContent = t('plotShortage');
  } else if (snap.flowState === FLOW_STATES.COMPLETED) {
    msgEl.textContent = t('completedMsg');
    if (d?.irrigationRequired) {
      rerunBtn.classList.remove('hidden');
    }
    el('val-plot-status').textContent = t('plotCompleted');
  } else {
    msgEl.textContent = t('standbyMsg');
    el('val-plot-status').textContent = t('plotStandby');
  }
}

function renderDemoSection() {
  el('slider-moisture').value = String(state.simMoisturePct);
  el('lbl-slider-moisture').textContent = `${state.simMoisturePct}%`;

  el('slider-lake').value = String(state.simLakePct);
  el('lbl-slider-lake').textContent = `${state.simLakePct}%`;

  el('slider-well').value = String(state.simWellPct);
  el('lbl-slider-well').textContent = `${state.simWellPct}%`;

  el('select-weather-preset').value = state.weatherPreset;

  const grid = el('scenarios-grid');
  grid.innerHTML = '';
  DEMO_SCENARIOS.forEach((sc) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `scenario-btn ${state.activeScenarioId === sc.id ? 'active' : ''}`;
    btn.innerHTML = `
      <span class="scenario-num">Scenario ${sc.number}</span>
      <span class="scenario-title">${state.lang === 'mr' ? sc.titleMr : sc.titleEn}</span>
      <span class="scenario-expected">${state.lang === 'mr' ? sc.expectedMr : sc.expectedEn}</span>
    `;
    btn.addEventListener('click', () => applyScenario(sc));
    grid.appendChild(btn);
  });
}

// ============================================================================
// Actions & Event Listeners
// ============================================================================
async function applyScenario(sc) {
  state.activeScenarioId = sc.id;
  state.sensorSourceMode = 'sim';
  state.simMoisturePct = sc.moisturePct;
  state.weatherPreset = sc.weatherPreset;
  state.simLakePct = sc.lakePct;
  state.simWellPct = sc.wellPct;
  state.cropId = sc.cropId;
  state.stageId = sc.stageId;
  state.soilId = sc.soilId;

  await waterFlow.resetForScenario();
  logEvent(`Loaded Demo Scenario ${sc.number}: ${sc.titleEn}`, 'info');
  await runEvaluationAndRender({ resetCycle: true });
}

async function handleWeatherFetch() {
  const query = el('input-location').value.trim();
  state.locationQuery = query || 'Pune';
  state.weatherPreset = 'live';
  state.weatherError = '';
  persistSettings();

  try {
    const data = await fetchWeatherForLocation(state.locationQuery);
    state.liveWeather = data;
    logEvent(`Fetched live Open-Meteo weather for ${data.locationName}.`, 'info');
  } catch (err) {
    state.weatherError = err.message;
    logEvent(`Weather fetch issue: ${err.message}`, 'warning');
  }
  await runEvaluationAndRender();
}

async function switchToSimulationMode() {
  if (state.sensorSourceMode === 'sim') return;
  state.sensorSourceMode = 'sim';
  await waterFlow.stopManually();
  // Ensure emergency hardware lock doesn't freeze Simulation Mode demos
  if (waterFlow.getSnapshot().flowState === FLOW_STATES.EMERGENCY_STOPPED) {
    await waterFlow.clearEmergencyStop();
  }
  await runEvaluationAndRender({ resetCycle: true });
}

async function switchToHardwareMode() {
  if (state.sensorSourceMode === 'hw') return;
  state.sensorSourceMode = 'hw';
  state.weatherPreset = 'live';
  state.activeScenarioId = null;
  await waterFlow.stopManually();
  if (state.arduinoConnected) {
    waterFlow.engageReconnectSafetyLock();
  }
  if (!state.liveWeather) {
    await handleWeatherFetch();
  } else {
    await runEvaluationAndRender({ resetCycle: true });
  }
}

function bindEvents() {
  // Primary Mode Selector (Simulation vs Hardware)
  el('btn-app-sim').addEventListener('click', switchToSimulationMode);
  el('btn-app-hw').addEventListener('click', switchToHardwareMode);

  // Language Toggle
  el('btn-lang-toggle').addEventListener('click', () => {
    state.lang = state.lang === 'en' ? 'mr' : 'en';
    persistSettings();
    renderAll();
  });

  // Arduino Connect / Disconnect & Emergency Stop (Hardware Mode)
  el('btn-arduino-connect').addEventListener('click', async () => {
    if (state.arduinoConnected) {
      await serialService.disconnect();
      return;
    }
    try {
      await serialService.connect();
      state.sensorSourceMode = 'hw';
      state.weatherPreset = 'live';
      await runEvaluationAndRender();
    } catch (err) {
      logEvent(`Arduino connect failed: ${err.message}`, 'danger');
      alert(err.message);
    }
  });

  el('btn-emergency-stop').addEventListener('click', () => {
    waterFlow.triggerEmergencyStop();
  });

  el('btn-clear-emergency').addEventListener('click', async () => {
    await waterFlow.clearEmergencyStop();
    await runEvaluationAndRender({ resetCycle: true });
  });

  // Farm Profile Controls
  el('select-crop').addEventListener('change', (e) => {
    state.cropId = e.target.value;
    state.stageId = Object.keys(CROPS[state.cropId].stages)[0];
    state.activeScenarioId = null;
    persistSettings();
    runEvaluationAndRender({ resetCycle: true });
  });

  el('select-soil').addEventListener('change', (e) => {
    state.soilId = e.target.value;
    state.activeScenarioId = null;
    persistSettings();
    runEvaluationAndRender({ resetCycle: true });
  });

  el('select-stage').addEventListener('change', (e) => {
    state.stageId = e.target.value;
    state.activeScenarioId = null;
    persistSettings();
    runEvaluationAndRender({ resetCycle: true });
  });

  el('btn-fetch-weather').addEventListener('click', handleWeatherFetch);

  // Irrigation Preference: Suggestion (default) vs Automatic
  el('btn-mode-suggestion').addEventListener('click', () => {
    state.operatingMode = 'suggestion';
    persistSettings();
    runEvaluationAndRender({ resetCycle: true });
  });

  el('btn-mode-auto').addEventListener('click', () => {
    state.operatingMode = 'auto';
    persistSettings();
    runEvaluationAndRender({ resetCycle: true });
  });

  // Advanced Settings (Timers)
  el('input-irrigation-sec').addEventListener('change', (e) => {
    state.irrigationDurationSec = Math.max(3, Math.min(60, Number(e.target.value) || 10));
    persistSettings();
    renderWaterAndMotor();
  });

  el('input-refill-sec').addEventListener('change', (e) => {
    state.lakeRefillDurationSec = Math.max(3, Math.min(30, Number(e.target.value) || 6));
    persistSettings();
  });

  // Motor Action Buttons
  el('btn-approve-pump').addEventListener('click', () => {
    waterFlow.approveAndStartIrrigation(state.irrigationDurationSec);
  });

  el('btn-stop-pump').addEventListener('click', () => {
    waterFlow.stopManually();
  });

  el('btn-rerun-cycle').addEventListener('click', () => {
    runEvaluationAndRender({ resetCycle: true });
  });

  // Collapsible Demo Controls (Simulation Mode only)
  el('slider-moisture').addEventListener('input', async (e) => {
    state.activeScenarioId = null;
    state.simMoisturePct = Number(e.target.value);
    state.sensorSourceMode = 'sim';
    await waterFlow.resetForScenario();
    runEvaluationAndRender({ resetCycle: true });
  });

  el('slider-lake').addEventListener('input', async (e) => {
    state.activeScenarioId = null;
    state.simLakePct = Number(e.target.value);
    await waterFlow.resetForScenario();
    runEvaluationAndRender({ resetCycle: true });
  });

  el('slider-well').addEventListener('input', async (e) => {
    state.activeScenarioId = null;
    state.simWellPct = Number(e.target.value);
    await waterFlow.resetForScenario();
    runEvaluationAndRender({ resetCycle: true });
  });

  el('select-weather-preset').addEventListener('change', async (e) => {
    state.activeScenarioId = null;
    state.weatherPreset = e.target.value;
    await waterFlow.resetForScenario();
    if (state.weatherPreset === 'live' && !state.liveWeather) {
      handleWeatherFetch();
    } else {
      runEvaluationAndRender({ resetCycle: true });
    }
  });

  el('btn-live-weather').addEventListener('click', () => {
    state.activeScenarioId = null;
    handleWeatherFetch();
  });
}

// ============================================================================
// Initialize App
// ============================================================================
async function init() {
  bindEvents();
  logEvent('ShetiMitra AI started in Simulation Mode (Suggestion Mode default, Motor OFF).', 'info');

  try {
    state.liveWeather = await fetchWeatherForLocation(state.locationQuery);
    logEvent(`Loaded live weather for ${state.liveWeather.locationName}.`, 'info');
  } catch {
    state.weatherPreset = 'clear';
    logEvent('Offline or API unreachable — using clear demo weather until fetched.', 'warning');
  }

  await runEvaluationAndRender();
}

init();
