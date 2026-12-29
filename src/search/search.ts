import { evaluateCompany, type FieldAlignment } from './match';
import {
  looksLikeCompanyNumber,
  normalizeCompanyNumber,
  normalizeText,
  tokenizeText,
} from './normalize';
import type {
  DidYouMeanSuggestion,
  FacetCounts,
  IndexedCompany,
  SearchFilters,
  SearchIndex,
  SearchMatch,
  SearchOptions,
  SearchResponse,
} from './types';

export const DEFAULT_PAGE_SIZE = 20;
const MAX_SUGGESTIONS = 5;

function compareByCompanyTieBreak(a: IndexedCompany, b: IndexedCompany): number {
  const aActive = a.company.status === 'Active' ? 0 : 1;
  const bActive = b.company.status === 'Active' ? 0 : 1;
  if (aActive !== bActive) return aActive - bActive;

  const nameCmp = a.company.name.localeCompare(b.company.name, 'en', { sensitivity: 'base' });
  if (nameCmp !== 0) return nameCmp;

  return a.company.companyNumber.localeCompare(b.company.companyNumber, 'en');
}

function compareMatches(a: SearchMatch, b: SearchMatch): number {
  if (a.tierRank !== b.tierRank) return a.tierRank - b.tierRank;
  if (b.subScore !== a.subScore) return b.subScore - a.subScore;
  return compareByCompanyTieBreak(a.item, b.item);
}

function makeBrowseMatch(item: IndexedCompany): SearchMatch {
  return {
    item,
    tier: 'exact_name',
    tierRank: 0,
    subScore: 0,
    field: 'name',
    badgeKind: 'exact_name',
    reasonLabel: 'All companies',
    isFuzzy: false,
    editDistance: 0,
    nameHighlights: [],
    oldNameHighlights: [],
    numberHighlights: [],
  };
}

function computeFacets(
  matches: SearchMatch[],
  index: SearchIndex,
  stateFilter: Set<string>,
  statusFilter: Set<string>,
): FacetCounts {
  const stateCounts = new Map<string, number>();
  const statusCounts = new Map<string, number>();

  for (const s of index.states) stateCounts.set(s, 0);
  for (const st of index.statuses) statusCounts.set(st, 0);

  for (const m of matches) {
    const { state, status } = m.item.company;
    const stateOk = stateFilter.size === 0 || stateFilter.has(state);
    const statusOk = statusFilter.size === 0 || statusFilter.has(status);

    // State facet reflects query + selected status filter (not own state filter)
    if (statusOk) {
      stateCounts.set(state, (stateCounts.get(state) ?? 0) + 1);
    }
    // Status facet reflects query + selected state filter (not own status filter)
    if (stateOk) {
      statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
    }
  }

  return {
    states: index.states.map((value) => ({ value, count: stateCounts.get(value) ?? 0 })),
    statuses: index.statuses.map((value) => ({ value, count: statusCounts.get(value) ?? 0 })),
  };
}

interface RawPartialCandidate {
  item: IndexedCompany;
  field: 'name' | 'old_name';
  alignment: FieldAlignment;
  inActiveFilters: boolean;
}

function buildSuggestions(
  partials: RawPartialCandidate[],
  queryOnlyIndia: boolean,
): DidYouMeanSuggestion[] {
  // Filter out pure-"India"-only accidental partial matches when the query has distinctive words
  const meaningful = partials.filter((p) => {
    if (queryOnlyIndia) return true;
    return p.alignment.nonIndiaMatched > 0;
  });

  meaningful.sort((a, b) => {
    // Prefer suggestions within active filters
    if (a.inActiveFilters !== b.inActiveFilters) return a.inActiveFilters ? -1 : 1;
    // Higher weighted coverage first
    if (b.alignment.weightedMatched !== a.alignment.weightedMatched) {
      return b.alignment.weightedMatched - a.alignment.weightedMatched;
    }
    if (b.alignment.matchedQueryCount !== a.alignment.matchedQueryCount) {
      return b.alignment.matchedQueryCount - a.alignment.matchedQueryCount;
    }
    if (a.alignment.totalEdits !== b.alignment.totalEdits) {
      return a.alignment.totalEdits - b.alignment.totalEdits;
    }
    // Prefer current name over old name
    if (a.field !== b.field) return a.field === 'name' ? -1 : 1;
    if (b.alignment.score !== a.alignment.score) return b.alignment.score - a.alignment.score;
    return compareByCompanyTieBreak(a.item, b.item);
  });

  // Deduplicate by suggested display text (normalized) so users get distinct suggestions
  const seen = new Set<string>();
  const suggestions: DidYouMeanSuggestion[] = [];

  for (const cand of meaningful) {
    const rawText = cand.field === 'name' ? cand.item.company.name : cand.item.company.oldName;
    const dedupKey = normalizeText(rawText);
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const matchedLabel =
      cand.field === 'name'
        ? cand.alignment.isFuzzy
          ? 'Close spelling'
          : `${cand.alignment.matchedQueryCount} of ${cand.alignment.totalQueryCount} words matched`
        : cand.alignment.isFuzzy
          ? 'Close spelling in old name'
          : `${cand.alignment.matchedQueryCount} of ${cand.alignment.totalQueryCount} words in old name`;

    suggestions.push({
      company: cand.item.company,
      queryText: rawText,
      matchedField: cand.field,
      matchedLabel,
      matchedTokens: cand.alignment.matchedQueryCount,
      totalQueryTokens: cand.alignment.totalQueryCount,
      editDistance: cand.alignment.totalEdits,
      isFuzzy: cand.alignment.isFuzzy,
      highlights: cand.alignment.highlights,
      inActiveFilters: cand.inActiveFilters,
    });

    if (suggestions.length >= MAX_SUGGESTIONS) break;
  }

  return suggestions;
}

