import type { SearchFilters } from './search';

export interface UrlSearchState {
  query: string;
  filters: SearchFilters;
  page: number;
}

export function readUrlState(): UrlSearchState {
  const params = new URLSearchParams(window.location.search);
  const query = params.get('q') ?? '';
  const stateParam = params.get('state');
  const statusParam = params.get('status');
  const pageRaw = Number(params.get('page') ?? '1');

  const states = stateParam
    ? stateParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const statuses = statusParam
    ? statusParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  return {
    query,
    filters: { states, statuses },
    page: Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1,
  };
}

export function writeUrlState(state: UrlSearchState, mode: 'replace' | 'push' = 'replace'): void {
  const params = new URLSearchParams();
  if (state.query.trim() !== '') {
    params.set('q', state.query);
  }
  if (state.filters.states.length > 0) {
    params.set('state', state.filters.states.join(','));
  }
  if (state.filters.statuses.length > 0) {
    params.set('status', state.filters.statuses.join(','));
  }
  if (state.page > 1) {
    params.set('page', String(state.page));
  }

  const search = params.toString();
  const nextUrl = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl === currentUrl) return;

  if (mode === 'push') {
    window.history.pushState(null, '', nextUrl);
  } else {
    window.history.replaceState(null, '', nextUrl);
  }
}
