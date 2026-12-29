import { computeNumberDiffSpans, editDistance, getMaxTypos } from './distance';
import { getTokenWeight } from './normalize';
import type {
  HighlightSpan,
  IndexedCompany,
  IndexedField,
  MatchBadgeKind,
  MatchTier,
  SearchMatch,
  TextToken,
} from './types';

export const TIER_ORDER: Readonly<Record<MatchTier, number>> = {
  exact_number: 0,
  exact_name: 1,
  exact_old_name: 2,
  prefix_or_all_words: 3,
  fuzzy_number: 4,
  fuzzy_name: 5,
  fuzzy_old_name: 6,
};

interface SegmentMatch {
  qStart: number;
  qSpan: number;
  tStart: number;
  tSpan: number;
  kind: 'exact' | 'prefix' | 'fuzzy';
  distance: number;
  joined: boolean;
  /** Offset end override inside the last matched target token (for prefix highlights). */
  prefixLength?: number;
}

export interface FieldAlignment {
  matchedAll: boolean;
  matchedQueryCount: number;
  totalQueryCount: number;
  weightedMatched: number;
  weightedTotal: number;
  nonIndiaMatched: number;
  segments: SegmentMatch[];
  totalEdits: number;
  isFuzzy: boolean;
  hasPrefix: boolean;
  hasJoined: boolean;
  /** True when every query token matched literally in exact order covering every target core token. */
  isExactSequence: boolean;
  /** True when every query token matched literally (or prefix on last) in order starting at target index 0. */
  isLeadingPrefix: boolean;
  extraWordPenalty: number;
  inOrder: boolean;
  score: number;
  highlights: HighlightSpan[];
}

interface NumberMatchResult {
  tier: 'exact_number' | 'prefix_or_all_words' | 'fuzzy_number';
  badgeKind: 'exact_number' | 'prefix_number' | 'partial_number' | 'fuzzy_number';
  reasonLabel: string;
  subScore: number;
  isFuzzy: boolean;
  editDistance: number;
  highlights: HighlightSpan[];
}

const MIN_NUMBER_PARTIAL_LEN = 4;
const MIN_NUMBER_FUZZY_LEN = 18;
const MAX_NUMBER_TYPOS = 2;

export function matchCompanyNumber(queryNum: string, targetNum: string): NumberMatchResult | null {
  if (!queryNum) return null;

  if (queryNum === targetNum) {
    return {
      tier: 'exact_number',
      badgeKind: 'exact_number',
      reasonLabel: 'Exact company number match',
      subScore: 1000,
      isFuzzy: false,
      editDistance: 0,
      highlights: [{ start: 0, end: targetNum.length, variant: 'match' }],
    };
  }

  if (queryNum.length >= MIN_NUMBER_PARTIAL_LEN) {
    if (targetNum.startsWith(queryNum)) {
      return {
        tier: 'prefix_or_all_words',
        badgeKind: 'prefix_number',
        reasonLabel: 'Company number prefix match',
        subScore: 950 + (queryNum.length / targetNum.length) * 40,
        isFuzzy: false,
        editDistance: 0,
        highlights: [{ start: 0, end: queryNum.length, variant: 'match' }],
      };
    }

    const idx = targetNum.indexOf(queryNum);
    if (idx !== -1) {
      return {
        tier: 'prefix_or_all_words',
        badgeKind: 'partial_number',
        reasonLabel: 'Company number partial match',
        subScore: 800 + (queryNum.length / targetNum.length) * 40,
        isFuzzy: false,
        editDistance: 0,
        highlights: [{ start: idx, end: idx + queryNum.length, variant: 'match' }],
      };
    }
  }

  if (
    queryNum.length >= MIN_NUMBER_FUZZY_LEN &&
    Math.abs(queryNum.length - targetNum.length) <= MAX_NUMBER_TYPOS
  ) {
    const dist = editDistance(queryNum, targetNum, MAX_NUMBER_TYPOS);
    if (dist > 0 && dist <= MAX_NUMBER_TYPOS) {
      return {
        tier: 'fuzzy_number',
        badgeKind: 'fuzzy_number',
        reasonLabel: `Close company number match (${dist} ${dist === 1 ? 'typo' : 'typos'})`,
        subScore: 1000 - dist * 100,
        isFuzzy: true,
        editDistance: dist,
        highlights: computeNumberDiffSpans(queryNum, targetNum),
      };
    }
  }

  return null;
}

