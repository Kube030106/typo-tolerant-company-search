import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildSearchIndex,
  editDistance,
  formatIncorporationDate,
  formatInrCapital,
  getMaxTypos,
  looksLikeCompanyNumber,
  normalizeCompanyNumber,
  normalizeCoreText,
  normalizeText,
  parseCompaniesCsv,
  searchCompanies,
  type Company,
  type SearchIndex,
} from './index';

let realIndex: SearchIndex;

beforeAll(() => {
  const csvPath = resolve(process.cwd(), 'companies.csv');
  const csvText = readFileSync(csvPath, 'utf-8');
  const { companies, skippedRows } = parseCompaniesCsv(csvText);
  expect(skippedRows).toHaveLength(0);
  expect(companies).toHaveLength(600);
  realIndex = buildSearchIndex(companies, skippedRows);
});

describe('distance helpers', () => {
  it('scales typo tolerance by word length', () => {
    expect(getMaxTypos(1)).toBe(0);
    expect(getMaxTypos(3)).toBe(0);
    expect(getMaxTypos(4)).toBe(1);
    expect(getMaxTypos(7)).toBe(1);
    expect(getMaxTypos(8)).toBe(2);
    expect(getMaxTypos(15)).toBe(2);
  });

  it('computes OSA edit distance including transpositions', () => {
    expect(editDistance('textils', 'textiles')).toBe(1); // missing letter
    expect(editDistance('textiless', 'textiles')).toBe(1); // extra letter
    expect(editDistance('textales', 'textiles')).toBe(1); // wrong letter
    expect(editDistance('txetiles', 'textiles')).toBe(1); // swapped adjacent letters
    expect(editDistance('U91543WB1991PTC100471', 'U91543WB1991PTC100411', 2)).toBe(1);
    expect(editDistance('abc', 'xyz', 1)).toBeGreaterThan(1);
  });
});

describe('normalization', () => {
  it('lowercases, trims, collapses spaces, drops punctuation/brackets, maps & to and', () => {
    expect(normalizeText('  Girnar   Infra (India) Limited! ')).toBe('girnar infra india limited');
    expect(normalizeText('Smith & Jones [Pvt.] Ltd.')).toBe('smith and jones private limited');
  });

  it('strips legal suffixes for core matching while keeping India', () => {
    expect(normalizeCoreText('Everline Foods Pvt Ltd')).toBe('everline foods');
    expect(normalizeCoreText('Everline Foods Private Limited')).toBe('everline foods');
    expect(normalizeCoreText('Girnar Infra (India) Limited')).toBe('girnar infra india');
  });

  it('normalizes company numbers ignoring case and spaces', () => {
    expect(normalizeCompanyNumber(' u91543 wb 1991 ptc 100411 ')).toBe('U91543WB1991PTC100411');
  });

  it('detects company-number-like inputs', () => {
    expect(looksLikeCompanyNumber('U91543WB1991PTC100411')).toBe(true);
    expect(looksLikeCompanyNumber('U99999XX2020PTC999999')).toBe(true);
    expect(looksLikeCompanyNumber('U91543')).toBe(true);
    expect(looksLikeCompanyNumber('100411')).toBe(true);
    expect(looksLikeCompanyNumber('everline foods')).toBe(false);
    expect(looksLikeCompanyNumber('xqzvwk')).toBe(false);
  });
});

describe('formatters', () => {
  it('formats incorporation dates as DD Mon YYYY without timezone drift', () => {
    expect(formatIncorporationDate('1998-03-12')).toBe('12 Mar 1998');
    expect(formatIncorporationDate('2000-01-01')).toBe('1 Jan 2000');
    expect(formatIncorporationDate('2023-12-31')).toBe('31 Dec 2023');
  });

  it('formats paid-up capital in Indian numbering format', () => {
    expect(formatInrCapital(14200000)).toBe('₹1,42,00,000');
    expect(formatInrCapital(600000)).toBe('₹6,00,000');
    expect(formatInrCapital(200000)).toBe('₹2,00,000');
  });
});

