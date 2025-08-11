import type { SettingsV1, StorageShape } from './types';

const DEFAULT_SETTINGS: SettingsV1 = {
  schemaVersion: 1,
  pat: undefined,
  slaSections: [],
  warnThresholdPercent: 80,
  okColor: '#22c55e',
  warnColor: '#f59e0b',
  overdueColor: '#ef4444',
  uiLanguage: 'auto',
  allowedProjectIds: [],
};

export async function getSettings(): Promise<SettingsV1> {
  const raw = (await chrome.storage.local.get(null)) as StorageShape;
  const validated = migrateAndValidate(raw);
  // Initialize defaults on first run (persist schemaVersion and defaults)
  if (typeof raw?.schemaVersion !== 'number') {
    await chrome.storage.local.set(validated as unknown as Record<string, unknown>);
  }
  return validated;
}

export async function setSettings(next: Partial<SettingsV1>): Promise<void> {
  const current = await getSettings();
  const merged: SettingsV1 = { ...current, ...next, schemaVersion: 1 };
  await chrome.storage.local.set(merged as unknown as Record<string, unknown>);
}

export function onSettingsChanged(handler: (next: SettingsV1) => void): () => void {
  const listener = async (changes: { [key: string]: chrome.storage.StorageChange }, areaName: string) => {
    if (areaName !== 'local') return;
    // If any of our keys changed, emit consolidated settings
    const keys = [
      'schemaVersion',
      'pat',
      'slaSections',
      'warnThresholdPercent',
      'okColor',
      'warnColor',
      'overdueColor',
      'enableBoardView',
      'uiLanguage',
    ];
    if (!keys.some((k) => k in changes)) return;
    handler(await getSettings());
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

function migrateAndValidate(raw: StorageShape | undefined): SettingsV1 {
  const withDefaults: SettingsV1 = {
    ...DEFAULT_SETTINGS,
    ...(raw as Partial<SettingsV1>),
    schemaVersion: 1,
  };

  // Coerce and validate primitives
  withDefaults.warnThresholdPercent = clampNumber(
    toNumberOrDefault((raw as StorageShape)?.warnThresholdPercent, DEFAULT_SETTINGS.warnThresholdPercent),
    0,
    100
  );

  withDefaults.okColor = toStringOrDefault((raw as StorageShape)?.okColor, DEFAULT_SETTINGS.okColor);
  withDefaults.warnColor = toStringOrDefault((raw as StorageShape)?.warnColor, DEFAULT_SETTINGS.warnColor);
  withDefaults.overdueColor = toStringOrDefault((raw as StorageShape)?.overdueColor, DEFAULT_SETTINGS.overdueColor);

  const uiLang = (raw as StorageShape)?.uiLanguage;
  withDefaults.uiLanguage = uiLang === 'ru' || uiLang === 'en' || uiLang === 'auto' ? uiLang : 'auto';

  // Validate allowed projects
  const ids = (raw as StorageShape)?.allowedProjectIds;
  withDefaults.allowedProjectIds = Array.isArray(ids)
    ? ids.map((id) => String(id).trim()).filter((id) => /^\d+$/.test(id))
    : [];

  // Validate sections
  const sections = (raw as StorageShape)?.slaSections;
  withDefaults.slaSections = Array.isArray(sections)
    ? sections
        .map((s) => ({
          name: toStringOrDefault((s as any)?.name, '').trim(),
          days: normalizeDays((s as any)?.days),
        }))
        .filter((s) => s.name.length > 0)
    : [];

  // Do not persist PAT in logs
  return withDefaults;
}

function normalizeDays(value: unknown): number | null {
  if (value === null) return null;
  const n = typeof value === 'string' && value.trim().toLowerCase() === 'null' ? null : value;
  if (n === null) return null;
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.trunc(num);
}

function toNumberOrDefault(value: unknown, def: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : def;
}

function toStringOrDefault(value: unknown, def: string): string {
  return typeof value === 'string' ? value : def;
}

function clampNumber(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}


