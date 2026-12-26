import { isFormatId, type FormatId } from './formats.ts';

// Storage may contain preferences from older versions or deleted keys.
export function lastFormat(value: unknown): FormatId {
  return isFormatId(value) ? value : 'tsv';
}

export function disabledHosts(value: unknown): Record<string, boolean> {
  const hosts: Record<string, boolean> = Object.create(null);
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [host, disabled] of Object.entries(value)) {
      if (disabled === true) hosts[host] = true;
    }
  }
  return hosts;
}
