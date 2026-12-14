/**
 * Browser LocalStorage helper for saving basic ShetiMitra AI farm settings.
 */

const STORAGE_KEY = 'shetimitra_ai_settings_v2';

export const DEFAULT_SETTINGS = {
  lang: 'en',
  cropId: 'cotton',
  soilId: 'black',
  stageId: 'flowering',
  locationQuery: 'Pune',
  operatingMode: 'suggestion', // Default: 'suggestion' | 'auto'
  irrigationDurationSec: 10,
  lakeRefillDurationSec: 6
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private-browsing errors cleanly
  }
}
