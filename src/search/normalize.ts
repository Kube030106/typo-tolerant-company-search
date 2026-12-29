import type { IndexedField, TextToken } from './types';

const LEGAL_SUFFIX_MAP: Readonly<Record<string, string>> = {
  pvt: 'private',
  private: 'private',
  ltd: 'limited',
  limited: 'limited',
};

const TOKEN_REGEX = /[\p{L}\p{N}]+|&/gu;

/**
 * Tokenize original text while preserving exact character offsets back into the original string.
 * - Lowercases tokens
 * - Treats `&` as `and`
 * - Drops punctuation and brackets automatically
 * - Canonicalizes `pvt` -> `private` and `ltd` -> `limited`
 */
export function tokenizeText(original: string): TextToken[] {
  const tokens: TextToken[] = [];
  TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TOKEN_REGEX.exec(original)) !== null) {
    const chunk = match[0];
    const start = match.index;
    const end = start + chunk.length;
    const raw = chunk === '&' ? 'and' : chunk.toLowerCase();
    const canonical = LEGAL_SUFFIX_MAP[raw] ?? raw;
    const isLegalSuffix = Object.prototype.hasOwnProperty.call(LEGAL_SUFFIX_MAP, raw);
    const isIndia = canonical === 'india';

    tokens.push({
      raw,
      canonical,
      start,
      end,
      isLegalSuffix,
      isIndia,
    });
  }

  return tokens;
}

/**
 * Normalize text for display/comparison: lowercase, trim, collapse spaces,
 * drop punctuation/brackets, treat `&` as `and`, canonicalize Pvt/Ltd.
 */
export function normalizeText(input: string): string {
  return tokenizeText(input)
    .map((t) => t.canonical)
    .join(' ');
}

/**
 * Normalize text with legal suffixes (Pvt/Private/Ltd/Limited) removed.
 */
export function normalizeCoreText(input: string): string {
  return tokenizeText(input)
    .filter((t) => !t.isLegalSuffix)
    .map((t) => t.canonical)
    .join(' ');
}

/**
 * Pre-index a company name or old name field.
 */
export function buildIndexedField(original: string): IndexedField {
  const tokens = tokenizeText(original);
  const coreTokens = tokens.filter((t) => !t.isLegalSuffix);
  return {
    original,
    tokens,
    coreTokens,
    coreCompact: coreTokens.map((t) => t.canonical).join(''),
    coreText: coreTokens.map((t) => t.canonical).join(' '),
  };
}

/**
 * Normalize a company number by stripping all whitespace and uppercasing.
 */
export function normalizeCompanyNumber(input: string): string {
  return input.replace(/\s+/g, '').toUpperCase();
}

/**
 * Expected company number pattern:
 * U + 5 digits + 2-letter state code + 4-digit year + PTC/PLC + 6 digits (21 chars).
 */
export const COMPANY_NUMBER_PATTERN = /^U\d{5}[A-Z]{2}\d{4}(PTC|PLC)\d{6}$/;

/**
 * Heuristic check for whether user input looks like an attempted company number.
 */
export function looksLikeCompanyNumber(input: string): boolean {
  const num = normalizeCompanyNumber(input);
  if (num.length < 4) return false;
  if (COMPANY_NUMBER_PATTERN.test(num)) return true;

  // Contains PTC or PLC flanked by digits, or starts with U/L followed by 3+ digits
  if (/^[UL]\d{3,}/.test(num)) return true;
  if (/(PTC|PLC)\d{2,}/.test(num)) return true;
  if (/^\d{4,}$/.test(num)) return true;

  // Long single alphanumeric token with a high ratio of digits
  const digitCount = (num.match(/\d/g) ?? []).length;
  if (num.length >= 10 && /^[A-Z0-9]+$/.test(num) && digitCount >= Math.ceil(num.length * 0.4)) {
    return true;
  }

  return false;
}

/**
 * Weight for a core token. `India` is kept as a real word with lower weight.
 */
export function getTokenWeight(token: string): number {
  return token === 'india' ? 0.35 : 1.0;
}
