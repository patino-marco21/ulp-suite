# Linked Logins: more accurate, more insightful, more useful — Design

Date: 2026-11-26
Status: **approved by the owner on 2026-11-26 ("continue with all of this"); built on branch `feat/linked-logins-page` (library, overview and Credentials button, tests, README, in-app docs); the live comparison and the rehearsal are recorded at the end of this file; nothing is merged, the owner tests first.** The repository is public: this file holds method and numbers only; every login and password in it, in the tests and in the docs is made up (`alice.example`).
Related: `2026-11-24-linked-logins-page-design.md` (the page this improves), `2026-10-18-login-association-design.md` (the method and its confidence rules).

## Why (measured on the live table, 2026-11-26, read-only, counts only)

The method was validated on one list of 122 names and a few constructed pairs. Measured on 304 ordinary logins (e-mails looking for a username, usernames for an e-mail, no site given) from eight slices of the primary key:

- **The tiers are right where they speak and silent where they should not be.** Of the candidates linked by a password, 40 of 40 high and 15 of 17 medium share four or more letters with the handle they were found for; the same candidates paired with a login they were not found for share them 0.16% of the time (3 of 1,849). Of the **low** password links, 439 of 1,792 (24%) share them too: about one in four low links is a real pair that is labelled low, and 162 of the 304 logins (53%) have one. Today only 69 of 304 (23%) show a medium or high link at all. 97% of all candidates are low, so the useful ones sit in a list of noise.
- **A link tells you something new.** 53 of 84 medium-or-better links (63%) have a site the login lacks (median 1 more, up to 18).
- **A lookup is slow for a reason that can go.** Median 4.8 s (p90 5.5 s, worst 13.7 s, none hit the 40 s budget); 74% of it is the S1/S2 queries run one after another, which are independent. Together they would save a median 2.9 s.
- **Phones.** The page sends a phone as digits with an optional `+`; that finds the number for 118 of 120 sampled numbers, but the same number is also stored as `+digits`, `digits` and `00digits`, and looking up all of them adds 23% more rows (3,466 to 4,279; 31% of numbers). The sample is one slice, rich in one site: an estimate.
- Not worth building, with numbers: a single pass for every kind of login (2 of 48 logins gain a medium link in a kind Auto does not show), same-mailbox duplicates (0 of 48 lists), the hop tree (0 of 76), auto-anchoring a login that is on one site (the four links it made high shared no letters with the handle: too few to trust), password variants (no cheap way to measure).

## Accuracy

