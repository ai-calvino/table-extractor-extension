// A local-only extension API fixture for DOM and browser tests. Never packaged.
import type { FormatId, FormatPreference } from '../src/formats.ts';
import type { LanguagePreference } from '../src/i18n.ts';
import type { ExtensionMessage, ScannedTable } from '../src/model.ts';

export interface TestPreferences {
  language?: LanguagePreference;
  lastFormat?: FormatId;
  formatPrefs?: FormatPreference[];
  hoverDisabledHosts?: Record<string, boolean>;
  hoverEnabled?: boolean;
  scanPageImages?: boolean;
}
export interface TestFrame {
  frameId: number;
  result: ScannedTable[] | null;
}
export interface TestInjection {
  target: chrome.scripting.InjectionTarget;
  files?: string[];
  args?: unknown[];
}

interface Fixture {
  language: string;
  initial?: TestPreferences;
  frames?: TestFrame[];
  url?: string;
  sample?: boolean;
}
type StorageChanges = Record<string, { oldValue: unknown; newValue: unknown }>;
type StorageListener = (changes: StorageChanges, area: 'local') => void;
type MessageListener = (message: ExtensionMessage, sender: { tab: { id: number } }) => void;

// Playwright serializes this function for page.addInitScript. Keep it self-contained.
export function fakeChrome({ language, initial = {}, frames = [], url, sample }: Fixture, win: object = window) {
  const prefs: TestPreferences = { ...initial };
  if (sample && location.pathname === '/sample') prefs.lastFormat = 'md';
  const listeners: StorageListener[] = [];
  const messages: MessageListener[] = [];
  const api = {
    i18n: { getUILanguage: () => language },
    tabs: {
      query: async () => [{ id: 1, url: url ?? 'https://reports.example.com/monthly' }],
      onRemoved: { addListener() {} }
    },
    scripting: {
      executeScript: async ({ files }: TestInjection): Promise<TestFrame[]> => files ? [] : frames
    },
    action: { setBadgeText: async (_details: { text: string }) => {}, setBadgeBackgroundColor: async () => {} },
    runtime: {
      onMessage: { addListener(fn: MessageListener) { messages.push(fn); } },
      sendMessage: async (message: ExtensionMessage) => messages.forEach(fn => fn(message, { tab: { id: 1 } })),
      openOptionsPage() {}
    },
    storage: {
      local: {
        async get(defaults: string | object, callback?: (data: object) => void) {
          const snapshot = { ...(typeof defaults === 'object' ? defaults : {}), ...structuredClone(prefs) };
          callback?.(snapshot);
          return snapshot;
        },
        async set(data: TestPreferences) {
          const changes: StorageChanges = {};
          for (const key of Object.keys(data) as (keyof TestPreferences)[]) {
            const oldValue = prefs[key];
            const value = data[key];
            if (JSON.stringify(value) === JSON.stringify(oldValue)) continue;
            Object.assign(prefs, { [key]: structuredClone(value) });
            changes[key] = { oldValue, newValue: structuredClone(value) };
          }
          if (Object.keys(changes).length) listeners.forEach(fn => fn(changes, 'local'));
        }
      },
      onChanged: { addListener(fn: StorageListener) { listeners.push(fn); } }
    }
  };
  // Preserve Chromium's built-in chrome object when testing a regular page.
  if ('chrome' in win && win.chrome && typeof win.chrome === 'object') Object.assign(win.chrome, api);
  else Object.assign(win, { chrome: api });
  return { prefs, api };
}
