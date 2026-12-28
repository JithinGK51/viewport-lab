/**
 * Normalize an arbitrary URL string for previewing.
 */
export function normalizeUrl(url) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (/^[a-z][\w+.-]*:(?!\d)/i.test(trimmed) && !/^(https?|file):\/\//i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed) || /^file:\/\//i.test(trimmed)) return trimmed;
  if (/^localhost|^\d+\.\d+\.\d+\.\d+|^\[::1\]/.test(trimmed)) return `http://${trimmed}`;
  return `https://${trimmed}`;
}

/**
 * Test whether a URL string is navigable (http, https, file protocol).
 */
export function isValidTargetUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return ['http:', 'https:', 'file:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

