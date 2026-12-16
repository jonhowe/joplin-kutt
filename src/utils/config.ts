export function normalizeKuttOrigin(input: string): string {
  try {
    const value = input.trim();
    const url = new URL(value);
    if (/^https?:\/\/[^/?#@\s\\]+(?:\/(?:api(?:\/v2)?\/?)?)?$/i.test(value)) return url.origin;
  } catch { /* Use the same message for all invalid origins. */ }
  throw new Error('Kutt server URL must be an http or https origin.');
}

export function normalizeDomain(input: string): string {
  const domain = input.trim();
  if (!domain) return '';
  const match = /^([a-z0-9-]+(?:\.[a-z0-9-]+)*\.?)(?::([0-9]{1,5}))?$/i.exec(domain);
  if (match && (!match[2] || (+match[2] > 0 && +match[2] <= 65535))
    && match[1].length <= 254 && match[1].replace(/\.$/, '').split('.').every(label =>
      label.length <= 63 && !label.startsWith('-') && !label.endsWith('-'))) return domain;
  throw new Error('Custom domain must be a hostname, not a URL.');
}