describe('CSV parsing validation', () => {
  it('skips and logs malformed and duplicate rows', () => {
    const logs: string[] = [];
    const csv = [
      'company_number,name,old_name,state,incorporated,status,paid_up_capital_inr',
      'U91543WB1991PTC100411,Valid Co Private Limited,,West Bengal,1991-10-04,Active,500000',
      'U91543WB1991PTC100411,Duplicate Co Private Limited,,West Bengal,1991-10-04,Active,500000',
      ',Missing Number Co,,Delhi,2020-01-01,Active,100000',
      'U11111DL2020PTC111111,Bad Date Co,,Delhi,2020-02-30,Active,100000',
      'U22222DL2020PTC222222,Bad Capital Co,,Delhi,2020-01-15,Active,notanumber',
      'U33333DL2020PTC333333,Extra Col Co,,Delhi,2020-01-15,Active,100000,extra',
    ].join('\n');

    const result = parseCompaniesCsv(csv, (msg) => logs.push(msg));
    expect(result.companies).toHaveLength(1);
    expect(result.companies[0].name).toBe('Valid Co Private Limited');
    expect(result.skippedRows).toHaveLength(5);
    expect(logs).toHaveLength(5);
  });
});

describe('acceptance tests against real companies.csv', () => {
  it('U91543WB1991PTC100411 -> Quillon Agro India is first', () => {
    const res = searchCompanies(realIndex, { query: 'U91543WB1991PTC100411' });
    expect(res.totalCount).toBeGreaterThanOrEqual(1);
    expect(res.results[0].item.company.companyNumber).toBe('U91543WB1991PTC100411');
    expect(res.results[0].item.company.name).toContain('Quillon Agro India');
    expect(res.results[0].tier).toBe('exact_number');
    expect(res.results[0].isFuzzy).toBe(false);
  });

  it('u91543wb1991ptc100471 -> Quillon Agro India appears as a close number match', () => {
    const res = searchCompanies(realIndex, { query: 'u91543wb1991ptc100471' });
    expect(res.totalCount).toBeGreaterThanOrEqual(1);
    const match = res.results.find(
      (r) => r.item.company.companyNumber === 'U91543WB1991PTC100411',
    );
    expect(match).toBeDefined();
    expect(match!.tier).toBe('fuzzy_number');
    expect(match!.isFuzzy).toBe(true);
    expect(match!.editDistance).toBe(1);
    expect(match!.reasonLabel.toLowerCase()).toContain('close');
    expect(match!.reasonLabel.toLowerCase()).not.toContain('exact');
    expect(match!.numberHighlights.some((s) => s.variant === 'diff')).toBe(true);
  });

  it('chandika textils -> Chandika Textiles companies appear', () => {
    const res = searchCompanies(realIndex, { query: 'chandika textils' });
    expect(res.totalCount).toBeGreaterThanOrEqual(5);
    expect(res.results.every((r) => r.isFuzzy)).toBe(true);
    expect(res.results.every((r) => r.item.company.name.includes('Chandika Textiles'))).toBe(true);
    // Exact core-name matches (without extra India) rank before Chandika Textiles India
    expect(res.results[0].item.company.name).toBe('Chandika Textiles Private Limited');
    expect(res.results[0].item.company.status).toBe('Active');
  });

  it('Everline Foods -> includes Quillon Agro India (...100411) labelled as old-name match', () => {
    const res = searchCompanies(realIndex, { query: 'Everline Foods' });
    const match = res.results.find((r) =>
      r.item.company.companyNumber.endsWith('100411'),
    );
    expect(match).toBeDefined();
    expect(match!.item.company.name).toContain('Quillon Agro India');
    expect(match!.field).toBe('old_name');
    expect(match!.tier).toBe('exact_old_name');
    expect(match!.reasonLabel.toLowerCase()).toContain('old-name');
  });

  it('harbourly electricals -> includes Manthan Logistics (...100685) via old name', () => {
    const res = searchCompanies(realIndex, { query: 'harbourly electricals' });
    const match = res.results.find((r) =>
      r.item.company.companyNumber.endsWith('100685'),
    );
    expect(match).toBeDefined();
    expect(match!.item.company.name).toContain('Manthan Logistics');
    expect(match!.field).toBe('old_name');
    expect(match!.tier).toBe('exact_old_name');
    // Current exact name matches should rank before old-name match
    const firstExactNameIdx = res.results.findIndex((r) => r.tier === 'exact_name');
    const manthanIdx = res.results.indexOf(match!);
    expect(firstExactNameIdx).toBeGreaterThanOrEqual(0);
    expect(firstExactNameIdx).toBeLessThan(manthanIdx);
  });

  it('bluepeak trading + West Bengal -> same-named companies listed separately and distinguishable', () => {
    const res = searchCompanies(realIndex, {
      query: 'bluepeak trading',
      filters: { states: ['West Bengal'], statuses: [] },
    });
    expect(res.totalCount).toBe(2);
    expect(res.unfilteredTotalCount).toBe(3);
    const numbers = res.results.map((r) => r.item.company.companyNumber);
    expect(new Set(numbers).size).toBe(2);
    for (const r of res.results) {
      expect(r.item.company.state).toBe('West Bengal');
      expect(r.item.nameShareCount).toBeGreaterThan(1);
      expect(r.item.sameStateNameShareCount).toBeGreaterThan(1);
    }
    // Disjunctive facets: Kerala still shows 1 even though West Bengal is selected
    const keralaFacet = res.facets.states.find((f) => f.value === 'Kerala');
    expect(keralaFacet?.count).toBe(1);
    const wbFacet = res.facets.states.find((f) => f.value === 'West Bengal');
    expect(wbFacet?.count).toBe(2);
  });

  it('xqzvwk -> no-match state with next steps and no false suggestions', () => {
    const res = searchCompanies(realIndex, { query: 'xqzvwk' });
    expect(res.totalCount).toBe(0);
    expect(res.unfilteredTotalCount).toBe(0);
    expect(res.suggestions).toHaveLength(0);
    expect(res.looksLikeNumber).toBe(false);
  });
});

