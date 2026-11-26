# Linked Logins: everything opens the data behind it — Design

Status: built 2026-11-26, unmerged (branch `feat/linked-logins-page`). Asked for by the owner: every site, row and count on the page should open the actual data behind it, so nothing has to be researched again on the Credentials page.

## What was missing

The overview counted (rows, sites, passwords) and inferred (linked logins, reuse), but a site, a password or a count was text. The stored rows themselves (the page, the login as typed, the password, when and from where it was imported) could only be read on the Credentials page.

## What a click opens

One new read, `POST /api/lookup/rows` (`lib/login-rows.ts`): the stored rows of one login, optionally on one site and with one password, newest first. The scan is bounded (2,000 rows read, then sorted, 200 shown at most), so a very common handle costs what a rare one does and the answer says `partial`. A phone number is read in every form it is stored in. A password is read from the body only.

The views are steps on the overview's trail (`lib/linked-detail.ts`, `components/linked-detail.tsx`), so Back returns to where the click came from and a click inside a view goes one level deeper:

| Pressed | Opens |
|---|---|
| A site (the sites table, a password's "seen on", a linked login's "also on", "known from", a top site) | The site: what the table holds on it (rows on the host and on subdomains, from the site counts), its mark, an arrow to open it, the login's rows there, the linked logins that have rows there too, and "Link by this site" |
| A password (the passwords table, a row's password, the reuse header) | Who uses it: the counted summary, where this login uses it (rows), and every other login that uses it with its sites |
| Rows, First imported, Last imported | Every stored row of the login, newest first |
| Sites, Passwords | Scrolls to that table |
| A linked login (the whole row), a reuse sharer, a password-result row | That login's overview |
| A site of a list row's "known from", a site of a password result row | The overview of that login on top of which the site (or the login's rows there) opens |
| A top site of a password summary | The same password looked up on that site only |

Every row that opens something is a button (Enter and Space work); the buttons inside it (copy, Open, Link by this site, the arrow that opens the site) keep their own click.

## Proof

Unit tests for the SQL and the answer (`__tests__/login-rows.test.ts`) and for the step helpers; the rehearsal (`scripts/e2e-linked.ts`, 4d) runs the route on a real ClickHouse (newest first, narrowed by site and by password, limited, phone forms, a wrong site 400, no session 401); the page was driven in a browser on the isolated stack with made-up data.

## Not done

Editing a site's mark from here (marks stay on the Site Counts page, shown read-only), and an export of the rows.
