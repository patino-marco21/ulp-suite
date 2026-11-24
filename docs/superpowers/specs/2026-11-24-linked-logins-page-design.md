# Linked Logins page: the login association and password lookups in the app, with cluster expansion — Design

Date: 2026-11-24
Status: **stage 1 built on 2026-11-24 (branch `feat/linked-logins-page`); stage 2 not built.** Stage 1 (routes, shared functions, the page) and stage 2 (cluster expansion, built only after its measurements) are described below. The repository is public: this file holds method and numbers only. Every login, site and password in it, in the tests and in the docs is made up (`alice.example`, `corp.example`).
Related: `2026-10-18-login-association-design.md` (the method, the confidence rules and the measured speeds this page shows), `2026-10-26-site-counts-design.md` (the session-route-twin pattern this page copies), `2026-11-21-site-directory-design.md` (the endless-list page it sits beside).

## Why

`POST /api/v1/lookup/associate` (a login to the e-mail, phone or user name that belongs to the same account, with a confidence and the evidence) and `POST /api/v1/lookup/password` (the logins that use an exact password) were built on 2026-10-18 and have been API-only since. They need an API key made on the API Keys page and a client loop for a long list. Three things were offered then and not built: a page for the lookups, a bulk run for a long list of names (a client loop over chunks of 10 works), and identity-cluster expansion (pivot one or two hops). The owner asked for a page for all of it.

## Scope

One page, **Linked Logins** at `/linked`, with two modes (login to linked identities, password to logins), a pasted list run in chunks, and cluster expansion by click. Not in scope: a new method for finding links (the page shows what `associateLogin` and `lookupPassword` already compute), storing results (nothing is saved server side, as with Batch Lookup), a graph drawing.

## Stage 1: routes, shared functions, the page

### Server

The page cannot call the v1 routes: they take an API key, and the other pages use session-authenticated twins (`/api/lookup/counts` is the twin of `/api/v1/lookup/counts`, both calling `answerSiteCounts`). So:

- `lib/login-association-answer.ts` (new): `answerAssociate(body, { run })` and `answerPasswordLookup(body, { run })`, each returning `{ status, json }`, as `answerSiteCounts` does. They hold what the v1 routes do inline now: body checks, the imported-window parse, `parseAssociateItem`, the pool of 3, the result shaping (`toJson`), the "ClickHouse is not reachable" 503 and the password route's 408 and 500 mapping. The SQL is untouched.
- `app/api/v1/lookup/associate/route.ts` and `.../password/route.ts` keep the API-key check and the request log and call the shared functions. Their behaviour does not change.
- `app/api/lookup/associate/route.ts` and `app/api/lookup/password/route.ts` (new): `validateRequest(request)` (any signed-in user, as the other session routes), then the same shared function.
- A password is read from the POST body only. It is never logged, never echoed in a response or an error, and the new routes keep the v1 rule that an error carries a kind, never a query text.

### The page

`app/linked/page.tsx`, a sidebar entry "Linked Logins" in the Search group below Site Directory, `useAuth(true)`.

**Mode switch:** "Login to linked identities" and "Password to logins". The mode and the inputs are kept in the page's memory only; a password is never put in the URL, `localStorage` or Saved Searches.

**Login mode.**
- A textarea (or a `.txt` file, up to the same size cap Site Counts uses): one login per line, blank lines and repeats dropped, at most `LINKED_MAX_PER_LIST` = 200 per run (20 requests of 10; at a few seconds a login and three at a time that is a few minutes, and the Stop button ends it earlier).
- Options for the whole run: what to find (`email`, `username`, `phone`), an optional site, the imported-window filter (`ImportedWindowFilter`, as Batch Lookup and Site Counts).
- An optional account password, shown only when exactly one login is pasted (the route takes `password` per item and a password for 100 logins would mean nothing).
- The run sends chunks of `ASSOCIATE_LIMITS.maxItems` (10) in order, with progress and a Stop button (an `AbortController`, as Site Counts). A chunk that fails shows its logins as failed with the reason and the run goes on.
- One collapsible block per login, as Batch Lookup shows its hits: the login, a count of candidates, and a mark when the answer is `too_common`, `anchored` or has `errors`. Opened, it lists the candidates, each with a confidence badge, the login and the evidence, plus `candidates_total` when more exist than the 10 returned and the sites the login is known from (`login_sites`).
- Chips narrow the candidates by confidence (all, high, medium, low), and the CSV download writes what the chips show.

