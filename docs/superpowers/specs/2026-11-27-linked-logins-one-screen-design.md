# Linked Logins: one screen per login

Status: built on `feat/linked-logins-page`, deployed locally for the owner to test. Nothing merged. It replaces the drill-down part of
docs/superpowers/specs/2026-11-26-linked-logins-everything-opens-design.md (everything still opens; where it opens changed) and goes on from
docs/superpowers/specs/2026-11-27-linked-logins-readable-design.md.

## What was wrong (counted from the code and the rendered page)

Six kinds of screen could sit on top of each other: the page; the overview in the page (one login); the same overview in a popup (a list row or a password's
login); a site view; a password view; a rows view; and another login's overview with its own views on top, to any depth. A path such as list, popup, tab, site
view, password view, another login, popup again was possible and looked like nothing else on the page. Going Back to a login asked the three slow questions again.
Two buttons on a password row (Overview and Find linked) did nearly the same.

## The rule

**One screen per login. Everything else opens where it is pressed. Nothing on the page is a popup.**

- A list row, a candidate, a password's login or a sharer opens that login's screen *in place of the results*. Back returns to the results, which were only hidden:
  the same rows are open and the list is scrolled to where it was. A trail of logins (Back and a breadcrumb) is the only stack, and a login already seen comes
  back at once (what was asked is kept for the life of the screen).
- A site of the login opens under its row in the Sites tab (what the table holds on it, the login's rows, the linked logins that are on it too). A site chip
  anywhere on the login's screen goes to that row. The Rows, First and Last imported numbers open every stored row above the table.
- A password of the login opens under its card (what the table holds on it, where the login uses it); who else uses it is listed under every card without a press.
- A site chip on a linked login, on a list row or on a password's login opens that login's rows on the site under the chip, and closes the same way.
- One action per password row: Overview, looked up for the other kind of login and pinned to the site when the login has only one (what Find linked did).

Kept: the overview card for the Credentials page (it opens from another page, so it has to sit over it), the "How sure?" tip, the Options section.
Not changed: what is looked up, every number, every route; the three tiles and the groups of the readable design.
