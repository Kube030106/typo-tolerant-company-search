export {
  computeNumberDiffSpans,
  editDistance,
  getMaxTypos,
} from './distance';
export { formatIncorporationDate, formatInrCapital } from './format';
export {
  buildIndexedField,
  COMPANY_NUMBER_PATTERN,
  getTokenWeight,
  looksLikeCompanyNumber,
  normalizeCompanyNumber,
  normalizeCoreText,
  normalizeText,
  tokenizeText,
} from './normalize';
export { buildSearchIndex, parseCompaniesCsv } from './parse';
export { DEFAULT_PAGE_SIZE, searchCompanies } from './search';
export type {
  Company,
  DidYouMeanSuggestion,
  FacetCounts,
  FacetOption,
  HighlightSpan,
  IndexedCompany,
  IndexedField,
  MatchBadgeKind,
  MatchField,
  MatchTier,
  ParseResult,
  SearchFilters,
  SearchIndex,
  SearchMatch,
  SearchOptions,
  SearchResponse,
  SkippedRow,
  TextToken,
} from './types';
