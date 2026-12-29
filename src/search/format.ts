const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

/**
 * Format an ISO YYYY-MM-DD date as e.g. "12 Mar 1998" without timezone shifts.
 */
export function formatIncorporationDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = MONTHS[monthIdx];
  if (!monthName) return isoDate;
  return `${day} ${monthName} ${year}`;
}

/**
 * Format paid-up capital in Indian numbering format, e.g. "₹1,42,00,000".
 */
export function formatInrCapital(amount: number): string {
  if (!Number.isFinite(amount)) return '—';
  return INR_FORMATTER.format(amount);
}