/**
 * Pure search function over the pre-built index.
 * No DOM or React dependencies.
 */
export function searchCompanies(index: SearchIndex, options: SearchOptions): SearchResponse {
  const rawQuery = options.query ?? '';
  const trimmedQuery = rawQuery.trim();
  const pageSize = Math.max(1, options.pageSize ?? DEFAULT_PAGE_SIZE);
  const filters: SearchFilters = options.filters ?? { states: [], statuses: [] };
  const stateFilter = new Set(filters.states.filter((s) => index.states.includes(s)));
  const statusFilter = new Set(filters.statuses.filter((st) => index.statuses.includes(st)));

  // Browse mode: empty query shows all companies with filters applied
  if (trimmedQuery === '') {
    const allMatches = index.items.map(makeBrowseMatch);
    allMatches.sort((a, b) => compareByCompanyTieBreak(a.item, b.item));

    const facets = computeFacets(allMatches, index, stateFilter, statusFilter);
    const filtered = allMatches.filter((m) => {
      if (stateFilter.size > 0 && !stateFilter.has(m.item.company.state)) return false;
      if (statusFilter.size > 0 && !statusFilter.has(m.item.company.status)) return false;
      return true;
    });

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const page = Math.min(Math.max(1, options.page ?? 1), totalPages);
    const start = (page - 1) * pageSize;

    return {
      query: rawQuery,
      normalizedQuery: '',
      isBrowseMode: true,
      isSuffixOnlyQuery: false,
      looksLikeNumber: false,
      results: filtered.slice(start, start + pageSize),
      totalCount,
      unfilteredTotalCount: allMatches.length,
      page,
      pageSize,
      totalPages,
      facets,
      suggestions: [],
    };
  }

  const queryTokens = tokenizeText(trimmedQuery);
  const queryCoreTokens = queryTokens.filter((t) => !t.isLegalSuffix).map((t) => t.canonical);
  const queryNum = normalizeCompanyNumber(trimmedQuery);
  const isSuffixOnlyQuery =
    queryTokens.length > 0 && queryCoreTokens.length === 0 && !looksLikeCompanyNumber(trimmedQuery);
  const looksLikeNumber = looksLikeCompanyNumber(trimmedQuery);
  const queryOnlyIndia =
    queryCoreTokens.length > 0 && queryCoreTokens.every((t) => t === 'india');

  const unfilteredMatches: SearchMatch[] = [];
  const partialCandidates: RawPartialCandidate[] = [];

  if (!isSuffixOnlyQuery) {
    for (const item of index.items) {
      const { match, partialCandidate } = evaluateCompany(item, queryNum, queryCoreTokens);
      if (match) {
        unfilteredMatches.push(match);
      } else if (partialCandidate) {
        const inActiveFilters =
          (stateFilter.size === 0 || stateFilter.has(item.company.state)) &&
          (statusFilter.size === 0 || statusFilter.has(item.company.status));
        partialCandidates.push({
          item,
          field: partialCandidate.field,
          alignment: partialCandidate.alignment,
          inActiveFilters,
        });
      }
    }
  }

  unfilteredMatches.sort(compareMatches);

  const facets = computeFacets(unfilteredMatches, index, stateFilter, statusFilter);
  const filteredMatches = unfilteredMatches.filter((m) => {
    if (stateFilter.size > 0 && !stateFilter.has(m.item.company.state)) return false;
    if (statusFilter.size > 0 && !statusFilter.has(m.item.company.status)) return false;
    return true;
  });

  const totalCount = filteredMatches.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const page = Math.min(Math.max(1, options.page ?? 1), totalPages);
  const start = (page - 1) * pageSize;

  const suggestions =
    partialCandidates.length > 0 ? buildSuggestions(partialCandidates, queryOnlyIndia) : [];

  return {
    query: rawQuery,
    normalizedQuery: queryCoreTokens.join(' '),
    isBrowseMode: false,
    isSuffixOnlyQuery,
    looksLikeNumber,
    results: filteredMatches.slice(start, start + pageSize),
    totalCount,
    unfilteredTotalCount: unfilteredMatches.length,
    page,
    pageSize,
    totalPages,
    facets,
    suggestions,
  };
}
