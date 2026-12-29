import {
  formatIncorporationDate,
  formatInrCapital,
  type SearchMatch,
} from '../search';
import { HighlightedText } from './HighlightedText';

interface ResultCardProps {
  match: SearchMatch;
  isBrowseMode: boolean;
}

function getStatusClass(status: string): string {
  switch (status) {
    case 'Active':
      return 'status-badge--active';
    case 'Amalgamated':
      return 'status-badge--amalgamated';
    case 'Strike Off':
      return 'status-badge--strike-off';
    case 'Under Liquidation':
      return 'status-badge--liquidation';
    default:
      return 'status-badge--default';
  }
}

function getReasonClass(match: SearchMatch): string {
  if (match.isFuzzy) return 'reason-badge--fuzzy';
  if (match.field === 'old_name') return 'reason-badge--old-name';
  if (match.field === 'number') return 'reason-badge--number';
  return 'reason-badge--name';
}

export function ResultCard({ match, isBrowseMode }: ResultCardProps) {
  const { item } = match;
  const { company, nameShareCount, sameStateNameShareCount } = item;
  const isSharedName = nameShareCount > 1;
  const isSameStateDuplicate = sameStateNameShareCount > 1;

  return (
    <article className={`result-card ${isSharedName ? 'result-card--shared' : ''}`}>
      <div className="result-top">
        <div className="result-title-group">
          <h3 className="result-name">
            <HighlightedText text={company.name} spans={match.nameHighlights} />
          </h3>
          {company.oldName && (
            <p className="result-old-name">
              <span className="old-name-label">Formerly:</span>{' '}
              <HighlightedText text={company.oldName} spans={match.oldNameHighlights} />
            </p>
          )}
        </div>
        <span className={`status-badge ${getStatusClass(company.status)}`}>
          <span className="status-badge-dot" aria-hidden="true" />
          {company.status}
        </span>
      </div>

      <div className="result-badges">
        {!isBrowseMode && (
          <span className={`reason-badge ${getReasonClass(match)}`}>{match.reasonLabel}</span>
        )}
        {isSharedName && (
          <span className="shared-badge">
            {nameShareCount} companies share this name
            {isSameStateDuplicate ? ` (${sameStateNameShareCount} in ${company.state})` : ''}
          </span>
        )}
      </div>

      <dl className={`result-meta ${isSharedName ? 'result-meta--prominent' : ''}`}>
        <div className="meta-item meta-item--number">
          <dt>Company number</dt>
          <dd className="mono">
            <HighlightedText text={company.companyNumber} spans={match.numberHighlights} />
          </dd>
        </div>
        <div className="meta-item meta-item--state">
          <dt>State</dt>
          <dd>{company.state}</dd>
        </div>
        <div className="meta-item meta-item--date">
          <dt>Incorporated</dt>
          <dd>{formatIncorporationDate(company.incorporated)}</dd>
        </div>
        <div className="meta-item meta-item--capital">
          <dt>Paid-up capital</dt>
          <dd>{formatInrCapital(company.paidUpCapitalInr)}</dd>
        </div>
      </dl>
    </article>
  );
}
