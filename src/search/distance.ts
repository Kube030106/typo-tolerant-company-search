/**
 * Typo tolerance scaled by word length:
 * - 1-3 characters: 0
 * - 4-7 characters: 1
 * - 8+ characters: 2
 */
export function getMaxTypos(wordLength: number): number {
  if (wordLength <= 3) return 0;
  if (wordLength <= 7) return 1;
  return 2;
}

/**
 * Optimal String Alignment (restricted Damerau-Levenshtein) distance.
 * Counts insertion, deletion, substitution, and adjacent transposition as cost 1.
 * Returns `maxDistance + 1` early when the true distance exceeds `maxDistance`.
 */
export function editDistance(a: string, b: string, maxDistance = Infinity): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;

  if (Math.abs(m - n) > maxDistance) {
    return maxDistance + 1;
  }
  if (m === 0) return n <= maxDistance ? n : maxDistance + 1;
  if (n === 0) return m <= maxDistance ? m : maxDistance + 1;

  // Keep three rolling rows for O(min(m, n))? Using (m+1)x(n+1) is tiny for short tokens/CINs.
  let prevPrev = new Array<number>(n + 1).fill(0);
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);

  for (let j = 0; j <= n; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);

    for (let j = 1; j <= n; j++) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;

      let best = Math.min(
        prev[j] + 1, // deletion
        curr[j - 1] + 1, // insertion
        prev[j - 1] + cost, // substitution
      );

      // Adjacent transposition
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) {
        const trans = prevPrev[j - 2] + 1;
        if (trans < best) best = trans;
      }

      curr[j] = best;
      if (best < rowMin) rowMin = best;
    }

    if (rowMin > maxDistance) {
      return maxDistance + 1;
    }

    // Rotate rows
    const tmp = prevPrev;
    prevPrev = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[n];
}

/**
 * Compute per-character match/diff highlights when comparing a near-complete
 * company number query to a target company number.
 * For equal-length numbers, marks exact matching runs and differing characters.
 * For unequal lengths (insertion/deletion), uses simple DP alignment.
 */
export function computeNumberDiffSpans(
  queryNum: string,
  targetNum: string,
): Array<{ start: number; end: number; variant: 'match' | 'diff' }> {
  const m = queryNum.length;
  const n = targetNum.length;

  // Fast path: equal length (most common typo case like substitution or swap)
  if (m === n) {
    return mergeCharFlags(
      Array.from({ length: n }, (_, i) => queryNum[i] === targetNum[i]),
    );
  }

  // Backtrack edit alignment for insertion/deletion highlighting
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = queryNum[i - 1] === targetNum[j - 1] ? 0 : 1;
      let best = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (
        i > 1 &&
        j > 1 &&
        queryNum[i - 1] === targetNum[j - 2] &&
        queryNum[i - 2] === targetNum[j - 1]
      ) {
        best = Math.min(best, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = best;
    }
  }

  const matched = new Array<boolean>(n).fill(false);
  let i = m;
  let j = n;
  while (j > 0) {
    if (i > 0 && queryNum[i - 1] === targetNum[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      matched[j - 1] = true;
      i--;
      j--;
    } else if (
      i > 1 &&
      j > 1 &&
      queryNum[i - 1] === targetNum[j - 2] &&
      queryNum[i - 2] === targetNum[j - 1] &&
      dp[i][j] === dp[i - 2][j - 2] + 1
    ) {
      // Transposed pair: mark both as diff so the swap stands out clearly
      matched[j - 1] = false;
      matched[j - 2] = false;
      i -= 2;
      j -= 2;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      matched[j - 1] = false;
      i--;
      j--;
    } else if (dp[i][j] === dp[i][j - 1] + 1) {
      matched[j - 1] = false;
      j--;
    } else {
      i--;
    }
  }

  return mergeCharFlags(matched);
}

function mergeCharFlags(
  matched: boolean[],
): Array<{ start: number; end: number; variant: 'match' | 'diff' }> {
  const spans: Array<{ start: number; end: number; variant: 'match' | 'diff' }> = [];
  for (let i = 0; i < matched.length; i++) {
    const variant: 'match' | 'diff' = matched[i] ? 'match' : 'diff';
    const last = spans[spans.length - 1];
    if (last && last.variant === variant && last.end === i) {
      last.end = i + 1;
    } else {
      spans.push({ start: i, end: i + 1, variant });
    }
  }
  return spans;
}
