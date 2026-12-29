import type { FacetCounts, SearchFilters } from '../search';

interface FilterSidebarProps {
  facets: FacetCounts;
  filters: SearchFilters;
  onToggleState: (state: string) => void;
  onToggleStatus: (status: string) => void;
  onClearAll: () => void;
}

function getStatusDotClass(status: string): string {
  switch (status) {
    case 'Active':
      return 'status-dot--active';
    case 'Amalgamated':
      return 'status-dot--amalgamated';
    case 'Strike Off':
      return 'status-dot--strike-off';
    case 'Under Liquidation':
      return 'status-dot--liquidation';
    default:
      return 'status-dot--default';
  }
}

export function FilterSidebar({
  facets,
  filters,
  onToggleState,
  onToggleStatus,
  onClearAll,
}: FilterSidebarProps) {
  const hasFilters = filters.states.length > 0 || filters.statuses.length > 0;

  return (
    <aside className="filters-panel" aria-label="Filter companies">
      <div className="filters-header">
        <h2 className="filters-title">Filters</h2>
        {hasFilters && (
          <button type="button" className="btn-link" onClick={onClearAll}>
            Clear all
          </button>
        )}
      </div>

      <fieldset className="filter-group">
        <legend className="filter-legend">Status</legend>
        <ul className="filter-list">
          {facets.statuses.map((opt) => {
            const checked = filters.statuses.includes(opt.value);
            const id = `filter-status-${opt.value.toLowerCase().replace(/\s+/g, '-')}`;
            return (
              <li key={opt.value}>
                <label className={`filter-option ${checked ? 'is-checked' : ''}`} htmlFor={id}>
                  <input
                    id={id}
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleStatus(opt.value)}
                  />
                  <span className={`status-dot ${getStatusDotClass(opt.value)}`} aria-hidden="true" />
                  <span className="filter-option-label">{opt.value}</span>
                  <span className={`filter-count ${opt.count === 0 ? 'is-zero' : ''}`}>
                    {opt.count}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>

      <fieldset className="filter-group">
        <legend className="filter-legend">State</legend>
        <ul className="filter-list">
          {facets.states.map((opt) => {
            const checked = filters.states.includes(opt.value);
            const id = `filter-state-${opt.value.toLowerCase().replace(/\s+/g, '-')}`;
            return (
              <li key={opt.value}>
                <label className={`filter-option ${checked ? 'is-checked' : ''}`} htmlFor={id}>
                  <input
                    id={id}
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleState(opt.value)}
                  />
                  <span className="filter-option-label">{opt.value}</span>
                  <span className={`filter-count ${opt.count === 0 ? 'is-zero' : ''}`}>
                    {opt.count}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
    </aside>
  );
}
