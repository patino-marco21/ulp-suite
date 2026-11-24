# Linked Logins page: the login association and password lookups in the app, grown into an overview of everything linked to one thing — Design

Date: 2026-11-24
Status: **stage 1 and slice 1 of the overview (the one box, Auto, Run the rest, the counted group) are built on branch `feat/linked-logins-page`; slice 1 is deployed to the real local app; slice 2 (the inferred group in the card) and slice 3 (hops: measured, the tree not built, an Open button on every login instead) are built and deployed to the real local app on 2026-11-24 (verified on the rehearsal stack first); nothing is merged yet, the owner tests first.** Build order at the end: slice 1 (counted group, one box, stage 1 fixes), slice 2 (inferred group in the card), slice 3 (hops, only if their measurement passes). The repository is public: this file holds method and numbers only. Every login, site and password in it, in the tests and in the docs is made up (`alice.example`, `corp.example`).
Related: `2026-10-18-login-association-design.md` (the method, the confidence rules and the measured speeds this page shows), `2026-10-26-site-counts-design.md` (the session-route-twin pattern this page copies), `2026-11-21-site-directory-design.md` (the endless-list page it sits beside).

## Why

`POST /api/v1/lookup/associate` (a login to the e-mail, phone or user name that belongs to the same account, with a confidence and the evidence) and `POST /api/v1/lookup/password` (the logins that use an exact password) were built on 2026-10-18 and have been API-only since. They need an API key made on the API Keys page and a client loop for a long list. Three things were offered then and not built: a page for the lookups, a bulk run for a long list of names (a client loop over chunks of 10 works), and identity-cluster expansion (pivot one or two hops). The owner asked for a page for all of it, and after trying stage 1 asked for more: **whenever any one thing is entered, a snapshot of everything associated and linked to it.** Stage 1 is the engine of that; the overview below is the page it grows into.

## Scope

One page, **Linked Logins** at `/linked`. Stage 1 gave it two modes (login to linked identities, password to logins) and a pasted list run in chunks; the overview replaces the modes with one box and adds a card per entered thing. Not in scope: a new method for finding links (the inferred sections show what `associateLogin` and `lookupPassword` already compute), storing results (nothing is saved, as with Batch Lookup), a graph drawing, sites and full ULP lines as inputs.

## Stage 1: routes, shared functions, the page (built)

### Server

The page cannot call the v1 routes: they take an API key, and the other pages use session-authenticated twins (`/api/lookup/counts` is the twin of `/api/v1/lookup/counts`, both calling `answerSiteCounts`). So:

- `lib/login-association-answer.ts`: `answerAssociate(body, run)` and `answerPasswordLookup(body, run)`, each returning `{ status, json }`, as `answerSiteCounts` does. They hold what the v1 routes did inline: body checks, the imported-window parse, `parseAssociateItem`, the pool of 3, the result shaping (`toJson`), the "ClickHouse is not reachable" 503 and the password route's 408 and 500 mapping. The SQL is untouched.
- `app/api/v1/lookup/associate/route.ts` and `.../password/route.ts` keep the API-key check and the request log and call the shared functions. Their behaviour did not change.
- `app/api/lookup/associate/route.ts` and `app/api/lookup/password/route.ts`: `validateRequest(request)` (any signed-in user, as the other session routes), then the same shared function.
- A password is read from the POST body only. It is never logged, never echoed in a response or an error, and an error carries a kind, never a query text.

### The page as first built

`app/linked/page.tsx`, a sidebar entry "Linked Logins" in the Search group below Site Directory, `useAuth(true)`.

**Mode switch:** "Login to linked identities" and "Password to logins". The mode and the inputs are kept in the page's memory only; a password is never put in the URL, `localStorage` or Saved Searches.

