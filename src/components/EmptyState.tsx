import type { DidYouMeanSuggestion, SearchFilters, SearchResponse } from '../search';
import { HighlightedText } from './HighlightedText';

interface EmptyStateProps {
  response: SearchResponse;
  filters: SearchFilters;
  onRemoveFilters: () => void;
  onSelectSuggestion: (suggestion: DidYouMeanSuggestion) => void;
}

export function EmptyState({
  response,
  filters,
  onRemoveFilters,
  onSelectSuggestion,
}: EmptyStateProps) {
  const activeFilterParts: string[] = [];
  if (filters.states.length > 0) {
    activeFilterParts.push(`State: ${filters.states.join(', ')}`);
  }
  if (filters.statuses.length > 0) {
    activeFilterParts.push(`Status: ${filters.statuses.join(', ')}`);
  }
  const hasFilters = activeFilterParts.length > 0;
  const hiddenByFilters = hasFilters && response.unfilteredTotalCount > 0;
  const hasSuggestions = response.suggestions.length > 0;
  const showNumberHelp = response.looksLikeNumber && !hiddenByFilters;
  const showGenericFallback =
    !hiddenByFilters && !hasSuggestions && !showNumberHelp && !response.isSuffixOnlyQuery;

  return (
    <section className="empty-state" aria-label="No matching results">
      <div className="empty-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.75">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
          <path d="M8.5 11h5" strokeLinecap="round" />
        </svg>
      </div>

      <h2 className="empty-title">
        {response.isBrowseMode
          ? 'No companies match the selected filters'
          : `No companies matched "${response.query.trim()}"`}
      </h2>

      {hasFilters && (
        <p className="empty-context">
          Active filters: <strong>{activeFilterParts.join(' · ')}</strong>
        </p>
      )}

      {hiddenByFilters && (
        <div className="empty-action-box empty-action-box--filters">
          <p>
            <strong>
              {response.unfilteredTotalCount}{' '}
              {response.unfilteredTotalCount === 1 ? 'match exists' : 'matches exist'}
            </strong>{' '}
            for {response.isBrowseMode ? 'the registry' : `"${response.query.trim()}"`}, but your
            active filters hide {response.unfilteredTotalCount === 1 ? 'it' : 'them'}.
          </p>
          <button type="button" className="btn-primary" onClick={onRemoveFilters}>
            Remove filters
          </button>
        </div>
      )}

      {response.isSuffixOnlyQuery && (
        <div className="empty-action-box">
          <p>
            Legal suffixes such as <strong>Pvt</strong>, <strong>Private</strong>,{' '}
            <strong>Ltd</strong>, and <strong>Limited</strong> are ignored when scoring matches.
            Add part of the company name or its company number to search.
          </p>
        </div>
      )}

      {hasSuggestions && (
        <div className="empty-action-box">
          <p className="suggestions-heading">Did you mean:</p>
          <ul className="suggestions-list">
            {response.suggestions.map((sug) => (
              <li key={`${sug.company.companyNumber}-${sug.matchedField}`}>
                <button
                  type="button"
                  className="suggestion-btn"
                  onClick={() => onSelectSuggestion(sug)}
                >
                  <span className="suggestion-text">
                    <HighlightedText text={sug.queryText} spans={sug.highlights} />
                  </span>
                  <span className="suggestion-meta">
                    {sug.matchedLabel}
                    {!sug.inActiveFilters && hasFilters ? ' · outside active filters' : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {showNumberHelp && (
        <div className="empty-action-box">
          <p>
            That looks like a company number. Registered numbers are 21 characters in this format:
          </p>
          <p className="cin-format mono">
            U + 5 digits + 2-letter state + 4-digit year + PTC/PLC + 6 digits
          </p>
          <p className="empty-hint">
            Example: <code className="mono">U91543WB1991PTC100411</code>. Try checking for missing
            characters, or search by the company name instead.
          </p>
        </div>
      )}

      {showGenericFallback && (
        <div className="empty-action-box">
          <p className="suggestions-heading">Try one of these next steps:</p>
          <ul className="fallback-list">
            <li>Use fewer words or a shorter part of the name.</li>
            <li>Search by a company’s former (old) name if it was renamed.</li>
            <li>Search by the 21-character company number (or at least 4 characters of it).</li>
          </ul>
        </div>
      )}
    </section>
  );
}
