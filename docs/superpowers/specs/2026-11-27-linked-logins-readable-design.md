# Linked Logins: readable, answer first

Status: built on `feat/linked-logins-page`, deployed locally for the owner to test. Nothing merged.

## What was wrong (read off the page, not guessed)

- The answer was two screens down. A login on one site showed a full screen of counts ("1 row on 1 site", a five-tile strip, two tables) before the linked
  logins, which are what the page is for.
- Every line was 10 to 11 px, headings were small capitals, and each linked login carried four lines of grey text (the numbers, the reason, the evidence, the
  aliases) that said partly the same thing.
- "High", "medium" and "low" were explained by a 60-word paragraph under the list, in the words of the algorithm.
- The passwords a login uses and the other logins that share them were two sections far apart. The same linked login was drawn by two copies of the same markup.
- Deep in a click-through, the only way back was one "Back to" button: the path taken was not shown.

## The design

One rule: say the answer first, in words, and keep the facts and the guesses visibly apart.

1. **Three answer tiles at the top of an overview, and they are the tabs.** `Linked logins` (a guess: dashed border), `Sites` and `Passwords` (counted: solid).
   Each tile has a number, a unit and one plain line (`1 high, 1 medium, 3 low`). The page opens on Linked logins, and on Sites when nothing is linked.
2. **Linked logins in three groups with a meaning each**: Likely the same person (high), Possibly the same person (medium), Weak hints (low, folded when something
   stronger is listed, as before). The meaning is one plain sentence under the group heading, so the paragraph under the list is gone. It stays on the empty page
   and behind a "How sure?" button.
3. **One linked-login card** for the overview, a list row and the lookups: the level as a word and a three-step meter (not colour alone), the login, one plain
   sentence of why, the numbers as small chips (passwords, sites, logins that use it), the other spellings, the sites it adds, and the technical evidence behind a
   "Details" button.
4. **Passwords and who shares them in one place**: a card per password with its sites and rows, and under it the other logins that use it, each with its level.
5. **A breadcrumb** (`alice › larry.big › corr.example`) beside Back, every crumb pressable.
6. **Type**: nothing under 12 px in running text, 13 px in tables, headings in sentence case.
7. **The empty page** says it in three steps, one card per kind of input, and the three levels.

Not changed: what is looked up, every number, every route, every click-through of the "everything opens" design (docs/superpowers/specs/2026-11-26-linked-logins-everything-opens-design.md).
No query, no DDL and no route changed, so there is no ClickHouse proof to redo; the existing rehearsal still has to pass on the built image.
