/**
 * URLs that come from an API response (for example a Nova console URL) and are then opened in a
 * window or iframe. Only http(s) is allowed: a `javascript:` or `data:` URL opened from this origin
 * would run with access to the session token in localStorage.
 */
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

/** absolute http(s) URL string, or null when the value is not a safe URL */
export function safeExternalUrl(value, base = globalThis.location?.origin) {
  if (typeof value !== 'string' || !value.trim()) return null;
  let parsed;
  try {
    parsed = base ? new URL(value.trim(), base) : new URL(value.trim());
  } catch {
    return null;
  }
  return ALLOWED_PROTOCOLS.has(parsed.protocol) ? parsed.href : null;
}