function mergeHighlightSpans(spans: HighlightSpan[]): HighlightSpan[] {
  if (spans.length <= 1) return spans;
  const sorted = [...spans].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: HighlightSpan[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i];
    const prev = merged[merged.length - 1];
    if (curr.start <= prev.end && curr.variant === prev.variant) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

function segmentsToHighlights(segments: SegmentMatch[], targetTokens: TextToken[]): HighlightSpan[] {
  const spans: HighlightSpan[] = [];
  for (const seg of segments) {
    if (seg.kind === 'prefix' && seg.prefixLength !== undefined && seg.tSpan === 1) {
      const tok = targetTokens[seg.tStart];
      const highlightEnd = Math.min(tok.end, tok.start + seg.prefixLength);
      spans.push({ start: tok.start, end: highlightEnd, variant: 'match' });
    } else if (seg.kind === 'prefix' && seg.prefixLength !== undefined && seg.tSpan > 1) {
      // Partial match across split target tokens (e.g. "blue pe" against "Blue Peak")
      let remaining = seg.prefixLength;
      for (let k = 0; k < seg.tSpan && remaining > 0; k++) {
        const tok = targetTokens[seg.tStart + k];
        const take = Math.min(tok.canonical.length, remaining);
        spans.push({ start: tok.start, end: Math.min(tok.end, tok.start + take), variant: 'match' });
        remaining -= take;
      }
    } else {
      for (let k = 0; k < seg.tSpan; k++) {
        const tok = targetTokens[seg.tStart + k];
        spans.push({ start: tok.start, end: tok.end, variant: 'match' });
      }
    }
  }
  return mergeHighlightSpans(spans);
}

/**
 * Evaluate how well a single joined query string matches a single joined target string.
 */
function scorePair(
  qStr: string,
  tStr: string,
  isLastQuerySegment: boolean,
  singleWordQuery: boolean,
  joined: boolean,
): { kind: 'exact' | 'prefix' | 'fuzzy'; distance: number; prefixLength?: number } | null {
  if (qStr === tStr) {
    return { kind: 'exact', distance: 0 };
  }

  // Prefix match allowed on the last query word (length >= 2 standalone, >= 1 with other words)
  const minPrefix = singleWordQuery ? 2 : 1;
  if (isLastQuerySegment && qStr.length >= minPrefix && tStr.startsWith(qStr)) {
    return { kind: 'prefix', distance: 0, prefixLength: qStr.length };
  }

  // Fuzzy match: tolerance scaled by typed word length
  // - 1-3 chars: 0 (no fuzzy)
  // - 4-7 chars: 1
  // - 8+ chars: 2
  const maxTol = getMaxTypos(qStr.length);
  if (maxTol > 0 && tStr.length >= 4 && (!joined || qStr.length >= 5)) {
    const dist = editDistance(qStr, tStr, maxTol);
    if (dist > 0 && dist <= maxTol) {
      return { kind: 'fuzzy', distance: dist };
    }
  }

  return null;
}

/**
 * Align query core tokens to target core tokens, allowing:
 * - words in any order
 * - missing, extra, wrong, and swapped letters (scaled by word length)
 * - partial last word
 * - joined or split words (e.g. "blue peak" <-> "bluepeak")
 *
 * Uses backtracking over small token lists (company names are typically 2-5 core tokens).
 */
export function alignField(queryCoreTokens: string[], field: IndexedField): FieldAlignment | null {
  const m = queryCoreTokens.length;
  const targetTokens = field.coreTokens;
  const n = targetTokens.length;

  if (m === 0 || n === 0) return null;

  const targetWords = targetTokens.map((t) => t.canonical);
  const queryWeights = queryCoreTokens.map(getTokenWeight);
  const weightedTotal = queryWeights.reduce((sum, w) => sum + w, 0);
  const singleWordQuery = m === 1;

  // Build candidate segment matches for each query start position.
  // Allow (qSpan, tSpan) in: (1,1), (2,1), (1,2), (3,1), (1,3).
  const candidateShapes: ReadonlyArray<[number, number]> = [
    [1, 1],
    [2, 1],
    [1, 2],
    [3, 1],
    [1, 3],
  ];

  // Track best alignment (both full and partial).
  // Compare tuple: (matchedCount, -isFuzzy, -totalEdits, -hasJoined, -hasPrefix, inOrder, -extraPenalty, -orderCost)
  let bestSegments: SegmentMatch[] = [];
  let bestScoreKey = -Infinity;
  let bestMatchedCount = 0;

  const usedTarget = new Array<boolean>(n).fill(false);
  const current: SegmentMatch[] = [];

  function evaluateCurrent(matchedCount: number) {
    if (matchedCount === 0) return;

    let totalEdits = 0;
    let hasFuzzy = false;
    let hasPrefix = false;
    let hasJoined = false;
    let exactCount = 0;
    let prevT = -1;
    let inOrder = true;
    let firstT = Infinity;

    const covered = new Array<boolean>(n).fill(false);
    for (const seg of current) {
      if (seg.kind === 'fuzzy') hasFuzzy = true;
      else if (seg.kind === 'prefix') hasPrefix = true;
      else exactCount++;
      if (seg.joined) hasJoined = true;
      totalEdits += seg.distance;
      if (seg.tStart < prevT) inOrder = false;
      prevT = seg.tStart + seg.tSpan - 1;
      if (seg.tStart < firstT) firstT = seg.tStart;
      for (let k = 0; k < seg.tSpan; k++) covered[seg.tStart + k] = true;
    }

    let extraPenalty = 0;
    for (let t = 0; t < n; t++) {
      if (!covered[t]) {
        extraPenalty += getTokenWeight(targetWords[t]);
      }
    }

    const isExactSeq =
      matchedCount === m &&
      !hasFuzzy &&
      !hasPrefix &&
      !hasJoined &&
      inOrder &&
      extraPenalty === 0 &&
      current.length === m;

    const isLeading =
      matchedCount === m &&
      !hasFuzzy &&
      !hasJoined &&
      inOrder &&
      firstT === 0 &&
      current.every((seg, idx) => seg.tStart === idx);

    // Weighted matched query tokens
    let weightedMatched = 0;
    for (const seg of current) {
      for (let k = 0; k < seg.qSpan; k++) {
        weightedMatched += queryWeights[seg.qStart + k];
      }
    }

    const key =
      matchedCount * 10000 +
      weightedMatched * 1000 +
      (isExactSeq ? 500 : 0) +
      (isLeading ? 200 : 0) +
      (hasFuzzy ? 0 : 120) +
      (inOrder ? 40 : 0) +
      (hasJoined ? 0 : 25) +
      exactCount * 10 -
      (hasPrefix ? 12 : 0) -
      totalEdits * 30 -
      extraPenalty * 15 -
      (firstT === Infinity ? 0 : firstT);

    if (key > bestScoreKey) {
      bestScoreKey = key;
      bestMatchedCount = matchedCount;
      bestSegments = current.slice();
    }
  }

  // Track if we already found a full exact sequence so we can prune.
  let foundExactAll = false;

  function dfs(qi: number, matchedCount: number) {
    if (foundExactAll) return;

    if (qi >= m) {
      evaluateCurrent(matchedCount);
      if (
        matchedCount === m &&
        current.every((s) => s.kind === 'exact' && !s.joined) &&
        current.length === n
      ) {
        let ok = true;
        for (let idx = 0; idx < current.length; idx++) {
          if (current[idx].tStart !== idx) {
            ok = false;
            break;
          }
        }
        if (ok) foundExactAll = true;
      }
      return;
    }

    // Try matching starting at qi with allowed shapes
    let matchedAtQi = false;
    for (const [qSpan, tSpan] of candidateShapes) {
      if (qi + qSpan > m || tSpan > n) continue;

      const joined = qSpan > 1 || tSpan > 1;
      const isLast = qi + qSpan === m;
      const qStr =
        qSpan === 1
          ? queryCoreTokens[qi]
          : queryCoreTokens.slice(qi, qi + qSpan).join('');

      // Check target positions (prefer exact-position first for fast pruning)
      for (let ti = 0; ti + tSpan <= n; ti++) {
        let conflict = false;
        for (let k = 0; k < tSpan; k++) {
          if (usedTarget[ti + k]) {
            conflict = true;
            break;
          }
        }
        if (conflict) continue;

        const tStr =
          tSpan === 1 ? targetWords[ti] : targetWords.slice(ti, ti + tSpan).join('');

        // Avoid pointless join if individual 1-1 tokens already match in exact order
        const pair = scorePair(qStr, tStr, isLast, singleWordQuery, joined);
        if (!pair) continue;

        // If joining (2,1) or (1,2), skip if it's just a fuzzy match on something wildly unrelated
        if (joined && pair.kind === 'fuzzy' && pair.distance > 1) continue;

        matchedAtQi = true;
        for (let k = 0; k < tSpan; k++) usedTarget[ti + k] = true;
        current.push({
          qStart: qi,
          qSpan,
          tStart: ti,
          tSpan,
          kind: pair.kind,
          distance: pair.distance,
          joined,
          prefixLength: pair.prefixLength,
        });

        dfs(qi + qSpan, matchedCount + qSpan);

        current.pop();
        for (let k = 0; k < tSpan; k++) usedTarget[ti + k] = false;

        if (foundExactAll) return;
      }
    }

    // Only skip qi if we haven't matched everything — allows partial matches for "Did you mean"
    // Also still allow skipping even if matchedAtQi was true, only if we haven't already found a full match
    // (handles tricky cases where matching qi greedily steals a token needed for qi+1).
    if (!matchedAtQi || matchedCount + (m - qi - 1) > bestMatchedCount) {
      dfs(qi + 1, matchedCount);
    }
  }

  dfs(0, 0);

  if (bestSegments.length === 0) return null;

  let totalEdits = 0;
  let isFuzzy = false;
  let hasPrefix = false;
  let hasJoined = false;
  let nonIndiaMatched = 0;
  let weightedMatched = 0;
  let prevT = -1;
  let inOrder = true;
  let firstT = Infinity;
  const covered = new Array<boolean>(n).fill(false);

  const sortedSegments = [...bestSegments].sort((a, b) => a.qStart - b.qStart);
  for (const seg of sortedSegments) {
    if (seg.kind === 'fuzzy') isFuzzy = true;
    else if (seg.kind === 'prefix') hasPrefix = true;
    if (seg.joined) hasJoined = true;
    totalEdits += seg.distance;
    if (seg.tStart < prevT) inOrder = false;
    prevT = seg.tStart + seg.tSpan - 1;
    if (seg.tStart < firstT) firstT = seg.tStart;

    for (let k = 0; k < seg.qSpan; k++) {
      const qTok = queryCoreTokens[seg.qStart + k];
      weightedMatched += getTokenWeight(qTok);
      if (qTok !== 'india') nonIndiaMatched++;
    }
    for (let k = 0; k < seg.tSpan; k++) {
      covered[seg.tStart + k] = true;
    }
  }

  let extraWordPenalty = 0;
  for (let t = 0; t < n; t++) {
    if (!covered[t]) {
      extraWordPenalty += getTokenWeight(targetWords[t]);
    }
  }

  const matchedAll = bestMatchedCount === m;
  const isExactSequence =
    matchedAll &&
    !isFuzzy &&
    !hasPrefix &&
    !hasJoined &&
    inOrder &&
    extraWordPenalty === 0 &&
    sortedSegments.length === m &&
    sortedSegments.every((s, idx) => s.tStart === idx && s.qSpan === 1 && s.tSpan === 1);

  // Leading prefix: all query words match in order from target index 0 (no typos, no joins)
  const isLeadingPrefix =
    matchedAll &&
    !isFuzzy &&
    !hasJoined &&
    inOrder &&
    firstT === 0 &&
    sortedSegments.every((s, idx) => s.tStart === idx && s.qSpan === 1 && s.tSpan === 1);

  // Sub-score within a tier:
  // Note: legal suffixes are NOT in coreTokens, so they have zero effect on score.
  // Extra `India` incurs a low penalty (0.35 * 20 = 7) vs other extra words (1.0 * 20 = 20).
  const score =
    (isLeadingPrefix ? 300 : 0) +
    (inOrder ? 80 : 0) +
    (hasJoined ? -15 : 0) +
    (hasPrefix ? -25 : 0) -
    totalEdits * 60 -
    extraWordPenalty * 20 -
    (firstT === Infinity ? 0 : firstT * 2);

  return {
    matchedAll,
    matchedQueryCount: bestMatchedCount,
    totalQueryCount: m,
    weightedMatched,
    weightedTotal,
    nonIndiaMatched,
    segments: sortedSegments,
    totalEdits,
    isFuzzy,
    hasPrefix,
    hasJoined,
    isExactSequence,
    isLeadingPrefix,
    extraWordPenalty,
    inOrder,
    score,
    highlights: segmentsToHighlights(sortedSegments, targetTokens),
  };
}

function buildTextMatch(
  item: IndexedCompany,
  field: 'name' | 'old_name',
  alignment: FieldAlignment,
): SearchMatch {
  const isOld = field === 'old_name';
  let tier: MatchTier;
  let badgeKind: MatchBadgeKind;
  let reasonLabel: string;
  let subScore = alignment.score;

  if (!alignment.isFuzzy) {
    if (alignment.isExactSequence) {
      tier = isOld ? 'exact_old_name' : 'exact_name';
      badgeKind = isOld ? 'exact_old_name' : 'exact_name';
      reasonLabel = isOld ? 'Exact old-name match' : 'Exact name match';
      subScore = 1000;
    } else {
      tier = 'prefix_or_all_words';
      // Within prefix_or_all_words: current name > old name, prefix > all words
      const fieldBoost = isOld ? 0 : 400;
      const prefixBoost = alignment.isLeadingPrefix ? 120 : 0;
      subScore = fieldBoost + prefixBoost + alignment.score;

      if (alignment.isLeadingPrefix && alignment.hasPrefix) {
        badgeKind = isOld ? 'prefix_old_name' : 'prefix_name';
        reasonLabel = isOld ? 'Old-name prefix match' : 'Name prefix match';
      } else if (alignment.hasJoined) {
        badgeKind = isOld ? 'all_words_old_name' : 'all_words_name';
        reasonLabel = isOld ? 'Old-name match (joined/split words)' : 'Name match (joined/split words)';
      } else if (alignment.hasPrefix) {
        badgeKind = isOld ? 'prefix_old_name' : 'prefix_name';
        reasonLabel = isOld ? 'Old-name match (partial word)' : 'Name match (partial word)';
      } else if (!alignment.inOrder) {
        badgeKind = isOld ? 'all_words_old_name' : 'all_words_name';
        reasonLabel = isOld ? 'Old-name match (all words)' : 'Name match (all words)';
      } else {
        badgeKind = isOld ? 'all_words_old_name' : 'all_words_name';
        reasonLabel = isOld ? 'Old-name match' : 'Name match';
      }
    }
  } else {
    tier = isOld ? 'fuzzy_old_name' : 'fuzzy_name';
    badgeKind = isOld ? 'fuzzy_old_name' : 'fuzzy_name';
    const typoText = `${alignment.totalEdits} ${alignment.totalEdits === 1 ? 'typo' : 'typos'}`;
    reasonLabel = isOld
      ? `Close spelling in old name (${typoText})`
      : `Close spelling in name (${typoText})`;
    subScore = 500 + alignment.score;
  }

  return {
    item,
    tier,
    tierRank: TIER_ORDER[tier],
    subScore,
    field,
    badgeKind,
    reasonLabel,
    isFuzzy: alignment.isFuzzy,
    editDistance: alignment.totalEdits,
    nameHighlights: isOld ? [] : alignment.highlights,
    oldNameHighlights: isOld ? alignment.highlights : [],
    numberHighlights: [],
  };
}

/**
 * Evaluate the best primary match (if any) for a single indexed company.
 * Also returns partial alignment candidate if not all query words matched.
 */
export function evaluateCompany(
  item: IndexedCompany,
  queryNum: string,
  queryCoreTokens: string[],
): { match: SearchMatch | null; partialCandidate: { field: 'name' | 'old_name'; alignment: FieldAlignment } | null } {
  const candidates: SearchMatch[] = [];

  // 1. Company number match
  const numMatch = matchCompanyNumber(queryNum, item.normalizedNumber);
  if (numMatch) {
    candidates.push({
      item,
      tier: numMatch.tier,
      tierRank: TIER_ORDER[numMatch.tier],
      subScore: numMatch.subScore,
      field: 'number',
      badgeKind: numMatch.badgeKind,
      reasonLabel: numMatch.reasonLabel,
      isFuzzy: numMatch.isFuzzy,
      editDistance: numMatch.editDistance,
      nameHighlights: [],
      oldNameHighlights: [],
      numberHighlights: numMatch.highlights,
    });
  }

  let partialCandidate: { field: 'name' | 'old_name'; alignment: FieldAlignment } | null = null;

  // 2. Current name match
  if (queryCoreTokens.length > 0) {
    const nameAlign = alignField(queryCoreTokens, item.nameField);
    if (nameAlign) {
      if (nameAlign.matchedAll) {
        candidates.push(buildTextMatch(item, 'name', nameAlign));
      } else {
        partialCandidate = { field: 'name', alignment: nameAlign };
      }
    }

    // 3. Old name match
    if (item.oldNameField) {
      const oldAlign = alignField(queryCoreTokens, item.oldNameField);
      if (oldAlign) {
        if (oldAlign.matchedAll) {
          candidates.push(buildTextMatch(item, 'old_name', oldAlign));
        } else if (
          !partialCandidate ||
          comparePartial(oldAlign, partialCandidate.alignment) < 0
        ) {
          partialCandidate = { field: 'old_name', alignment: oldAlign };
        }
      }
    }
  }

  if (candidates.length === 0) {
    return { match: null, partialCandidate };
  }

  candidates.sort((a, b) => {
    if (a.tierRank !== b.tierRank) return a.tierRank - b.tierRank;
    if (b.subScore !== a.subScore) return b.subScore - a.subScore;
    return 0;
  });

  return { match: candidates[0], partialCandidate: null };
}

function comparePartial(a: FieldAlignment, b: FieldAlignment): number {
  if (b.weightedMatched !== a.weightedMatched) return b.weightedMatched - a.weightedMatched;
  if (b.matchedQueryCount !== a.matchedQueryCount) return b.matchedQueryCount - a.matchedQueryCount;
  if (a.totalEdits !== b.totalEdits) return a.totalEdits - b.totalEdits;
  if (b.score !== a.score) return b.score - a.score;
  return 0;
}
