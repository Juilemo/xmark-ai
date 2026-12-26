import { DEFAULT_SETTINGS } from './constants.ts';
import type { LLMSettings } from './types.ts';

const SETTINGS_KEY = 'xmark_ai_settings_v1';

export async function loadSettings(): Promise<LLMSettings> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(SETTINGS_KEY);
      if (res[SETTINGS_KEY]) {
        return { ...DEFAULT_SETTINGS, ...(res[SETTINGS_KEY] as Partial<LLMSettings>) };
      }
      return { ...DEFAULT_SETTINGS };
    }
  } catch {
    // fallback below
  }
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<LLMSettings>) };
  } catch {
    // ignore
  }
  return { ...DEFAULT_SETTINGS };
}

export async function saveSettings(patch: Partial<LLMSettings>): Promise<LLMSettings> {
  const current = await loadSettings();
  const next: LLMSettings = { ...current, ...patch };
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [SETTINGS_KEY]: next });
      return next;
    }
  } catch {
    // fallback below
  }
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function applyTheme(theme: LLMSettings['theme']): void {
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  root.classList.toggle('dark', isDark);
}
