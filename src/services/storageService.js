/**
 * Browser LocalStorage helper for saving basic ShetiMitra AI farm settings.
 * Fixed 10-second irrigation duration is enforced regardless of saved preferences.
 */

const STORAGE_KEY = 'shetimitra_ai_settings_v2';
export const FIXED_IRRIGATION_DURATION_SEC = 10;

export const DEFAULT_SETTINGS = {
  lang: 'en',
  cropId: 'cotton',
  soilId: 'black',
  stageId: 'flowering',
  locationQuery: 'Pune',
  operatingMode: 'suggestion', // Default: 'suggestion' | 'auto'
  irrigationDurationSec: FIXED_IRRIGATION_DURATION_SEC,
  lakeRefillDurationSec: 6
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      // Enforce fixed 10s exhibition duration; ignore any old saved duration
      irrigationDurationSec: FIXED_IRRIGATION_DURATION_SEC
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...settings,
        irrigationDurationSec: FIXED_IRRIGATION_DURATION_SEC
      })
    );
  } catch {
    // Ignore storage quota / private-browsing errors cleanly
  }
}