describe('matching, ranking, and filtering rules', () => {
  const sampleCompanies: Company[] = [
    {
      companyNumber: 'U11111MH2020PTC000001',
      name: 'Alpha & Beta Private Limited',
      oldName: 'Gamma Delta Pvt Ltd',
      state: 'Maharashtra',
      incorporated: '2020-01-01',
      status: 'Active',
      paidUpCapitalInr: 1000000,
    },
    {
      companyNumber: 'U22222DL2019PTC000002',
      name: 'Alpha and Beta India Limited',
      oldName: '',
      state: 'Delhi',
      incorporated: '2019-06-15',
      status: 'Active',
      paidUpCapitalInr: 2000000,
    },
    {
      companyNumber: 'U33333KA2018PTC000003',
      name: 'Blue Peak Trading Private Limited',
      oldName: 'Bluepeak Old Pvt Ltd',
      state: 'Karnataka',
      incorporated: '2018-04-10',
      status: 'Strike Off',
      paidUpCapitalInr: 3000000,
    },
    {
      companyNumber: 'U44444WB2021PTC000004',
      name: 'Bluepeak Trading Private Limited',
      oldName: '',
      state: 'West Bengal',
      incorporated: '2021-08-20',
      status: 'Active',
      paidUpCapitalInr: 4000000,
    },
    {
      companyNumber: 'U55555TN2022PTC000005',
      name: 'Alpha Gamma Zeta Private Limited',
      oldName: '',
      state: 'Tamil Nadu',
      incorporated: '2022-03-03',
      status: 'Active',
      paidUpCapitalInr: 500000,
    },
  ];
  const sampleIndex = buildSearchIndex(sampleCompanies);

  it('treats & as and and ignores legal suffixes for scoring', () => {
    const r1 = searchCompanies(sampleIndex, { query: 'alpha and beta' });
    const r2 = searchCompanies(sampleIndex, { query: 'alpha & beta pvt ltd' });
    const r3 = searchCompanies(sampleIndex, { query: 'alpha beta private limited' });

    // Alpha & Beta Private Limited should rank first (exact) before Alpha and Beta India Limited
    expect(r1.results[0].item.company.companyNumber).toBe('U11111MH2020PTC000001');
    expect(r1.results[0].tier).toBe('exact_name');
    expect(r2.results[0].item.company.companyNumber).toBe('U11111MH2020PTC000001');
    expect(r2.results[0].subScore).toBe(r1.results[0].subScore);
    expect(r1.results[1].item.company.companyNumber).toBe('U22222DL2019PTC000002');
    // Without "and", Alpha and Beta still matches via all-words? No, "and" is not in query, so both match!
    expect(r3.results.map((r) => r.item.company.companyNumber)).toContain('U11111MH2020PTC000001');
  });

  it('matches joined and split words in both directions', () => {
    const splitQuery = searchCompanies(sampleIndex, { query: 'blue peak trading' });
    expect(splitQuery.results.map((r) => r.item.company.companyNumber)).toEqual(
      expect.arrayContaining(['U33333KA2018PTC000003', 'U44444WB2021PTC000004']),
    );
    expect(splitQuery.results[0].item.company.companyNumber).toBe('U33333KA2018PTC000003');

    const joinedQuery = searchCompanies(sampleIndex, { query: 'bluepeak trading' });
    expect(joinedQuery.results.map((r) => r.item.company.companyNumber)).toEqual(
      expect.arrayContaining(['U33333KA2018PTC000003', 'U44444WB2021PTC000004']),
    );
    expect(joinedQuery.results[0].item.company.companyNumber).toBe('U44444WB2021PTC000004');
  });

  it('matches words in any order and partial last word', () => {
    const reordered = searchCompanies(sampleIndex, { query: 'trading bluepeak' });
    expect(reordered.totalCount).toBe(2);

    const partialLast = searchCompanies(sampleIndex, { query: 'bluepeak tra' });
    expect(partialLast.totalCount).toBe(2);
    expect(partialLast.results[0].isFuzzy).toBe(false);
  });

  it('does not allow typos on 1-3 character words', () => {
    // "alx" (len 3) should NOT fuzzy-match "alpha" or "and"
    const shortRes = searchCompanies(sampleIndex, { query: 'alx' });
    expect(shortRes.totalCount).toBe(0);
  });

  it('puts partial-word matches under Did you mean rather than primary results', () => {
    const res = searchCompanies(sampleIndex, { query: 'bluepeak nonexistent' });
    expect(res.totalCount).toBe(0);
    expect(res.suggestions.length).toBeGreaterThan(0);
    expect(res.suggestions.length).toBeLessThanOrEqual(5);
    expect(res.suggestions[0].company.name.toLowerCase()).toContain('blue');
  });

  it('supports company number prefix and partial matches (>= 4 chars)', () => {
    expect(searchCompanies(sampleIndex, { query: 'U111' }).totalCount).toBe(1);
    expect(searchCompanies(sampleIndex, { query: 'U11' }).totalCount).toBe(0);
    expect(searchCompanies(sampleIndex, { query: '000004' }).results[0].item.company.companyNumber).toBe(
      'U44444WB2021PTC000004',
    );
  });

  it('supports browse mode with empty query and OR/AND multi-select filters', () => {
    const browse = searchCompanies(sampleIndex, { query: '' });
    expect(browse.isBrowseMode).toBe(true);
    expect(browse.totalCount).toBe(5);
    // Active comes before Strike Off
    expect(browse.results[browse.results.length - 1].item.company.status).toBe('Strike Off');

    const filtered = searchCompanies(sampleIndex, {
      query: '',
      filters: { states: ['Karnataka', 'West Bengal'], statuses: ['Active'] },
    });
    expect(filtered.totalCount).toBe(1);
    expect(filtered.results[0].item.company.state).toBe('West Bengal');
    // Status facet reflects state filter (Karnataka=Strike Off, West Bengal=Active)
    expect(filtered.facets.statuses.find((s) => s.value === 'Strike Off')?.count).toBe(1);
    expect(filtered.facets.statuses.find((s) => s.value === 'Active')?.count).toBe(1);
  });
});

describe('pagination and URL-safe facets on real CSV', () => {
  it('paginates at 20 per page and derives 10 states and 4 statuses from data', () => {
    expect(realIndex.states).toHaveLength(10);
    expect(realIndex.statuses).toHaveLength(4);

    const page1 = searchCompanies(realIndex, { query: '', page: 1, pageSize: 20 });
    expect(page1.totalCount).toBe(600);
    expect(page1.totalPages).toBe(30);
    expect(page1.results).toHaveLength(20);
    expect(page1.results[0].item.company.status).toBe('Active');

    const page30 = searchCompanies(realIndex, { query: '', page: 30, pageSize: 20 });
    expect(page30.results).toHaveLength(20);
    expect(page30.results[19].item.company.status).not.toBe('Active');
  });

  it('handles legal-suffix-only queries explicitly', () => {
    const res = searchCompanies(realIndex, { query: 'Pvt Ltd' });
    expect(res.isSuffixOnlyQuery).toBe(true);
    expect(res.totalCount).toBe(0);
  });
});