**Corroboration by handle.** A handle that shares letters with the login it is linked to is independent evidence: a real pair does it often, a coincidence almost never. It can confirm a link, never refute one (a person's user name and e-mail often differ), so it only ever raises.

- `sharedLetters(a, b)`: the longest run of four or more letters (a to z, case folded) found inside a letter word of both handles; a handle is the part before the `@`, and words are split at every character that is not a letter. Empty when there is none.
- A candidate is **corroborated** when it was linked by a password (S1 or S2), it shares letters with the login, and **none of the passwords that linked it contains those letters**. The guard is for a password built from the name: two strangers with the same name and the same name-based password would otherwise confirm each other.
- A corroborated candidate that was **low** becomes **medium**. High and medium stay as they are; a handle-only link (S3) is never corroborated, it matches by construction.
- The candidate carries `corroboration` (the shared letters) and its evidence says it: `the handle shares "alice" with the login`, and, when it was raised, `raised from low to medium by that`. Within a confidence level a corroborated candidate ranks first.
- No new query: S1 and S2 know the password they probe with, so the candidate remembers which passwords linked it.
- Fewer weak hints: the candidates that stay low are shown behind "N weaker hints" when there is a medium or high one; when there is none they are shown with a note that they are only weak hints. The legend says what raised a link.

## Insight

- **What a link adds.** For each medium or high candidate (at most five) the overview asks the counted route for its sites and says which ones the login does not have, with the count in the strip above the sections ("2 linked logins, 1 high, adds 4 sites"). It uses the sites the association already read for the login plus the top 20 of the counted group, so a login with more than 20 sites may be shown an extra site that it has; the text says "of its top sites".
- **Site marks on the sites.** The sites of the counted group and the added sites carry the site's mark (done, skip, to look at, with its note in the tooltip), read through `POST /api/lookup/marks`. Read-only: marks are edited where they are today.
- **Narrow to a site.** A button on a site row links the login by that one site: the association is run again with `site`, which is the validated way to a high link. The step shows the site as a chip with a way to drop it. The choice is the owner's: nothing is anchored automatically.
- **Linked identities and password reuse agree.** A login that both sections name carries its confidence in the reuse list. The two sections stay (reuse is grouped by password, which is the point of it), the repeated information is cross-referenced rather than merged.

## Useful

- **Faster.** The S1 and S2 passes of one login run together, at most four queries at a time (three logins already run at once). The answer is the same; the time is what changes. Proof: the new library against the old one on the live table, same answers.
- **From a credential to its overview.** The detail sheet of a credential on the Credentials page gets an Overview button that opens the same overview dialog as the Linked Logins page.
- **Phones.** A login that is seven to fifteen digits with an optional `+` is looked up as `+digits`, `digits`, `00digits` and as given, and the login's other forms are never offered as other logins. The query text changes only for such logins; every other login runs the same SQL as before. This changes a query, so it ends with the rehearsal.

## Proof and build order

1. S1/S2 together: unit test (the probes overlap, at most four, same answer), then the old and new library on the live table for the same logins, read-only: identical answers and the time.
2. Corroboration, hints, evidence, legend: unit tests with the fake runner (the rules, the guard, the ranking), the pure helper for the hints, then the same live sample again to see how many logins show a medium or better link and that no high or medium link changed.
3. Phones: unit tests for the forms and the SQL (non-phone logins unchanged byte for byte), then the rehearsal on the built image with made-up numbers stored in all four forms.
4. The overview and the Credentials button: pure helpers tested, typecheck, tests, lint.
5. README, this file's status, then the rehearsal of the candidate image, and a deploy to the local app with a rollback tag first. Merge stays the owner's call after their test.

## Not done on purpose

A single pass for every kind of login, mailbox canonicalisation, a hop tree, password variants, auto-anchoring, login monitors (monitors watch domains only, so that would be a new feature), and anything that adds a weaker signal: on ordinary data the table holds a strong link for only a part of the logins, and a weaker signal adds noise, not links.

## Result (built and measured, 2026-11-26)

Built as designed. Differences from the plan: the repeated information of the two inferred sections is cross-referenced (a sharer that is also linked carries its confidence) rather than merged into one list, because the reuse list is grouped by password, which is its point; a single pass for every kind of login, as above, was not built.

- **Accuracy.** The same 304 ordinary logins as the measurement above, on the new code: a login with a medium or high link went from 69 (23%) to 199 (65%); with a medium or high link made by a password, from 50 (16%) to 180 (59%). 473 links were raised from low to medium in 163 logins; 55 low password links that share letters were kept low by the guard (the letters are in the shared password). Of the password links that stay low 4% share letters with the login (an unrelated pair 0.2%), of the medium ones 100% (they were raised by it; the 17 that were medium before were 88%), of the high ones 100%, none of which changed.
- **The change only raises.** Four versions of the library on 96 logins (the old one twice, one with only the speed change, the current one): the old library differs from itself in 17 lookups (the candidate set of a capped query varies from run to run, a weak candidate swapped for another one); the speed-only version differs from it in 21, with no tier and 4 evidence texts changed among the candidates they share (the old one against itself: 0 and 2); the current code against the speed-only version raised 178 candidates in 62 lookups, every one low to medium with the evidence and the letters, and changed nothing else.
- **Speed.** A lookup took a median 3.5 s before and 2.2 s after in the first comparison (96 logins, the machine busy with other work); the earlier measurement put the S1 and S2 queries at 74% of a lookup's time.
- **Insight.** 415 of 557 medium or high links (75%) add at least one site of the link's top 20 sites (median 1, up to 20).
- **Phones, rehearsed.** `scripts/e2e-linked.ts` on the built candidate image, 20 of 20 checks: a number stored as `+digits`, `digits` and `00digits` is counted as one login (5 rows, 3 sites, 4 passwords) whichever form is typed, no form is offered as another login, an ordinary login is counted as before, ten logins in one request (three at a time, four probes each) are answered with no failed step, the corroboration and its guard behave as in the unit tests, and the mark of a site is readable.
- **The page, driven in the browser** on the rehearsal stack: the strip says "adds 1 site", the added site carries its mark, "Link by this site" re-runs the search with the chip and a way to drop it, the weak hints sit behind "Show 4 weaker hints", "handle matches" shows on the raised link, and the Overview button of a credential's detail sheet opens the same overview.
- **What is left.** The weak candidates of a lookup are not reproducible (a capped query reads its groups in an order that varies): it affects about one lookup in five and never a medium or high link; sorting those queries would change their plans and is not done.
