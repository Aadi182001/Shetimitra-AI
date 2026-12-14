/**
 * ShetiMitra AI - Transparent Crop-Aware Rule-Based Decision Engine
 *
 * Evaluates:
 *   1. Sensor validity & moisture reading
 *   2. Crop type + growth stage + soil type (for effective dry/wet thresholds)
 *   3. Weather forecast (expected rainfall amount, probability, and timing)
 *
 * NOTE: These are transparent demonstration rules for school science education,
 * NOT a trained machine-learning model or universal agronomic standards.
 */

import { CROPS, SOIL_TYPES } from '../data/crops.js';

export const RECOMMENDATION_CODES = {
  IRRIGATE_NOW: 'IRRIGATE_NOW',
  WAIT_FOR_RAIN: 'WAIT_FOR_RAIN',
  MOISTURE_SUFFICIENT: 'MOISTURE_SUFFICIENT',
  CHECK_DRAINAGE: 'CHECK_DRAINAGE',
  INSUFFICIENT_DATA: 'INSUFFICIENT_DATA'
};

/**
 * Evaluates current farm, soil sensor, and weather inputs.
 * @returns {object} Decision object with recommendation code, thresholds, status, and bilingual explanations.
 */
export function evaluateFarmDecision({
  moisturePct,
  sensorValid,
  weather,
  cropId,
  stageId,
  soilId
}) {
  const crop = CROPS[cropId] || CROPS.cotton;
  const stage = crop.stages[stageId] || Object.values(crop.stages)[0];
  const soil = SOIL_TYPES[soilId] || SOIL_TYPES.loamy;

  // Calculate transparent crop + stage + soil thresholds
  const dryThreshold = clamp(crop.baseDryMax + stage.dryOffset + soil.dryOffset, 20, 60);
  const wetThreshold = clamp(crop.baseWetMin + soil.wetOffset, 65, 90);

  // 1. Check sensor validity first
  if (!sensorValid || moisturePct === null || moisturePct === undefined || Number.isNaN(Number(moisturePct))) {
    return {
      code: RECOMMENDATION_CODES.INSUFFICIENT_DATA,
      irrigationRequired: false,
      moistureCategory: 'unknown',
      dryThreshold,
      wetThreshold,
      severity: 'warning',
      explanationEn:
        'No valid soil moisture reading is available from the sensor. Connect Arduino or check the sensor wiring on pin A0.',
      explanationMr:
        'माती सेन्सरकडून वैध वाचन मिळालेले नाही. कृपया Arduino कनेक्शन किंवा पिन A0 वरील सेन्सर तपासा.',
      ruleTrace: [
        `Crop: ${crop.nameEn} (${stage.nameEn})`,
        `Soil: ${soil.nameEn}`,
        'Sensor check failed: waiting for valid reading'
      ]
    };
  }

  const moisture = clamp(Math.round(Number(moisturePct)), 0, 100);

  // Classify moisture status: Dry, Moderate, Wet
  let moistureCategory = 'moderate';
  if (moisture < dryThreshold) {
    moistureCategory = 'dry';
  } else if (moisture >= wetThreshold) {
    moistureCategory = 'wet';
  }

  const rainProb = Number(weather?.rainProbabilityPct ?? 0);
  const rainMm = Number(weather?.expectedRainMm ?? 0);
  const rainTimingHours = weather?.rainTimingHours;
  const tempC = Number(weather?.temperatureC ?? 28);

  // 2. Excess water / drainage risk check
  if (moistureCategory === 'wet') {
    const heavyRainComing = rainMm >= 8 || rainProb >= 70;
    return {
      code: RECOMMENDATION_CODES.CHECK_DRAINAGE,
      irrigationRequired: false,
      moistureCategory,
      dryThreshold,
      wetThreshold,
      severity: 'warning',
      explanationEn: heavyRainComing
        ? `Soil moisture is already high (${moisture}%, above ${wetThreshold}% limit for ${soil.nameEn}) and more rain (${rainMm} mm) is forecast. Keep pump OFF and ensure field drainage channels are clear for ${crop.nameEn}.`
        : `Soil moisture is very high (${moisture}%, above ${wetThreshold}% limit for ${crop.nameEn} in ${soil.nameEn}). Keep the pump OFF and check drainage to prevent root rot.`,
      explanationMr: heavyRainComing
        ? `जमिनीत आधीच जास्त ओलावा आहे (${moisture}%) आणि ${rainMm} mm पावसाचा अंदाज आहे. पंप बंद ठेवा आणि ${crop.nameMr} पिकासाठी पाण्याचा निचरा होण्याची व्यवस्था तपासा.`
        : `${soil.nameMr} जमिनीत ${crop.nameMr} पिकासाठी ओलावा जास्त झाला आहे (${moisture}%). मुळांना इजा होऊ नये म्हणून पंप बंद ठेवा आणि निचरा तपासा.`,
      ruleTrace: [
        `Moisture ${moisture}% ≥ Wet Limit ${wetThreshold}%`,
        `Soil: ${soil.nameEn} (${soil.retentionEn})`,
        'Action: Keep pump OFF & check drainage'
      ]
    };
  }

  // 3. Dry soil -> check if rain is expected soon before running the pump!
  if (moistureCategory === 'dry') {
    const meaningfulRainExpected =
      (rainProb >= 60 && rainMm >= stage.rainWaitToleranceMm * 0.6) ||
      rainMm >= stage.rainWaitToleranceMm;

    if (meaningfulRainExpected) {
      const timingTextEn =
        rainTimingHours !== null && rainTimingHours !== undefined
          ? `within ~${rainTimingHours + 1} hour(s)`
          : 'in the next 6 hours';
      const timingTextMr =
        rainTimingHours !== null && rainTimingHours !== undefined
          ? `सुमारे ${rainTimingHours + 1} तासात`
          : 'पुढील ६ तासांत';

      return {
        code: RECOMMENDATION_CODES.WAIT_FOR_RAIN,
        irrigationRequired: false,
        moistureCategory,
        dryThreshold,
        wetThreshold,
        severity: 'info',
        explanationEn: `Soil is dry (${moisture}% < ${dryThreshold}% target for ${crop.nameEn} at ${stage.nameEn}), but ${rainMm} mm rain (${rainProb}% chance) is expected ${timingTextEn}. Wait for rain to save water and electricity, then recheck.`,
        explanationMr: `माती कोरडी आहे (${moisture}%), पण ${timingTextMr} सुमारे ${rainMm} mm पाऊस (${rainProb}% शक्यता) अपेक्षित आहे. पाणी आणि वीज वाचवण्यासाठी पावसाची प्रतीक्षा करा व नंतर पुन्हा तपासा.`,
        ruleTrace: [
          `Moisture ${moisture}% < Dry Trigger ${dryThreshold}%`,
          `Rain Forecast: ${rainMm} mm (${rainProb}% chance) ${timingTextEn}`,
          'Action: Save water — wait for rain'
        ]
      };
    }

    // Dry soil and no significant rain expected -> Irrigate Now!
    return {
      code: RECOMMENDATION_CODES.IRRIGATE_NOW,
      irrigationRequired: true,
      moistureCategory,
      dryThreshold,
      wetThreshold,
      severity: 'action',
      explanationEn: `${crop.nameEn} in ${stage.nameEn} (${soil.nameEn}) needs moisture above ${dryThreshold}%. Current moisture is ${moisture}% (Dry), temperature is ${tempC}°C, and rain chance is low (${rainProb}%, ${rainMm} mm). Proceed to water-availability check and irrigate.`,
      explanationMr: `${crop.nameMr} (${stage.nameMr}) पिकासाठी ${soil.nameMr} जमिनीत ${dryThreshold}% पेक्षा जास्त ओलावा हवा आहे. सध्या ओलावा फक्त ${moisture}% (कोरडी) आहे आणि पावसाची शक्यता कमी (${rainProb}%) आहे. त्यामुळे आता सिंचन करणे गरजेचे आहे.`,
      ruleTrace: [
        `Moisture ${moisture}% < Dry Trigger ${dryThreshold}%`,
        `Crop/Stage: ${crop.nameEn} – ${stage.nameEn}`,
        `Rain Forecast: Low (${rainMm} mm, ${rainProb}%)`,
        'Action: Irrigation required → Check Lake & Well'
      ]
    };
  }

  // 4. Moderate moisture -> Sufficient!
  return {
    code: RECOMMENDATION_CODES.MOISTURE_SUFFICIENT,
    irrigationRequired: false,
    moistureCategory,
    dryThreshold,
    wetThreshold,
    severity: 'success',
    explanationEn: `Soil moisture is ${moisture}% (Moderate), which is inside the healthy ${dryThreshold}%–${wetThreshold}% range for ${crop.nameEn} (${stage.nameEn}) in ${soil.nameEn}. No irrigation needed right now.`,
    explanationMr: `जमिनीतील ओलावा ${moisture}% (मध्यम) असून ${crop.nameMr} (${stage.nameMr}) पिकासाठी ${dryThreshold}%–${wetThreshold}% या योग्य मर्यादेत आहे. सध्या सिंचनाची गरज नाही.`,
    ruleTrace: [
      `Moisture ${moisture}% within ${dryThreshold}%–${wetThreshold}%`,
      `Crop/Stage: ${crop.nameEn} – ${stage.nameEn}`,
      'Action: Keep motor OFF'
    ]
  };
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}
