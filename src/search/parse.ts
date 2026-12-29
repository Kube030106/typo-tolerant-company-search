import Papa from 'papaparse';
import { buildIndexedField, normalizeCompanyNumber } from './normalize';
import type { Company, IndexedCompany, ParseResult, SearchIndex, SkippedRow } from './types';

const REQUIRED_COLUMNS = [
  'company_number',
  'name',
  'old_name',
  'state',
  'incorporated',
  'status',
  'paid_up_capital_inr',
] as const;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Parse raw CSV text into validated Company records using PapaParse.
 * Malformed or duplicate-company-number rows are skipped and logged via console.warn.
 */
export function parseCompaniesCsv(
  csvText: string,
  logger: (message: string, detail?: unknown) => void = (msg, detail) => console.warn(msg, detail),
): ParseResult {
  const parsed = Papa.parse<Record<string, unknown>>(csvText, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.trim(),
  });

  const companies: Company[] = [];
  const skippedRows: SkippedRow[] = [];
  const seenNumbers = new Set<string>();

  const fields = parsed.meta.fields ?? [];
  const missingColumns = REQUIRED_COLUMNS.filter((col) => !fields.includes(col));
  if (missingColumns.length > 0) {
    throw new Error(`CSV is missing required column(s): ${missingColumns.join(', ')}`);
  }

  // Record PapaParse structural errors keyed by row index if any
  const rowErrors = new Map<number, string>();
  for (const err of parsed.errors) {
    if (typeof err.row === 'number') {
      rowErrors.set(err.row, err.message);
    }
  }

  for (let i = 0; i < parsed.data.length; i++) {
    const rowNumber = i + 2; // +1 for 1-based indexing, +1 for header row
    const raw = parsed.data[i];

    const skip = (reason: string) => {
      const entry: SkippedRow = { rowNumber, reason, raw };
      skippedRows.push(entry);
      logger(`Skipping malformed CSV row ${rowNumber}: ${reason}`, raw);
    };

    const parseErr = rowErrors.get(i);
    if (parseErr) {
      skip(`CSV parse error (${parseErr})`);
      continue;
    }

    if (raw == null || typeof raw !== 'object') {
      skip('Row is not an object');
      continue;
    }

    if (Array.isArray(raw.__parsed_extra) && raw.__parsed_extra.length > 0) {
      skip('Unexpected extra column(s)');
      continue;
    }

    const companyNumber = typeof raw.company_number === 'string' ? raw.company_number.trim() : '';
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const oldName = typeof raw.old_name === 'string' ? raw.old_name.trim() : '';
    const state = typeof raw.state === 'string' ? raw.state.trim() : '';
    const incorporated = typeof raw.incorporated === 'string' ? raw.incorporated.trim() : '';
    const status = typeof raw.status === 'string' ? raw.status.trim() : '';
    const capitalRaw =
      typeof raw.paid_up_capital_inr === 'string'
        ? raw.paid_up_capital_inr.trim()
        : String(raw.paid_up_capital_inr ?? '').trim();

    if (!companyNumber) {
      skip('Missing company_number');
      continue;
    }
    const normalizedNum = normalizeCompanyNumber(companyNumber);
    if (seenNumbers.has(normalizedNum)) {
      skip(`Duplicate company_number "${companyNumber}"`);
      continue;
    }
    if (!name) {
      skip('Missing name');
      continue;
    }
    if (!state) {
      skip('Missing state');
      continue;
    }
    if (!isValidIsoDate(incorporated)) {
      skip(`Invalid incorporated date "${incorporated}"`);
      continue;
    }
    if (!status) {
      skip('Missing status');
      continue;
    }
    if (!/^\d+$/.test(capitalRaw)) {
      skip(`Invalid paid_up_capital_inr "${capitalRaw}"`);
      continue;
    }
    const paidUpCapitalInr = Number(capitalRaw);
    if (!Number.isSafeInteger(paidUpCapitalInr) || paidUpCapitalInr < 0) {
      skip(`Out-of-range paid_up_capital_inr "${capitalRaw}"`);
      continue;
    }

    seenNumbers.add(normalizedNum);
    companies.push({
      companyNumber,
      name,
      oldName,
      state,
      incorporated,
      status,
      paidUpCapitalInr,
    });
  }

  return { companies, skippedRows };
}

/**
 * Build an in-memory search index from validated companies.
 * Filter options (states, statuses) are derived directly from the data.
 */
export function buildSearchIndex(
  companies: Company[],
  skippedRows: SkippedRow[] = [],
): SearchIndex {
  const nameCounts = new Map<string, number>();
  const nameStateCounts = new Map<string, number>();
  const stateSet = new Set<string>();
  const statusSet = new Set<string>();

  for (const company of companies) {
    const exactName = company.name.trim();
    nameCounts.set(exactName, (nameCounts.get(exactName) ?? 0) + 1);
    const nsKey = `${exactName}\0${company.state}`;
    nameStateCounts.set(nsKey, (nameStateCounts.get(nsKey) ?? 0) + 1);
    stateSet.add(company.state);
    statusSet.add(company.status);
  }

  const items: IndexedCompany[] = companies.map((company) => {
    const exactName = company.name.trim();
    const nsKey = `${exactName}\0${company.state}`;
    return {
      company,
      normalizedNumber: normalizeCompanyNumber(company.companyNumber),
      nameField: buildIndexedField(company.name),
      oldNameField: company.oldName ? buildIndexedField(company.oldName) : null,
      nameShareCount: nameCounts.get(exactName) ?? 1,
      sameStateNameShareCount: nameStateCounts.get(nsKey) ?? 1,
    };
  });

  const states = Array.from(stateSet).sort((a, b) => a.localeCompare(b));
  const statuses = Array.from(statusSet).sort((a, b) => {
    const aActive = a === 'Active' ? 0 : 1;
    const bActive = b === 'Active' ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return a.localeCompare(b);
  });

  return { items, states, statuses, skippedRows };
}
