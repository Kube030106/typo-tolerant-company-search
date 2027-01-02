# Company search page master prompt

**Created:** 12/30/2026 23:46:34  
**Updated:** 12/31/2026 0:00:09  
**Exported:** 1/2/2027 9:28:05  
**Link:** [https://claude.ai/chat/20e16f97-b5c9-3a3f-bd9d-0dd7f0230738](https://claude.ai/chat/20e16f97-b5c9-3a3f-bd9d-0dd7f0230738)  

## User:

> 12/30/2026 23:46:35

The task: build a company search
People rarely type a company’s name the way it’s registered. Build a search page over our list of 600 made-up companies that finds the right one anyway. It should:

* Find companies by name, old name or company number, even with a spelling mistake
* Show enough to tell two similar companies apart
* Filter by state and status
* Make it clear when nothing matches, and what to try next

As a senior developer generate a master prompt to generate this project as the requirements are mentioned clearly in the above points

## Assistant:

> 12/30/2026 23:46:51

> - Deciding whether to file the master prompt.
> - Reading memory
> - **Done**

Here's your master prompt. Put `companies.csv` in an empty project folder, open it in your AI coding tool and paste this in. I've assumed React and TypeScript with no backend, which is enough for 600 records.

```text
ROLE
You are a senior full-stack developer. Build a company search page over
companies.csv (600 made-up companies). People rarely type a company's
registered name exactly, and the search must still find the right one.

STEP 0: INSPECT THE DATA FIRST
Read companies.csv. Report the columns, row count, state and status values,
old-name format, company number format, missing values, duplicates and
near-identical names. Do not invent columns. Then give a short plan and
wait for my approval.

STACK
React + TypeScript + Vite. No backend or database. Parse the CSV once and
build the search index in memory. Keep search logic in pure functions,
separate from the UI. Write the matching and ranking yourself, without a
fuzzy-search library, so every decision can be explained.

SEARCH
- One box for current name, old name and company number.
- Normalise case, spacing, punctuation, accents, "&" and "and", and legal
  suffixes (Ltd, Limited, Pvt, Private, LLP, Inc), based on what the data has.
- Tolerate missing, extra, wrong and swapped letters (Damerau-Levenshtein),
  partial words, different word order and joined or split words.
- Allow fewer typos for short words to avoid false matches.
- Company numbers: ignore spaces, separators and case. Rank an exact match
  first. Show near matches as "similar number", never as exact.
- Rank: exact number, exact name, exact old name, prefix, all words, fuzzy.
- Each result states why it matched, e.g. "Matched old name: ...".
- Highlight matched text.

TELLING SIMILAR COMPANIES APART
Show current name, company number, status, state, old names, and any useful
address, date or industry fields in the data. When results have similar
names, make the differing fields easy to see. Clicking a result opens its
full record.

FILTERS
- State and status, combined with the search, with result counts.
- Visible active filters and a "Clear all" button.
- Keep query and filters in the URL.

NO MATCH
- Repeat what was searched and which filters are on.
- If matches exist outside the filters, say how many and offer one-click
  removal.
- Offer "Did you mean" suggestions only above a sensible score.
- Otherwise suggest fewer words, an old name or the company number.
- Never show unrelated results as if they were matches.

UI
Clean, responsive and keyboard accessible. Handle loading, CSV error,
initial and empty states. Debounce input if needed.

TESTING
Unit tests for normalisation, scoring, ranking and filters. Add an
evaluation script that creates typo, old-name, word-order and number
variants from real rows, then reports top-1 and top-5 accuracy and search
time. Include nonsense queries that must return nothing. Report the actual
results and fix weak cases without hard-coding them.

DELIVERABLES
Working app, tests and a README covering setup, how ranking works,
trade-offs, known limits and what would change at 1 million records.

WORKING STYLE
Build in stages: data, search logic, tests, UI, polish. Run the tests after
each stage. Keep the code small and readable. After each stage, explain the
key decisions and ask me to confirm.
```

For your video, try the app yourself with messy searches and note one case that failed and how you fixed it. That gives you something real to talk about in your own words.

Powered by Claude Exporter (https://www.ai-chat-exporter.net)
