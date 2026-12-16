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
  WELL_MIN_PCT,
  FIXED_IRRIGATION_SEC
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
  irrigationDurationSec: FIXED_IRRIGATION_SEC,
  lakeRefillDurationSec: settings.lakeRefillDurationSec || 6,

  // Primary Application Mode: 'sim' (Simulation Mode - default) | 'hw' (Hardware Mode)
  sensorSourceMode: 'sim',
  arduinoConnected: false,
  arduinoPortLabel: '',
  hwError: '',
  hwAlert: null,
  hwLastEvent: null,
  hwSensor: {
    raw: null,
    moisturePct: null,
    valid: false,
    hwPumpOn: null,
    arduinoState: null,
    receivedAt: 0
  },

  // Simulated Field & Water Tanks (Well & Lake always remain simulated)
  simMoisturePct: 22,
  simLakePct: 80,
  simWellPct: 85,
  activeScenarioId: null,

  // Weather Data (Live Open-Meteo or Simulated preset in Simulation Mode; Demo preset only in Hardware Mode)
  weatherPreset: 'live', // 'live' | 'clear' | 'light_rain' | 'heavy_rain'
  hwWeatherPreset: 'clear', // 'clear' | 'light_rain' | 'heavy_rain'
  liveWeather: null,
  weatherError: '',
  currentDecision: null,
  pumpCommandedOn: false
};

let hwStalenessTimer = null;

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
    state.hwError = '';
    if (state.sensorSourceMode === 'hw') {
      if (data.valid) {
        waterFlow.clearReconnectSafetyLock();
      }
      runEvaluationAndRender();
    }
  },
  onEvent: (evt) => {
    const timeStr = new Date(evt.receivedAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    state.hwLastEvent = { type: evt.type, timeStr };
    if (evt.type === 'PUMP_STARTED') {
      state.hwSensor.hwPumpOn = true;
    } else if (evt.type === 'PUMP_STOPPED') {
      state.hwSensor.hwPumpOn = false;
    }
    if (state.sensorSourceMode === 'hw') {
      renderAll();
    }
  },
  onAlert: (alertObj) => {
    state.hwAlert = alertObj;
    if (
      alertObj.code.includes('TIMEOUT') ||
      alertObj.code.includes('COMM_LOST') ||
      alertObj.code.includes('MAX_RUNTIME')
    ) {
      waterFlow.handleHardwareWatchdogStop(alertObj.code).catch(() => {});
    }
    if (state.sensorSourceMode === 'hw') {
      renderAll();
    }
  },
  onStatusChange: (connected, meta = {}) => {
    state.arduinoConnected = connected;
    state.arduinoPortLabel = meta.portLabel || '';
    if (connected) {
      state.hwError = '';
      state.hwAlert = null;
      state.hwLastEvent = null;
      // Keep pump OFF until fresh valid sensor data arrives
      waterFlow.engageReconnectSafetyLock();
    } else {
      state.pumpCommandedOn = false;
      state.hwSensor = {
        raw: null,
        moisturePct: null,
        valid: false,
        hwPumpOn: null,
        arduinoState: null,
        receivedAt: 0
      };
      waterFlow.resetForScenario().catch(() => {});
    }
    if (state.sensorSourceMode === 'hw') {
      runEvaluationAndRender();
    } else {
      renderAll();
    }
  },
  onMessage: (msg) => logEvent(msg, 'info'),
  onError: (errMsg) => {
    state.hwError = errMsg;
    logEvent(errMsg, 'danger');
    if (state.sensorSourceMode === 'hw') {
      renderAll();
    }
  }
});

