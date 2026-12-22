const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/,
  /\bglpat-[A-Za-z0-9_-]{20,}/,
  /\bnpm_[A-Za-z0-9]{36}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\bsq[aup]_[a-f0-9]{40}\b/,
  /\bxox[abeprs]-[A-Za-z0-9-]{10,}/,
  /\bAIza[A-Za-z0-9_-]{35}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  // A quoted literal given to something named like a secret.
  /(?:password|passwd|secret|token|api_?key|private_?key|credential)\w*["']?\s*[:=]\s*(["'`])[^"'`\s]{12,}\1/i,
];

const REMOVED = '[removed: looked like a secret]';

/** `known` holds secrets this process has itself, which are found whatever they look like. */
export function looksLikeSecret(text: string, known: readonly string[] = []): boolean {
  return known.some((secret) => text.includes(secret)) || SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

/** Removes whole lines, because a pattern can match only part of a secret. */
export function redactSecrets(text: string, known: readonly string[] = []): string {
  let insideKey = false;
  return text
    .split('\n')
    .map((line) => {
      if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(line)) insideKey = true;
      const hide = insideKey || looksLikeSecret(line, known);
      if (/-----END [A-Z ]*PRIVATE KEY-----/.test(line)) insideKey = false;
      return hide ? REMOVED : line;
    })
    .join('\n');
}
