export interface Company {
  companyNumber: string;
  name: string;
  oldName: string;
  state: string;
  incorporated: string;
  status: string;
  paidUpCapitalInr: number;
}

export interface TextToken {
  /** Lowercased token from original text (& mapped to "and"). */
  raw: string;
  /** Canonical token (pvt -> private, ltd -> limited). */
  canonical: string;
  /** Character start offset (inclusive) in the original string. */
  start: number;
  /** Character end offset (exclusive) in the original string. */
  end: number;
  /** True for legal suffix words (pvt, private, ltd, limited). */
  isLegalSuffix: boolean;
  /** True for the word "india". */
  isIndia: boolean;
}

export interface IndexedField {
  original: string;
  tokens: TextToken[];
  /** Non-legal-suffix tokens with exact original offsets. */
  coreTokens: TextToken[];
  /** Compact string of core tokens joined without spaces. */
  coreCompact: string;
  /** Space-joined normalized core string. */
  coreText: string;
}

export interface IndexedCompany {
  company: Company;
  normalizedNumber: string;
  nameField: IndexedField;
  oldNameField: IndexedField | null;
  /** Number of rows in the dataset sharing this exact (trimmed) company name. */
  nameShareCount: number;
  /** Number of rows in the dataset sharing both exact name and state. */
  sameStateNameShareCount: number;
}

export interface SearchIndex {
  items: IndexedCompany[];
  /** Sorted distinct states discovered from the CSV. */
  states: string[];
  /** Distinct statuses discovered from the CSV (Active first, then alphabetical). */
  statuses: string[];
  /** Rows skipped due to validation failures. */
  skippedRows: SkippedRow[];
}

export interface SkippedRow {
  rowNumber: number;
  reason: string;
  raw: unknown;
}

export interface ParseResult {
  companies: Company[];
  skippedRows: SkippedRow[];
}

export interface HighlightSpan {
  start: number;
  end: number;
  variant?: 'match' | 'diff';
}

export type MatchTier =
  | 'exact_number'
  | 'exact_name'
  | 'exact_old_name'
  | 'prefix_or_all_words'
  | 'fuzzy_number'
  | 'fuzzy_name'
  | 'fuzzy_old_name';

export type MatchField = 'number' | 'name' | 'old_name';

export type MatchBadgeKind =
  | 'exact_number'
  | 'prefix_number'
  | 'partial_number'
  | 'fuzzy_number'
  | 'exact_name'
  | 'exact_old_name'
  | 'prefix_name'
  | 'all_words_name'
  | 'prefix_old_name'
  | 'all_words_old_name'
  | 'fuzzy_name'
  | 'fuzzy_old_name';

export interface SearchMatch {
  item: IndexedCompany;
  tier: MatchTier;
  /** Numeric rank order (lower is better). */
  tierRank: number;
  /** Higher is better within the same tier. */
  subScore: number;
  field: MatchField;
  badgeKind: MatchBadgeKind;
  reasonLabel: string;
  isFuzzy: boolean;
  editDistance: number;
  nameHighlights: HighlightSpan[];
  oldNameHighlights: HighlightSpan[];
  numberHighlights: HighlightSpan[];
}

export interface DidYouMeanSuggestion {
  company: Company;
  /** Suggested search string when clicked. */
  queryText: string;
  matchedField: 'name' | 'old_name';
  matchedLabel: string;
  matchedTokens: number;
  totalQueryTokens: number;
  editDistance: number;
  isFuzzy: boolean;
  highlights: HighlightSpan[];
  inActiveFilters: boolean;
}

export interface SearchFilters {
  states: string[];
  statuses: string[];
}

export interface FacetOption {
  value: string;
  count: number;
}

export interface FacetCounts {
  states: FacetOption[];
  statuses: FacetOption[];
}

export interface SearchOptions {
  query: string;
  filters?: SearchFilters;
  page?: number;
  pageSize?: number;
}

export interface SearchResponse {
  query: string;
  normalizedQuery: string;
  isBrowseMode: boolean;
  isSuffixOnlyQuery: boolean;
  looksLikeNumber: boolean;
  /** Results for the requested page (length <= pageSize). */
  results: SearchMatch[];
  /** Total matching results after filters. */
  totalCount: number;
  /** Total matching results for the query ignoring active filters. */
  unfilteredTotalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  facets: FacetCounts;
  suggestions: DidYouMeanSuggestion[];
}
