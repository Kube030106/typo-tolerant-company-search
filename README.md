# Company Registry Search

A client-side search interface over `companies.csv` (600 companies) built with React, TypeScript, Vite, PapaParse, and Vitest. No backend, database, or external API is used: the CSV is fetched, validated, and indexed in the browser.

## How to run

```bash
npm install
npm run dev       # start local dev server
npm test          # run Vitest unit and acceptance tests
npm run build     # type-check and build production bundle to dist/
npm run preview   # preview the production build locally
```

The app reads `public/companies.csv` at runtime (copied verbatim from the project-root `companies.csv`, which Vitest also tests against directly).

## Architecture

- `src/search/` — pure, framework-free search and ranking modules (no React or DOM imports):
  - `normalize.ts` — text normalization (`&` → `and`, lowercase, trim, collapse spaces, drop punctuation/brackets, `Pvt`/`Private` and `Ltd`/`Limited` canonicalized and excluded from scoring, `India` kept as a low-weight token) while keeping character offsets back to the original strings for highlighting.
  - `distance.ts` — Optimal String Alignment (restricted Damerau-Levenshtein) edit distance supporting missing, extra, wrong, and swapped letters with early exit; word-length typo thresholds (`0` for 1–3 chars, `1` for 4–7, `2` for 8+); and per-character diff spans for fuzzy company numbers.
  - `parse.ts` — PapaParse loader with validation (skips and logs malformed or duplicate-company-number rows via `console.warn`) and index builder that derives filter options directly from the data.
  - `match.ts` — company number matching (exact, prefix/partial ≥ 4 chars, fuzzy up to 2 typos for length ≥ 18) and multi-word alignment (any order, partial last word, joined/split words such as `blue peak` ↔ `bluepeak`, exact vs fuzzy tracking, and highlight span generation).
  - `search.ts` — ranking, tie-breaking, disjunctive facet counts, pagination (20/page), unfiltered match count, and "Did you mean" partial/close-spelling suggestions (up to 5).
  - `format.ts` — deterministic date (`12 Mar 1998`) and Indian currency (`₹1,42,00,000`) formatters.
- `src/components/` — accessible UI components (`ResultCard`, `FilterSidebar`, `EmptyState`, `Pagination`, `HighlightedText`).
- `src/urlState.ts` — keeps `q`, `state`, `status`, and `page` synchronized with URL query parameters.

## How ranking works

Every query word must match something for a company to appear in the primary results. Companies matching only some words are placed under **Did you mean** (up to 5 deduplicated suggestions).

Primary results are ordered strictly by tier:

1. **Exact company number** (ignoring case and spaces)
2. **Exact current name** (normalized core words in exact sequence, ignoring legal suffixes)
3. **Exact old name** (normalized core words in exact sequence, ignoring legal suffixes)
4. **Prefix or all words matched** (company number prefix/partial, current name prefix/all words/joined words/partial last word, old name prefix/all words)
5. **Close company number match** (near-complete number, length ≥ 18, within 2 edits — always labelled as a close match with differing characters highlighted)
6. **Fuzzy current name** (all words matched with at least one edit within tolerance)
7. **Fuzzy old name** (all words matched with at least one edit within tolerance)

Within a tier, matches are ordered by a sub-score (leading prefix > in-order > reordered/joined/partial; extra `India` carries a smaller penalty `0.35` than other extra words `1.0`; fewer edits rank higher; legal suffixes never affect the score). Ties break by **Active first**, then **name (A–Z)**, then **company number (A–Z)**.

## Design decisions & trade-offs

- **Exact vs. normalized duplicate count:** The `"N companies share this name"` badge counts exact trimmed `name` matches in the loaded dataset (matching the 132 shared names / 308 rows figure in the spec), and also highlights when multiple share the same state.
- **Disjunctive facets:** Each State count reflects the current query + selected Status filter; each Status count reflects the current query + selected State filter. Zero-count options remain visible so users understand what would happen if they switched filters.
- **Legal-suffix-only queries:** Because legal suffixes (`Pvt`, `Private`, `Ltd`, `Limited`) do not contribute to match scores, typing only legal suffixes returns 0 matches with a note explaining why.
- **Joined/split words:** Backtracking evaluates `(qSpan, tSpan)` pairs up to length 3, which handles `blue peak` ↔ `bluepeak` cleanly for typical 2–5 word company names without generating false positives on unrelated text.
- **Fuzzy company numbers:** Ranked right after `prefix_or_all_words` and before `fuzzy_name`, so a 21-char CIN with 1–2 typos surfaces cleanly without being confused with an exact match or buried beneath name matches.
- **Partial suggestions when active filters exist:** Suggestions inside the active filters are prioritized; if a suggestion sits outside active filters, it is labeled `"outside active filters"`, and clicking it clears the conflicting filter so the user never lands on an empty screen.

## Known limits

- **Full scan per query:** At 600 rows, scanning every indexed company with a ~150 ms debounce takes a few milliseconds. There is no inverted index or trigram cache.
- **No phonetic matching:** Sounds-like variations that exceed the edit-distance threshold (e.g. `K` vs `C` plus multiple vowel changes) will not match.
- **Single-field alignment:** A query combining one word from the current name and another word from the old name will not satisfy "all words matched" on either field alone (it falls back to "Did you mean").
- **Transliteration / abbreviations:** Only `Pvt`/`Private`, `Ltd`/`Limited`, and `&`/`and` are canonicalized; other abbreviations (like `Ind.` or `Corp.`) are treated as literal tokens.
- **OSA vs. full Damerau-Levenshtein:** Restricted Damerau-Levenshtein (OSA) handles adjacent swaps in cost 1, which covers real-world typos, though it does not allow editing the same substring twice after a swap.

## What would change at 1 million companies

- **Move search to a backend / dedicated search engine** (e.g. Elasticsearch, OpenSearch, Meilisearch, or Postgres with `pg_trgm` + GIN + tsvector). Shipping a ~100 MB CSV to the browser and parsing it with PapaParse would be slow, memory-heavy, and hurt mobile devices.
- **Server-side pagination and faceting:** Return only the current page (20 rows) plus pre-aggregated facet counts from the index instead of scanning 1M records on the client.
- **Inverted index + n-grams / FST:** Use a prefix trie / FST for `company_number` lookups, exact hash maps for exact CIN and normalized-name tiers, and trigram or SymSpell/Levenshtein-automaton indexes for bounded fuzzy matching so queries avoid `O(N)` edit-distance scans.
- **Precomputed & versioned index:** Normalize text, legal suffixes, and duplicate-name counts offline during ingestion/updates instead of on every page load.
- **Request cancellation & caching:** Use `AbortController` on in-flight searches, keep URL-driven state for shareability/CDN caching, and consider streaming or cursor-based pagination for deep result sets.