const waterFlow = new WaterFlowManager({
  onStateChange: () => {
    renderWaterAndMotor();
  },
  onPumpControl: async (turnOn, reason) => {
    state.pumpCommandedOn = turnOn;

    if (state.sensorSourceMode === 'hw') {
      if (!state.arduinoConnected) {
        logEvent(`Hardware pump command skipped (Arduino disconnected): ${reason}`, 'warning');
        renderWaterAndMotor();
        return;
      }

      if (turnOn) {
        const sensor = getActiveMoistureInput();
        const decision = state.currentDecision;
        const snap = waterFlow.getSnapshot();
        // Enforce all safety preconditions before sending PUMP:ON
        if (
          !sensor.isFresh ||
          !sensor.sensorValid ||
          !decision?.irrigationRequired ||
          state.simLakePct < LAKE_MIN_PCT ||
          snap.flowState === FLOW_STATES.EMERGENCY_STOPPED
        ) {
          logEvent('Safety interlock blocked PUMP:ON — preconditions not met.', 'danger');
          await waterFlow.stopManually({ userInitiated: false });
          return;
        }
      }

      try {
        await serialService.sendCommand(turnOn ? 'PUMP:ON' : 'PUMP:OFF');
        logEvent(`Sent ${turnOn ? 'PUMP:ON' : 'PUMP:OFF'} to Arduino (${reason})`, 'info');
      } catch (err) {
        logEvent(`Serial command failed: ${err.message}`, 'danger');
      }
    } else {
      // Simulation Mode NEVER transmits physical serial commands
      logEvent(`Simulated Motor ${turnOn ? 'ON' : 'OFF'} (${reason})`, 'info');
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
  // Hardware Mode MUST use demonstration weather only (never live API data)
  if (state.sensorSourceMode === 'hw') {
    return buildSimulatedWeather(state.hwWeatherPreset, state.locationQuery || 'Farm');
  }
  if (state.weatherPreset !== 'live') {
    return buildSimulatedWeather(state.weatherPreset, state.locationQuery || 'Demo Farm');
  }
  if (state.liveWeather) {
    return state.liveWeather;
  }
  return buildSimulatedWeather('clear', state.locationQuery || 'Farm');
}

function startHwStalenessWatcher() {
  stopHwStalenessWatcher();
  let lastStaleState = false;
  hwStalenessTimer = setInterval(() => {
    if (state.sensorSourceMode === 'hw' && state.arduinoConnected && state.hwSensor.receivedAt > 0) {
      const stale = Date.now() - state.hwSensor.receivedAt >= 6000;
      if (stale && !lastStaleState) {
        lastStaleState = true;
        runEvaluationAndRender();
      } else if (!stale) {
        lastStaleState = false;
      }
    } else {
      lastStaleState = false;
    }
  }, 1500);
}

function stopHwStalenessWatcher() {
  if (hwStalenessTimer) {
    clearInterval(hwStalenessTimer);
    hwStalenessTimer = null;
  }
}

function getActiveMoistureInput() {
  if (state.sensorSourceMode === 'hw') {
    const hasReceived = state.hwSensor.receivedAt > 0;
    const isFresh = state.arduinoConnected && hasReceived && Date.now() - state.hwSensor.receivedAt < 6000;
    const isValid = isFresh && state.hwSensor.valid;
    return {
      isLive: true,
      connected: state.arduinoConnected,
      hasReceived,
      isFresh,
      moisturePct: isValid ? state.hwSensor.moisturePct : null,
      sensorValid: isValid,
      raw: isFresh ? state.hwSensor.raw : null,
      hwPumpOn: isFresh ? state.hwSensor.hwPumpOn : null,
      arduinoState: isFresh ? state.hwSensor.arduinoState : null,
      receivedAt: state.hwSensor.receivedAt
    };
  }
  return {
    isLive: false,
    connected: false,
    hasReceived: false,
    isFresh: true,
    moisturePct: state.simMoisturePct,
    sensorValid: true,
    raw: null,
    hwPumpOn: null,
    arduinoState: null,
    receivedAt: 0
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

  // Single authoritative WaterFlowManager lifecycle for BOTH Simulation & Hardware modes
  await waterFlow.evaluateFlow({
    decision,
    lakePct: state.simLakePct,
    wellPct: state.simWellPct,
    operatingMode: state.operatingMode,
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
  el('txt-arduino-conn-label').textContent = t('arduinoConnLabel');
  el('txt-hw-port-label').textContent = t('hwPortLabel');
  el('txt-hw-livedata-label').textContent = t('hwLiveDataLabel');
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
  el('txt-live-raw-label').textContent = t('liveRawLabel');
  el('txt-hw-sensor-status-label').textContent = t('hwSensorStatusLabel');
  el('txt-hw-reading-label').textContent = t('hwReadingLabel');
  el('txt-hw-pump-status-label').textContent = t('hwPumpStatusLabel');
  el('txt-hw-state-label').textContent = t('hwStateLabel');
  el('txt-hw-last-received-label').textContent = t('hwLastReceivedLabel');
  el('txt-weather-title').textContent = t('cardWeatherTitle');
  el('txt-updated-label').textContent = t('forecastUpdatedLabel');
  el('txt-hw-weather-label').textContent = t('hwWeatherLabel');
  el('txt-hw-weather-hint').textContent = t('hwWeatherHint');
  el('txt-temp-label').textContent = t('tempLabel');
  el('txt-humidity-label').textContent = t('humidityLabel');
  el('txt-rain-prob-label').textContent = t('rainProbLabel');
  el('txt-rain-amount-label').textContent = t('rainAmountLabel');

  const hwOpts = el('select-hw-weather').options;
  if (hwOpts.length >= 3) {
    hwOpts[0].textContent = t('weatherClear');
    hwOpts[1].textContent = t('weatherLight');
    hwOpts[2].textContent = t('weatherHeavy');
  }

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
  el('txt-hw-event-label').textContent = t('hwPumpEventLabel');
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

  // Hardware panel & Hardware-mode weather selector appear ONLY in Hardware Mode; Demo Controls appear ONLY in Simulation Mode
  el('hardware-panel').classList.toggle('hidden', !isHw);
  el('hw-telemetry-grid').classList.toggle('hidden', !isHw);
  el('hw-weather-controls').classList.toggle('hidden', !isHw);
  el('demo-controls-panel').classList.toggle('hidden', isHw);
  el('btn-fetch-weather').disabled = isHw;

  // Arduino connection status (Hardware Mode)
  const connTxt = el('txt-connect-arduino');
  const connPill = el('arduino-conn-pill');
  const portWrap = el('hw-port-wrap');
  const liveDataPill = el('hw-livedata-pill');

  if (state.arduinoConnected) {
    connTxt.textContent = t('disconnectArduino');
    connPill.textContent = t('serialConnected');
    connPill.className = 'badge badge-live';
    portWrap.classList.remove('hidden');
    el('val-hw-port').textContent = state.arduinoPortLabel || 'Selected Arduino USB device';

    const sensor = getActiveMoistureInput();
    if (sensor.isFresh) {
      liveDataPill.textContent = t('liveDataReceiving');
      liveDataPill.className = 'badge badge-live';
    } else if (sensor.hasReceived) {
      liveDataPill.textContent = t('liveDataStale');
      liveDataPill.className = 'badge badge-danger';
    } else {
      liveDataPill.textContent = t('liveDataWaiting');
      liveDataPill.className = 'badge badge-sim';
    }
  } else {
    connTxt.textContent = t('connectArduino');
    connPill.textContent = t('serialDisconnected');
    connPill.className = 'badge badge-neutral';
    portWrap.classList.add('hidden');
    liveDataPill.textContent = t('liveDataDisconnected');
    liveDataPill.className = 'badge badge-neutral';
  }

  // Inline error & alert banners
  const errBanner = el('hw-error-banner');
  if (isHw && state.hwError) {
    errBanner.textContent = state.hwError;
    errBanner.classList.remove('hidden');
  } else {
    errBanner.classList.add('hidden');
  }

  const alertBanner = el('hw-alert-banner');
  if (isHw && state.hwAlert) {
    el('val-hw-alert-text').textContent = `⚠️ ALERT: ${state.hwAlert.code}`;
    alertBanner.classList.remove('hidden');
  } else {
    alertBanner.classList.add('hidden');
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
  const pulseDot = el('live-pulse-dot');

  if (sensor.isLive) {
    if (sensor.sensorValid) {
      srcBadge.textContent = t('liveBadge');
      srcBadge.className = 'badge badge-live';
      pulseDot.classList.remove('hidden');
    } else if (sensor.connected && sensor.isFresh) {
      srcBadge.textContent = t('sensorInvalidStatus');
      srcBadge.className = 'badge badge-danger';
      pulseDot.classList.add('hidden');
    } else {
      srcBadge.textContent = t('sensorDisconnectedStatus');
      srcBadge.className = 'badge badge-danger';
      pulseDot.classList.add('hidden');
    }
  } else {
    srcBadge.textContent = t('simulatedBadge');
    srcBadge.className = 'badge badge-sim';
    pulseDot.classList.add('hidden');
  }

  const pctEl = el('val-moisture-pct');
  const barEl = el('bar-moisture');
  const statusEl = el('val-moisture-status');

  if (!sensor.sensorValid || sensor.moisturePct === null) {
    pctEl.textContent = '--%';
    barEl.style.width = '0%';
    statusEl.textContent =
      sensor.isLive && sensor.connected && sensor.isFresh
        ? t('sensorInvalidStatus')
        : t('moistureUnknown');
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

  // Live telemetry grid in Hardware Mode + Technical Details
  const rawDisplay = sensor.isLive && sensor.raw !== null ? String(sensor.raw) : '--';
  el('val-live-raw-adc').textContent = rawDisplay;
  el('val-hw-sensor-status').textContent = !sensor.connected
    ? 'DISCONNECTED'
    : sensor.isFresh
      ? 'CONNECTED'
      : 'STALE';
  el('val-hw-reading-validity').textContent = !sensor.isFresh
    ? '--'
    : sensor.sensorValid
      ? t('readingValid')
      : t('readingInvalid');
  el('val-hw-pump-status').textContent =
    sensor.hwPumpOn === true ? 'ON' : sensor.hwPumpOn === false ? 'OFF' : '--';
  el('val-hw-arduino-state').textContent = sensor.arduinoState || '--';
  el('val-hw-last-received').textContent =
    sensor.receivedAt > 0
      ? new Date(sensor.receivedAt).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        })
      : '--';

  el('val-tech-thresholds').textContent = `< ${decision?.dryThreshold ?? 35}% / ≥ ${decision?.wetThreshold ?? 72}%`;
  el('val-raw-adc').textContent =
    sensor.isLive && sensor.raw !== null ? String(sensor.raw) : t('techNotConnected');
}

function renderWeatherCard() {
  const weather = getActiveWeather();
  const badge = el('badge-weather-source');
  badge.textContent = weather.isSimulated ? t('simulatedWeatherBadge') : t('liveWeatherBadge');
  badge.className = `badge ${weather.isSimulated ? 'badge-sim' : 'badge-live'}`;

  el('select-hw-weather').value = state.hwWeatherPreset;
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
  const isHw = state.sensorSourceMode === 'hw';
  const sensor = getActiveMoistureInput();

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

  const motorTypeBadge = el('lbl-motor-type');
  const motorBadge = el('badge-motor-status');
  const timerWrap = el('timer-readout-wrap');
  const eventWrap = el('hw-event-wrap');
  const msgEl = el('val-water-status-msg');
  const approveBtn = el('btn-approve-pump');
  const stopBtn = el('btn-stop-pump');
  const rerunBtn = el('btn-rerun-cycle');

  approveBtn.classList.add('hidden');
  stopBtn.classList.add('hidden');
  rerunBtn.classList.add('hidden');
  timerWrap.classList.remove('hidden');

  const isRefilling = snap.flowState === FLOW_STATES.REFILLING_LAKE;
  const isIrrigating = snap.flowState === FLOW_STATES.IRRIGATING;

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

  const timerVal = el('val-motor-timer');
  if (isIrrigating) {
    timerVal.textContent = `${snap.remainingSec}${t('secondsLeft')}`;
  } else if (isRefilling) {
    timerVal.textContent = `${snap.remainingSec}${t('secondsLeft')} (${t('plotRefilling')})`;
  } else {
    timerVal.textContent = `${FIXED_IRRIGATION_SEC}${t('secondsConfigured')}`;
  }

  if (isHw) {
    eventWrap.classList.remove('hidden');
    el('val-hw-event').textContent = state.hwLastEvent
      ? `${state.hwLastEvent.type} (${state.hwLastEvent.timeStr})`
      : t('hwNoEventYet');

    motorTypeBadge.textContent = t('physicalPumpLabel');
    motorTypeBadge.className = 'badge badge-live';

    const confirmedOn = sensor.isFresh && sensor.hwPumpOn === true;
    const awaitingConfirm = isIrrigating && !confirmedOn;

    el('pipe-well-lake').classList.toggle('flowing', isRefilling);
    el('pipe-lake-crop').classList.toggle('flowing', confirmedOn);
    el('plot-visual').classList.toggle('irrigating', confirmedOn);

    if (confirmedOn) {
      motorBadge.textContent = t('pumpOn');
      motorBadge.className = 'motor-pill motor-on';
    } else if (awaitingConfirm) {
      motorBadge.textContent = t('pumpStartingStatus');
      motorBadge.className = 'motor-pill motor-starting';
    } else {
      motorBadge.textContent = t('pumpOff');
      motorBadge.className = 'motor-pill motor-off';
    }

    if (snap.flowState === FLOW_STATES.EMERGENCY_STOPPED) {
      msgEl.textContent = t('emergencyActiveBanner');
      el('val-plot-status').textContent = t('plotLocked');
    } else if (!sensor.connected || !sensor.isFresh) {
      msgEl.textContent = t('hwPumpDisconnectedMsg');
      el('val-plot-status').textContent = t('plotStandby');
    } else if (isRefilling) {
      msgEl.textContent = `${t('refillingMsg')} (${snap.remainingSec}${t('secondsLeft')})`;
      el('val-plot-status').textContent = t('plotRefilling');
    } else if (snap.flowState === FLOW_STATES.WAITING_APPROVAL) {
      msgEl.textContent = t('hwWaitingApprovalMsg');
      approveBtn.classList.remove('hidden');
      el('val-plot-status').textContent = t('plotWaitingApproval');
    } else if (isIrrigating) {
      msgEl.textContent = `${t('hwAutoRunningMsg')} (${snap.remainingSec}${t('secondsLeft')})`;
      stopBtn.classList.remove('hidden');
      el('val-plot-status').textContent = t('plotIrrigating');
    } else if (snap.flowState === FLOW_STATES.INSUFFICIENT_WATER) {
      msgEl.textContent = t('insufficientWaterMsg');
      el('val-plot-status').textContent = t('plotShortage');
    } else if (snap.flowState === FLOW_STATES.STOPPED_BY_FARMER) {
      msgEl.textContent = t('stoppedByFarmerMsg');
      if (d?.irrigationRequired) {
        rerunBtn.classList.remove('hidden');
      }
      el('val-plot-status').textContent = t('plotStandby');
    } else if (snap.flowState === FLOW_STATES.COMPLETED) {
      msgEl.textContent = state.hwAlert
        ? `⚠️ ALERT: ${state.hwAlert.code} — ${t('completedMsg')}`
        : t('completedMsg');
      if (d?.irrigationRequired) {
        rerunBtn.classList.remove('hidden');
      }
      el('val-plot-status').textContent = t('plotCompleted');
    } else {
      msgEl.textContent = confirmedOn ? t('hwPumpOnMsg') : t('hwPumpOffMsg');
      el('val-plot-status').textContent = confirmedOn ? t('plotIrrigating') : t('plotStandby');
    }
    return;
  }

  // Simulation Mode
  eventWrap.classList.add('hidden');
  el('pipe-well-lake').classList.toggle('flowing', isRefilling);
  el('pipe-lake-crop').classList.toggle('flowing', isIrrigating);
  el('plot-visual').classList.toggle('irrigating', isIrrigating);

  motorTypeBadge.textContent = t('simMotorLabel');
  motorTypeBadge.className = 'badge badge-sim';

  motorBadge.textContent = isIrrigating ? t('pumpOn') : t('pumpOff');
  motorBadge.className = `motor-pill ${isIrrigating ? 'motor-on' : 'motor-off'}`;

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
  } else if (snap.flowState === FLOW_STATES.STOPPED_BY_FARMER) {
    msgEl.textContent = t('stoppedByFarmerMsg');
    if (d?.irrigationRequired) {
      rerunBtn.classList.remove('hidden');
    }
    el('val-plot-status').textContent = t('plotStandby');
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
  state.weatherError = '';
  persistSettings();

  // Hardware Mode must NOT fetch live weather API data
  if (state.sensorSourceMode === 'hw') {
    await runEvaluationAndRender();
    return;
  }

  state.weatherPreset = 'live';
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
  stopHwStalenessWatcher();
  await waterFlow.stopManually({ userInitiated: false });
  // Ensure emergency hardware lock doesn't freeze Simulation Mode demos
  if (waterFlow.getSnapshot().flowState === FLOW_STATES.EMERGENCY_STOPPED) {
    await waterFlow.clearEmergencyStop();
  }
  await runEvaluationAndRender({ resetCycle: true });
}

async function switchToHardwareMode() {
  if (state.sensorSourceMode === 'hw') return;
  state.sensorSourceMode = 'hw';
  state.activeScenarioId = null;
  state.weatherError = '';
  await waterFlow.stopManually({ userInitiated: false });
  if (state.arduinoConnected) {
    waterFlow.engageReconnectSafetyLock();
  }
  startHwStalenessWatcher();
  await runEvaluationAndRender({ resetCycle: true });
}

async function handleApprovePump() {
  const snap = waterFlow.getSnapshot();
  if (snap.flowState === FLOW_STATES.EMERGENCY_STOPPED) return;

  const sensor = getActiveMoistureInput();
  if (state.sensorSourceMode === 'hw') {
    if (!state.arduinoConnected || !sensor.isFresh || !sensor.sensorValid) {
      logEvent('Approval blocked: Arduino disconnected or sensor data stale/invalid.', 'warning');
      await runEvaluationAndRender();
      return;
    }
  }

  // Revalidate decision & water availability right before starting physical/simulated pump
  const decision = evaluateFarmDecision({
    moisturePct: sensor.moisturePct,
    sensorValid: sensor.sensorValid,
    weather: getActiveWeather(),
    cropId: state.cropId,
    stageId: state.stageId,
    soilId: state.soilId
  });
  state.currentDecision = decision;

  if (!decision.irrigationRequired || state.simLakePct < LAKE_MIN_PCT) {
    logEvent('Approval blocked: conditions no longer require or permit irrigation.', 'warning');
    await runEvaluationAndRender();
    return;
  }

  await waterFlow.approveAndStartIrrigation();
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
    state.hwError = '';
    try {
      await serialService.connect();
      state.sensorSourceMode = 'hw';
      state.weatherError = '';
      startHwStalenessWatcher();
      await runEvaluationAndRender();
    } catch (err) {
      state.hwError = err.message;
      logEvent(`Arduino connect failed: ${err.message}`, 'danger');
      renderAll();
    }
  });

  el('select-hw-weather').addEventListener('change', async (e) => {
    state.hwWeatherPreset = e.target.value;
    await waterFlow.resetForScenario();
    await runEvaluationAndRender({ resetCycle: true });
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

  // Advanced Settings (Fixed 10s irrigation timer; configurable simulated refill timer)
  el('input-irrigation-sec').addEventListener('change', () => {
    state.irrigationDurationSec = FIXED_IRRIGATION_SEC;
    el('input-irrigation-sec').value = String(FIXED_IRRIGATION_SEC);
    persistSettings();
    renderWaterAndMotor();
  });

  el('input-refill-sec').addEventListener('change', (e) => {
    state.lakeRefillDurationSec = Math.max(3, Math.min(30, Number(e.target.value) || 6));
    persistSettings();
  });

  // Motor Action Buttons
  el('btn-approve-pump').addEventListener('click', handleApprovePump);

  el('btn-stop-pump').addEventListener('click', () => {
    waterFlow.stopManually({ userInitiated: true });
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
