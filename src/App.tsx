import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState } from './components/EmptyState';
import { FilterSidebar } from './components/FilterSidebar';
import { HighlightedText } from './components/HighlightedText';
import { Pagination } from './components/Pagination';
import { ResultCard } from './components/ResultCard';
import {
  buildSearchIndex,
  DEFAULT_PAGE_SIZE,
  parseCompaniesCsv,
  searchCompanies,
  type DidYouMeanSuggestion,
  type SearchFilters,
  type SearchIndex,
} from './search';
import { readUrlState, writeUrlState } from './urlState';

const DEBOUNCE_MS = 150;

export default function App() {
  const initialUrl = useMemo(() => readUrlState(), []);

  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  const [inputValue, setInputValue] = useState(initialUrl.query);
  const [debouncedQuery, setDebouncedQuery] = useState(initialUrl.query);
  const [filters, setFilters] = useState<SearchFilters>(initialUrl.filters);
  const [page, setPage] = useState(initialUrl.page);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const resultsTopRef = useRef<HTMLDivElement>(null);

  // Load and index companies.csv in the browser
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadCsv() {
      setIsLoading(true);
      setLoadError(null);
      try {
        const csvUrl = `${import.meta.env.BASE_URL}companies.csv`;
        const response = await fetch(csvUrl, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`Failed to fetch companies.csv (HTTP ${response.status})`);
        }
        const text = await response.text();
        const { companies, skippedRows } = parseCompaniesCsv(text);
        if (companies.length === 0) {
          throw new Error('CSV loaded, but contained no valid company records.');
        }
        const built = buildSearchIndex(companies, skippedRows);
        if (!cancelled) {
          setIndex(built);
          setIsLoading(false);
        }
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        const message = err instanceof Error ? err.message : 'Unable to load company data.';
        setLoadError(message);
        setIsLoading(false);
      }
    }

    loadCsv();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [reloadKey]);

  // Debounce search input (~150ms) and reset page to 1 when query changes
  useEffect(() => {
    if (inputValue === debouncedQuery) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(inputValue);
      setPage(1);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [inputValue, debouncedQuery]);

  // Keep query, filters, and page in URL
  useEffect(() => {
    writeUrlState({ query: debouncedQuery, filters, page }, 'replace');
  }, [debouncedQuery, filters, page]);

  // Restore state on browser back/forward
  useEffect(() => {
    const onPopState = () => {
      const next = readUrlState();
      setInputValue(next.query);
      setDebouncedQuery(next.query);
      setFilters(next.filters);
      setPage(next.page);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Keyboard shortcut: "/" focuses the search box
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const searchResponse = useMemo(() => {
    if (!index) return null;
    return searchCompanies(index, {
      query: debouncedQuery,
      filters,
      page,
      pageSize: DEFAULT_PAGE_SIZE,
    });
  }, [index, debouncedQuery, filters, page]);

  // Ensure URL page stays clamped to valid range
  useEffect(() => {
    if (searchResponse && page !== searchResponse.page) {
      setPage(searchResponse.page);
    }
  }, [searchResponse, page]);

  const toggleState = useCallback((stateName: string) => {
    setFilters((prev) => {
      const exists = prev.states.includes(stateName);
      return {
        ...prev,
        states: exists ? prev.states.filter((s) => s !== stateName) : [...prev.states, stateName],
      };
    });
    setPage(1);
  }, []);

  const toggleStatus = useCallback((statusName: string) => {
    setFilters((prev) => {
      const exists = prev.statuses.includes(statusName);
      return {
        ...prev,
        statuses: exists
          ? prev.statuses.filter((s) => s !== statusName)
          : [...prev.statuses, statusName],
      };
    });
    setPage(1);
  }, []);

  const clearFilters = useCallback(() => {
    setFilters({ states: [], statuses: [] });
    setPage(1);
  }, []);

  const clearQuery = useCallback(() => {
    setInputValue('');
    setDebouncedQuery('');
    setPage(1);
    searchInputRef.current?.focus();
  }, []);

  const handleSelectSuggestion = useCallback((suggestion: DidYouMeanSuggestion) => {
    setInputValue(suggestion.queryText);
    setDebouncedQuery(suggestion.queryText);
    setPage(1);
    if (!suggestion.inActiveFilters) {
      setFilters({ states: [], statuses: [] });
    }
    searchInputRef.current?.focus();
  }, []);

  const handlePageChange = useCallback((nextPage: number) => {
    setPage(nextPage);
    resultsTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const activeFilterCount = filters.states.length + filters.statuses.length;
  const startItem =
    searchResponse && searchResponse.totalCount > 0
      ? (searchResponse.page - 1) * searchResponse.pageSize + 1
      : 0;
  const endItem =
    searchResponse && searchResponse.totalCount > 0
      ? Math.min(searchResponse.page * searchResponse.pageSize, searchResponse.totalCount)
      : 0;

  const liveAnnouncement = (() => {
    if (isLoading) return 'Loading company registry.';
    if (loadError) return `Error loading company data: ${loadError}`;
    if (!searchResponse) return '';
    if (searchResponse.totalCount === 0) {
      return searchResponse.isBrowseMode
        ? 'No companies match the selected filters.'
        : `No companies matched ${searchResponse.query.trim()}.`;
    }
    const label = searchResponse.totalCount === 1 ? 'company' : 'companies';
    return `Showing ${startItem} to ${endItem} of ${searchResponse.totalCount} ${label}.`;
  })();

  const showDidYouMeanBelowResults =
    searchResponse !== null &&
    searchResponse.totalCount > 0 &&
    searchResponse.suggestions.length > 0;

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="container header-inner">
          <div>
            <h1 className="site-title">Company Registry Search</h1>
            <p className="site-subtitle">
              Search by registered name, former name, or company number — handles typos, word order,
              punctuation, and joined words.
            </p>
          </div>
          {index && (
            <div className="header-stat" aria-label="Indexed company count">
              <span className="header-stat-value">{index.items.length.toLocaleString('en-IN')}</span>
              <span className="header-stat-label">companies indexed</span>
            </div>
          )}
        </div>
      </header>

      <main className="container main-content">
        <section className="search-section" aria-label="Search controls">
          <form
            className="search-form"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              setDebouncedQuery(inputValue);
              setPage(1);
            }}
          >
            <label htmlFor="company-search-input" className="visually-hidden">
              Search companies by name, old name, or company number
            </label>
            <div className="search-input-wrap">
              <svg
                className="search-icon"
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
              </svg>
              <input
                ref={searchInputRef}
                id="company-search-input"
                type="search"
                className="search-input"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && inputValue) {
                    e.preventDefault();
                    clearQuery();
                  }
                }}
                placeholder="Search by name, old name, or company number (e.g. U91543WB1991PTC100411)"
                autoComplete="off"
                spellCheck={false}
              />
              {inputValue && (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={clearQuery}
                  aria-label="Clear search query"
                >
                  ×
                </button>
              )}
              {!inputValue && (
                <kbd className="search-kbd" aria-hidden="true">
                  /
                </kbd>
              )}
            </div>
          </form>

          {activeFilterCount > 0 && (
            <div className="chips-bar" aria-label="Active filters">
              {filters.statuses.map((st) => (
                <button
                  key={`chip-status-${st}`}
                  type="button"
                  className="filter-chip"
                  onClick={() => toggleStatus(st)}
                  aria-label={`Remove status filter ${st}`}
                >
                  <span className="chip-prefix">Status:</span> {st}
                  <span className="chip-x" aria-hidden="true">
                    ×
                  </span>
                </button>
              ))}
              {filters.states.map((s) => (
                <button
                  key={`chip-state-${s}`}
                  type="button"
                  className="filter-chip"
                  onClick={() => toggleState(s)}
                  aria-label={`Remove state filter ${s}`}
                >
                  <span className="chip-prefix">State:</span> {s}
                  <span className="chip-x" aria-hidden="true">
                    ×
                  </span>
                </button>
              ))}
              <button type="button" className="btn-link clear-all-chip" onClick={clearFilters}>
                Clear all
              </button>
            </div>
          )}

          {index && index.skippedRows.length > 0 && (
            <p className="data-warning" role="status">
              Note: {index.skippedRows.length} malformed CSV{' '}
              {index.skippedRows.length === 1 ? 'row was' : 'rows were'} skipped during import. See
              browser console for details.
            </p>
          )}
        </section>

        {/* Screen-reader announcement region */}
        <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
          {liveAnnouncement}
        </div>

        {loadError && (
          <section className="error-panel" role="alert">
            <h2>Unable to load company data</h2>
            <p>{loadError}</p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              Retry
            </button>
          </section>
        )}

        {isLoading && !loadError && (
          <section className="loading-panel" aria-busy="true" aria-label="Loading companies">
            <div className="skeleton-card" />
            <div className="skeleton-card" />
            <div className="skeleton-card" />
            <div className="skeleton-card" />
          </section>
        )}

        {!isLoading && !loadError && index && searchResponse && (
          <div className="workspace-grid">
            <div className="mobile-filter-toggle-wrap">
              <button
                type="button"
                className="mobile-filter-toggle"
                aria-expanded={mobileFiltersOpen}
                aria-controls="sidebar-filters"
                onClick={() => setMobileFiltersOpen((open) => !open)}
              >
                Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                <span aria-hidden="true">{mobileFiltersOpen ? ' ▲' : ' ▼'}</span>
              </button>
            </div>

            <div
              id="sidebar-filters"
              className={`sidebar-wrap ${mobileFiltersOpen ? 'is-open' : ''}`}
            >
              <FilterSidebar
                facets={searchResponse.facets}
                filters={filters}
                onToggleState={toggleState}
                onToggleStatus={toggleStatus}
                onClearAll={clearFilters}
              />
            </div>

            <div className="results-column" ref={resultsTopRef}>
              <div className="results-summary">
                <p className="results-count">
                  {searchResponse.totalCount === 0 ? (
                    '0 results'
                  ) : (
                    <>
                      Showing{' '}
                      <strong>
                        {startItem}–{endItem}
                      </strong>{' '}
                      of <strong>{searchResponse.totalCount.toLocaleString('en-IN')}</strong>{' '}
                      {searchResponse.totalCount === 1 ? 'company' : 'companies'}
                    </>
                  )}
                  {!searchResponse.isBrowseMode && (
                    <span className="results-query-note">
                      {' '}
                      for “{searchResponse.query.trim()}”
                    </span>
                  )}
                </p>
                {searchResponse.totalPages > 1 && (
                  <p className="results-page-note">
                    Page {searchResponse.page} of {searchResponse.totalPages}
                  </p>
                )}
              </div>

              {searchResponse.totalCount === 0 ? (
                <EmptyState
                  response={searchResponse}
                  filters={filters}
                  onRemoveFilters={clearFilters}
                  onSelectSuggestion={handleSelectSuggestion}
                />
              ) : (
                <>
                  <ul className="results-list" aria-label="Search results">
                    {searchResponse.results.map((match) => (
                      <li key={match.item.company.companyNumber}>
                        <ResultCard match={match} isBrowseMode={searchResponse.isBrowseMode} />
                      </li>
                    ))}
                  </ul>

                  <Pagination
                    page={searchResponse.page}
                    totalPages={searchResponse.totalPages}
                    onPageChange={handlePageChange}
                  />

                  {showDidYouMeanBelowResults && (
                    <section className="partial-suggestions" aria-label="Did you mean">
                      <h2 className="partial-suggestions-title">Did you mean</h2>
                      <p className="partial-suggestions-subtitle">
                        These companies matched some (not all) of your search words:
                      </p>
                      <ul className="suggestions-list">
                        {searchResponse.suggestions.map((sug) => (
                          <li key={`${sug.company.companyNumber}-${sug.matchedField}`}>
                            <button
                              type="button"
                              className="suggestion-btn"
                              onClick={() => handleSelectSuggestion(sug)}
                            >
                              <span className="suggestion-text">
                                <HighlightedText text={sug.queryText} spans={sug.highlights} />
                              </span>
                              <span className="suggestion-meta">
                                {sug.matchedLabel}
                                {!sug.inActiveFilters && activeFilterCount > 0
                                  ? ' · outside active filters'
                                  : ''}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
