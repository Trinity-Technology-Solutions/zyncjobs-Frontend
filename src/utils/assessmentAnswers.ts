export function assessmentOptionIndex(value: unknown, options: unknown): number | undefined {
  if (!Array.isArray(options) || value == null) return undefined;
  const normalize = (text: string) => text.trim().replace(/^[A-Z][.)]\s+/i, '').trim();
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return undefined;
    if (!/^\d+$/.test(text)) {
      const exact = options.indexOf(text);
      if (exact >= 0) return exact;
      const normalized = normalize(text);
      const index = options.findIndex(option => typeof option === 'string' && normalize(option) === normalized);
      if (index >= 0 && !options.some((option, i) => i > index && typeof option === 'string' && normalize(option) === normalized)) return index;
      const letter = text.match(/^([A-Z])[.)]?$/i);
      if (!letter) return undefined;
      value = letter[1].toUpperCase().charCodeAt(0) - 65;
    } else value = Number(text);
  }
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < options.length ? value : undefined;
}