**Login mode.**
- A textarea (or a `.txt` file up to 2 MB): one login per line, blank lines and repeats dropped, at most `LINKED_MAX_PER_LIST` = 200 per run (20 requests of 10; at a few seconds a login and three at a time that is a few minutes, and the Stop button ends it earlier).
- Options for the whole run: what to find (`email`, `username`, `phone`), an optional site, the imported-window filter (`ImportedWindowFilter`, as Batch Lookup and Site Counts).
- An optional account password, shown only when exactly one login is pasted.
- The run sends chunks of `ASSOCIATE_LIMITS.maxItems` (10) in order, with progress and a Stop button (an `AbortController`, as Site Counts). A chunk that fails shows its logins as failed with the reason and the run goes on.
- One collapsible block per login: the login, a count of candidates, and a mark when the answer is `too_common`, `anchored` or has `errors`. Opened, it lists the candidates, each with a confidence badge, the login and the evidence, plus `candidates_total` when more exist than the 10 returned and the sites the login is known from (`login_sites`).
- Chips narrow the candidates by confidence (all, high, medium, low), and the CSV download writes what the chips show.

**Password mode.**
- A masked password input with a reveal toggle (**replaced by the one box below**), a type (`email`, `username`, `phone`, `any`), an optional domain, a limit (default 100, at most 1000) and the imported window. One password per run.
- Rows: login, type, number of sites, up to 5 domains, rows. A `partial` banner says the scan stopped at 100,000 matching rows and suggests narrowing with a domain; a 408 shows the same hint instead of rows.
- Each login row has **Find linked**, which switches to login mode with that login filled in and the site pre-set when the row has exactly one domain. Nothing runs until the owner presses the button. The lookup asks for the other kind of login: a username for an e-mail login, an e-mail address for any other.

**Pure logic in `lib/linked-input.ts`** (so it is unit-tested, as `lib/batch-input.ts` and `lib/site-counts-input.ts` are): parsing the pasted list, the chunking, the confidence filter, the CSV text, the request bodies. The page holds state and layout only.

Stage 1 changed no query, no DDL, no import path and not `PARSER_REVISION`; its proof was the route and library tests plus the live probe (`LA_LIVE=1`: 12 of 12 found, all high, slowest call 3.4 s, both routes 1.4 s end to end).

## The overview (decided 2026-11-24)

**Inputs.** E-mail, username and phone, told apart by shape (an `@` is an e-mail; seven or more digits with only separators and a leading `+` is a phone; anything else a username), and a password. Not accepted: a full ULP line (a `login:password` line uses the login part, and the password part is dropped and never sent), and a site or URL (a line that is only a site is skipped and listed above the results; Site Counts and the Site Directory own sites). An unrecognized word is a username.

