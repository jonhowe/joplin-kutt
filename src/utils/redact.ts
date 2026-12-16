export function redact(text: string, secrets: string[]): string {
  const patterns = secrets.filter(Boolean).sort((a, b) => b.length - a.length)
    .map(secret => secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return text.replace(new RegExp([
    String.raw`[xX]-[aA][pP][iI]-(?:[kK][eE][yY]|[aA][uU][tT][hH])["']?[ \t]*:[ \t]*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)`,
    ...patterns,
  ].join('|'), 'g'), '[redacted]');
}
