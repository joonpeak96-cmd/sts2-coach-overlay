/**
 * Formats Slay the Spire 2 rich-text tokens into clean readable text.
 *
 * Examples:
 *  - "Add a 0[energy:1] copy" -> "Add a 0 Energy copy"
 *  - "Gain [energy:2]."       -> "Gain 2 Energy."
 *  - "Gain [star:3]."         -> "Gain 3 Star."
 *  - "[gold]Vulnerable[/gold]"-> "Vulnerable"
 */
export function formatSts2Text(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw;

  // Prefixed numbers before energy/star icon tokens (e.g. "0[energy:1]" -> "0 Energy")
  text = text.replace(/(\d+)\s*\[energy:\d+\]/gi, '$1 Energy');
  text = text.replace(/\[energy:(\d+)\]/gi, '$1 Energy');

  text = text.replace(/(\d+)\s*\[star:\d+\]/gi, '$1 Star');
  text = text.replace(/\[star:(\d+)\]/gi, '$1 Star');

  // Strip STS2 / Godot BBCode tags while preserving inner text
  text = text.replace(
    /\[\/?(?:gold|blue|red|green|purple|orange|yellow|gray|grey|white|b|i|u|sine|jitter|rainbow|center|left|right|font_size(?:=[^\]]+)?|color(?:=[^\]]+)?)\]/gi,
    '',
  );

  // Normalize extra spaces per line while preserving line breaks
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1))
    .join('\n')
    .trim();
}

/**
 * Converts a prefixed STS2 save ID (e.g. "CARD.STRIKE_IRONCLAD", "RELIC.BURNING_BLOOD",
 * "CHARACTER.IRONCLAD", "ENCOUNTER.VANTOM_BOSS") or PascalCase name ("BurningBlood")
 * into canonical UPPER_SNAKE_CASE Codex ID ("STRIKE_IRONCLAD", "BURNING_BLOOD").
 */
export function normalizeSts2Id(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  let cleaned = raw.trim();

  // Strip known STS2 v14-v22 namespace prefixes
  cleaned = cleaned.replace(
    /^(?:CARD|RELIC|POTION|CHARACTER|ENCOUNTER|ENCHANTMENT|MONSTER|POWER|ACT|ANCIENT|EVENT)\./i,
    '',
  );

  // Convert PascalCase or camelCase (e.g., "BurningBlood" -> "BURNING_BLOOD")
  if (!cleaned.includes('_') && /[a-z][A-Z]/.test(cleaned)) {
    cleaned = cleaned.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  }

  return cleaned
    .replace(/[\s-]+/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '')
    .toUpperCase();
}

export function formatDisplayName(id: string): string {
  const norm = normalizeSts2Id(id);
  if (!norm) return 'Unknown';
  return norm
    .replace(/_(?:BOSS|ELITE|NORMAL|WEAK)$/, '')
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');
}

export function formatPercent(ratio: number, digits = 1): string {
  if (!Number.isFinite(ratio)) return '0.0%';
  return `${(ratio * 100).toFixed(digits)}%`;
}