**One box.** The mode switch and the masked field go. One box takes the input; a chip beside it shows the detected kind (E-mail, Username, Phone, Password) and a click changes it. A bare word could be a username or a password, so the chip never chooses Password by itself: the owner clicks it. The password is shown as typed (the app runs on one local machine, the owner's call); it is still never put in a URL, `localStorage`, a log line or an error.

**"Look for" is Auto.** Per line, an e-mail line looks for its username and any other line for an e-mail address; E-mail, Username and Phone stay as overrides for the whole run. Phones are cleaned of spaces, dashes, dots and brackets, keeping the digits and a leading `+`, because a login is stored as typed.

**The card for one login**, in two labelled groups so that a guess never looks like a fact:
- **Counted from the table:** *Exposure and where it appears* (rows, distinct sites, first and last imported, the top sites with their rows and the login types seen there) and *Passwords it uses* (the distinct passwords seen, shown in clear as on the Credentials page, each with the sites and rows it appears on).
- **Inferred, check the evidence:** *Linked identities* (the stage 1 candidates with confidence and evidence) and *Password reuse and hops* (other logins that share its passwords; the hops are slice 3).

Every section is its own request, run in parallel, with its own spinner and its own error, so the counts appear first and the 3-14 s association last. The counted group is **one scan** per login (`GROUP BY domain, password` with the association's own-rows settings and a SQL `LIMIT 500`; the sites, the passwords, the rows and the first and last imported are worked out from the groups in code). A handle with fewer than 500 groups is counted exactly (parity with a plain count on every probe, 0.3 to 2 s); a handle with 500 or more (the association's `too_common` rule) shows lower bounds, "at least N rows on at least M sites" from the groups read, with the notice that it cannot be attributed to one person. A count "to 100,000" was measured and dropped: it needs a second scan that took 0.2 s for one handle and 14 s for another. Numbers: `.scratch/linked-logins-page/measurement-counted.md`. The card never states "same person" and never shows an overall score: every result is a lead, and the evidence stays on each row and in the CSV.

**The card for a password:** the stage 1 table of logins that use it, plus a counted summary (how many logins, how many sites, how many rows, first and last imported, the top 10 sites), computed over the same capped inner scan as the lookup (100,000 matching rows; a popular password says "at least 100,000 rows"). Measured at 0.3 to 1 s, a very popular password included. Each login row opens its own overview.

**Lists.** A pasted list keeps the compact rows of stage 1; clicking a row opens that login's overview, fetched on demand (an overview is several queries, so a list of 100 does not open 100). A **Run the rest** button re-sends the logins that failed or were never reached (after a Stop, a failed chunk, or the laptop suspending mid-run) and keeps the answers already shown.

**Export and memory.** CSV with one labelled block per section, each marked facts or inferred, with the formula guard of the other exports. The page keeps nothing: a reload loses the results and the CSV is the save. No deep links: nothing entered goes into the address bar.

**Who and load.** Every signed-in user, as Batch Lookup. No pause while an import runs: each query is capped at 40 s and three run at once. The owner says if an import stalls during a run, and a pause rule is added then.

## Slice 3: cluster expansion (hops): measured, the tree is not built

**Behaviour (decided with the owner).**
- A candidate that qualifies gets an **Expand** button. One click runs one more hop and nests the answer under that candidate; a nested candidate can be expanded once more. The tree is two hops deep at most.
- **What qualifies:** high-confidence candidates. A toggle "include medium" widens it. Low is never followed. The reason: links chain, and a chain through a weak link (a common handle, a popular password) merges strangers, which is how the first cut of the method called 46 of 57 results "high".
- The page drops any login already in the tree (the root included), so a hop never repeats one and a cycle cannot form.
- The path is the nesting: each level shows its own confidence and evidence, so the owner can judge every link on the way, and removing a branch is closing it.

**The gate.** The tree is built only if the measurement shows a hop from an e-mail candidate answering in about 10 s or less at the median and adding a new high-confidence link for at least 1 in 4 starting logins. Both numbers are the owner's starting guesses and can move. If the measurement misses, each candidate gets a **Look up this login** button that loads it into the box, and the owner chains hops by hand.

**The outcome (measured on the live table, 2026-11-24).** Two seed sets, 76 starting logins in all: 16 pairs built to hold one username and one e-mail address on a site, and 60 ordinary handles (24 of them had a high candidate to hop from). 86 hops ran (each high candidate, at most two per seed, asked once for a username and once for an e-mail address): median 2.8 s, p90 6 s, worst 9.6 s, none timed out, so the latency half of the gate passes. **No hop found a new high-confidence link: 0 of 76 starting logins** (the gate needs 1 in 4), so the gain half fails. High links do not chain on this data: a login's high candidates are its own pair, and hopping from them returns the same pair. The tree is therefore not built and the fallback is: every login that a result row, a candidate or a sharer of a password names has an **Open** button that opens its own overview, so a hop is one click and the owner follows a link by hand. Numbers: `.scratch/linked-logins-page/measurement-counted.md`, section "Hops".

**How a hop runs.** A hop is one more `POST /api/lookup/associate` with the candidate as the login, so the tree is expected to need little or no server code. That is a hypothesis to prove first, not a fact:

1. **Measure before building** (cold runs on the live container, synthetic-by-construction probes as `login-association.live.test.ts` does): does an e-mail address used as the `login` of a hop return useful links, which `want` a hop should ask for (the lookup has no "any": three wants cost three lookups of a few seconds each), what the site hint from the parent's evidence adds, and how long a hop takes at its median and its worst.
2. **Set from the numbers:** which `want` the Expand button asks for (one, or a small selector), the depth limit (2 unless the numbers say 1), how many qualifying candidates a node offers, and whether the CSV carries the nested hops (a depth and a parent column).
3. **If a hop needs server work** (a dedicated anchor on the parent's site, a hop budget), it gets its own tests, a live probe and, because it would change a query, the matching proof on a real ClickHouse before it ships.

## Build order

Each slice is deployed to the real local app for the owner's feedback (rollback tag first), then merged.

1. **Slice 1 (counted group and the box).** The stage 1 fixes (Auto, phone cleanup, odd lines, Run the rest, the unmasked password), the one box with its type chip, the compact rows opening into a card, and the counted group with its new session routes. Because it adds queries, its gate is a measurement on the live table first (cold runs, a rare, a medium and a common handle, only counts and timings kept; a note under `.scratch/linked-logins-page/`) and a live parity test of the counted answers against a plain scan, as `site-counts.live.test.ts` does. Then typecheck of the app, `scripts/` and `__tests__/`, test and lint.
2. **Slice 2 (inferred group).** Linked identities and password reuse inside the card, through the stage 1 routes; no new query is expected.
3. **Slice 3 (hops).** Measured: the gain half of the gate failed (0 of 76 starting logins), so the Open button on every login a row or the card names is built instead of the tree.

## Decisions that are not obvious

- Separate page, not a third tab on Batch Lookup: Batch Lookup answers "which rows does this login or e-mail have", this page answers "which other logins are the same account" and now gives an overview; the inputs, the result shape and the cost (seconds a login against milliseconds) differ, and `app/lookup/page.tsx` is already 412 lines.
- The shared functions take the query runner as an argument, as the library does, so the route tests keep using a fake and the live probe uses the real one.
- No server-side storage of runs, overviews or clusters, and nothing in browser storage: an overview holds logins found from a password, and the app keeps passwords out of everything it stores.
- The password box is not masked because the owner runs the app on one local machine; that changes only what is shown on screen, not what is logged, stored or put in a URL.

## Reading and using it (UX pass, 2026-11-24)

Asked for after the first look: as easy as possible to understand and to use. No new query and no new route; the decisions above stand (one box, two labelled groups, compact rows for a list, nothing in the address, results lost on reload). What changed:

- **The left side is one thing to do.** A two-way choice (Logins | A password), the box with what was recognized shown as chips under it, one **Look up** button (Ctrl+Enter in the box; Enter for a password). Everything that has a default (what to look for, a site, a password the account uses, an imported window) is under **Options**, folded, with what is set written on its line, and open by itself when the site is not a site (it is what keeps the button off).
- **One login is not a list.** One login opens its overview in the page, with the options of the run; a list keeps one line per login that opens the card. "Find linked" on a password row looks the login up at once. The overview keeps a trail: **Open** on a named login pushes it, **Back** returns.
- **A row says its answer.** The best linked login and its confidence are on the row, with "+N more"; a filter hides the logins it excludes (and says how many) instead of showing them as "none found"; the run has a summary line and a progress bar. Confidence is explained next to every list of candidates in the evidence's own words (a password almost nobody else uses = high, one a few logins use = medium, a weak hint = low).
- **The overview starts with three numbers** (in the table, linked logins, password reuse): a solid border for a count, a dashed one for a guess, each pressing to its section. The header stays in view while the sections scroll. Each group says in one sentence what it is.
- **The empty page teaches** what can be pasted and what comes back. The password mode now shows every kind of login by default: the counted summary above the list counts all kinds, so a list of e-mail logins only under it did not add up.

## login:password as an input (2026-11-24, after the UX pass)

The owner asked to upload `username:password` combinations to find the associated e-mail. The earlier decision (a trailing `:password` is dropped, "never kept or sent") is replaced: the password written after a login is kept with that login and sent as that item's own `password`, which `associateLogin` already accepted (it anchors the account and is probed for reuse when it is 8 characters or longer, S1/S2 in `lib/login-association.ts`), so there is no server or query change. The first colon splits (a password may hold colons); a space after the colon is not part of the password; `mailto:`, angle brackets and quotes still come off the login; a URL with credentials in it is still only a site and is skipped. A repeated login keeps one row and takes the first password written for it. A password the server would refuse (over 256 characters, or with a control character) skips its line like any odd line. The row shows a key icon when its password was used, the box counts "N with a password" and warns about passwords under 8 characters (sent, but not evidence), the Options field for one login's password appears only when the login was not written with its own, and the CSV is unchanged (its `anchored` column says a password or site narrowed the search). The password stays in the page's memory and the request body: not in the address bar, browser storage or the CSV.

