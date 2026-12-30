const ZERO_WIDTH = /[\u200B-\u200D\uFEFF\u2060\u180E]/g;
const LINK_PATTERNS: RegExp[] = [
  /\bhttps?:\/\//i,
  /\bwww\.[a-z0-9-]+\.[a-z]{2,}/i,
  /\b[a-z0-9-]+\.(com|net|org|io|gg|me|ly|to|co|app|dev|xyz|link|site|onion)\b/i,
  /\bt\.me\/|\bdiscord\.gg\/|\bbit\.ly\/|\bwa\.me\//i,
  /@[a-z0-9._%+-]+\.[a-z]{2,}/i, // email
  /(?:\+?\d[\s().-]?){9,}/, // phone-ish
  /\b(?:1[3-9]\d)\d{8}\b/, // CN mobile
  /\b[a-z0-9]{27,}\b/i, // bare long token
];

export function normalizeForScan(s: string): string {
  return s
    .normalize("NFKC")
    .replace(ZERO_WIDTH, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function containsLink(s: string): boolean {
  const n = normalizeForScan(s);
  if (/(?:\.[ \t]*){2,}/.test(n)) return true; // "example . com" style
  return LINK_PATTERNS.some((re) => re.test(n));
}

export function validateText(
  text: string,
  opts: { max: number; allowEmpty?: boolean },
) {
  if (typeof text !== "string")
    return { ok: false as const, reason: "not-a-string" };
  if (!opts.allowEmpty && text.trim().length === 0)
    return { ok: false as const, reason: "empty" };
  if (text.length > opts.max) return { ok: false as const, reason: "too-long" };
  if (text.includes("\u0000"))
    return { ok: false as const, reason: "null-byte" };
  if (containsLink(text)) return { ok: false as const, reason: "link" };
  return { ok: true as const };
}
