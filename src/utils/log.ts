import type { SettingsApi } from '../settings';
import { redact } from './redact';

export interface Log {
  clean(value: unknown): Promise<string>;
  debug(value: unknown): Promise<void>;
  info(value: unknown): Promise<void>;
  warn(value: unknown): Promise<void>;
  error(value: unknown): Promise<void>;
}

export function createLog(settings: SettingsApi): Log {
  async function clean(value: unknown): Promise<string> {
    try {
      const keys = await settings.values(['apiKey', 'joplinPassword']);
      const secrets = [keys.apiKey, typeof keys.apiKey === 'string' && keys.apiKey.trim(), keys.joplinPassword]
        .filter((key): key is string => typeof key === 'string');
      const message = value && typeof value === 'object' && 'message' in value ? value.message : undefined;
      return redact(typeof message === 'string' ? message : String(value), secrets);
    } catch { return 'Unexpected Kutt plugin error.'; }
  }

  function write(level: 'debug' | 'info' | 'warn' | 'error', value: unknown): Promise<void> {
    return (async () => {
      if ((level === 'debug' || level === 'info') && !await settings.value('debug')) return;
      console[level](`[kutt] ${await clean(value)}`);
    })().catch(() => { console.error('[kutt] Could not read plugin settings.'); });
  }

  return {
    clean, debug: (value: unknown) => write('debug', value), info: (value: unknown) => write('info', value),
    warn: (value: unknown) => write('warn', value), error: (value: unknown) => write('error', value),
  };
}