**Password mode.**
- A masked password input with a reveal toggle, a type (`email`, `username`, `phone`, `any`), an optional domain, a limit (default 100, at most 1000) and the imported window. One password per run.
- Rows: login, type, number of sites, up to 5 domains, rows. A `partial` banner says the scan stopped at 100,000 matching rows and suggests narrowing with a domain; a 408 shows the same hint instead of rows.
- Each login row has **Find linked**, which switches to login mode with that login filled in and the site pre-set when the row has exactly one domain. Nothing runs until the owner presses the button. The lookup asks for the other kind of login: a username for an e-mail login, an e-mail address for any other.

**Pure logic in `lib/linked-input.ts`** (so it is unit-tested, as `lib/batch-input.ts` and `lib/site-counts-input.ts` are): parsing the pasted list, the chunking, the confidence filter, the CSV text, the request bodies. The page holds state and layout only.

### Not changed

The queries, the DDL, the import path, `PARSER_REVISION`. So no rehearsal of the import stack is due; the proof for stage 1 is the existing route and library tests plus the live probes (`LA_LIVE=1`) run once against the live table after the refactor.

## Stage 2: cluster expansion

**Behaviour (decided with the owner).**
- A candidate that qualifies gets an **Expand** button. One click runs one more hop and nests the answer under that candidate; a nested candidate can be expanded once more. The tree is two hops deep at most.
- **What qualifies:** high-confidence candidates. A toggle "include medium" widens it. Low is never followed. The reason: links chain, and a chain through a weak link (a common handle, a popular password) merges strangers, which is how the first cut of the method called 46 of 57 results "high".
- The page drops any login already in the tree (the root included), so a hop never repeats one and a cycle cannot form.
- The path is the nesting: each level shows its own confidence and evidence, so the owner can judge every link on the way, and removing a branch is closing it.

**How a hop runs.** A hop is one more `POST /api/lookup/associate` with the candidate as the login, so stage 2 is expected to need little or no server code. That is a hypothesis to prove first, not a fact:

1. **Measure before building** (cold runs on the live container, synthetic-by-construction probes as `login-association.live.test.ts` does): does an e-mail address used as the `login` of a hop return useful links, which `want` a hop should ask for (the lookup has no "any": three wants cost three lookups of a few seconds each), what the site hint from the parent's evidence adds, and how long a hop takes at its median and its worst.
2. **Set from the numbers:** which `want` the Expand button asks for (one, or a small selector), the depth limit (2 unless the numbers say 1) and how many qualifying candidates a node offers.
3. **If a hop needs server work** (a dedicated anchor on the parent's site, a hop budget), it gets its own tests, a live probe and, because it would change a query, the matching proof on a real ClickHouse before it ships.

## Build order

1. Branch `feat/linked-logins-page` (spec first, then stage 1).
2. Stage 1: shared functions with the v1 routes switched over (existing tests must pass unchanged), the two session routes with tests, `lib/linked-input.ts` with tests, the page, the sidebar entry, README and the `/docs` entry. Typecheck of the app, `scripts/` and `__tests__/`, test, lint and build (the CI gate), then a look at the built page on the isolated stack in `docker-compose.rehearsal.yml` (`next dev` cannot hydrate this app because of the CSP, so the check uses the built image), then merge.
3. Stage 2: the measurement note first (a file under `.scratch/linked-logins-page/`, with the numbers and no values), then the expansion, then the same gate.

## Decisions that are not obvious

- Separate page, not a third tab on Batch Lookup: Batch Lookup answers "which rows does this login or e-mail have", this page answers "which other logins are the same account"; the inputs, the result shape and the cost (seconds a login against milliseconds) differ, and `app/lookup/page.tsx` is already 412 lines.
- The shared functions take the query runner as an argument, as the library does, so the route tests keep using a fake and the live probe uses the real one.
- No server-side storage of runs or clusters: a cluster holds logins found from a password, and the app keeps passwords out of everything it stores.
