# The mark editor: easier to find, saves by itself, says so — Design

Date: 2026-12-06
Status: **implemented** (client only: no route, no DDL; the marks store answers whether a save worked). Related: `2026-10-29-site-marks-design.md` (the marks), `2026-11-21-mark-display-and-open-link-design.md` (the pill, the note under the name, the edge).
The sites in this file are made up: the owner's lists stay on the owner's machine.

## Why

The owner found the mark "too inaccessible and flaky". Using it in a browser showed why:

- **Hidden:** a site with no mark had a pill at 0% opacity until the row was hovered, so a column of unmarked rows looked empty and there was nothing to find or click.
- **Esc saved:** Esc, a click away and Close all saved the note without a word, and the menu said "Saved when this closes. Ctrl+Enter closes it."; no one could tell whether a note was kept, or whether a failed save had been put back.
- **Two visits for a status and a note:** pressing a status closed the menu, so a comment after a status was a second trip (the note had to be typed first for the two to go together).
- **Focus on "No mark":** the first focus landed on the "No mark" button with a red focus ring that read as an error, and the caret was not in the note.
- **A note could not be clicked:** the note shown under a site's name was text; changing it meant finding the pill again. The opened row showed the note and offered no way to add or change one.
- **Jumps and small print:** the row grew when a note was added (unavoidable), and the menu's help text was 10 px.

## What it does now

- **The pill is always there.** A site with no status shows a dashed "Mark" pill at 70%, full on the row's hover, on focus and while its menu is open (a note alone is not a status: the chips count that site as "No mark", so its pill says "Mark" too). The pill is 28 px high.
- **The menu stays open for the note.** Three status buttons in a row (Done, Skip, To look at); a press saves the status and leaves the menu open; the one that is on, pressed again, takes the mark off (a line says so). "No mark" is gone as a button.
- **The caret is in the note** when the menu opens, after what is written.
- **It saves by itself and says so.** A note is saved a second after the last key, when the menu closes (Esc, a click away, Close, Ctrl+Enter) and when its row is taken away; a note typed with a status press goes in the status's own request; nothing is sent if the note did not change (after the trim). The line under the note reads "Saved as you type", "Saving…", "Saved" or "Not saved" with Try again, which sends the same change again. A failed save also puts the row back and shows the toast it showed before.
- **The note under a name is a button** that opens the editor on the note (one line in the Directory, two in Site Counts), and an opened row has "Edit note" or "Add a note" in both pages.
- **Readable:** nothing in the menu is under 11 px; the note is 14 px; Close is an outline button, not the page's red.

## How

`SiteMarkEditor` (`components/site-mark-cell.tsx`) is a popover around any one trigger: the pill, the note line, a button in an opened row. The pill (`SiteMarkCell`), `SiteNoteLine` and `MarkNoteAction` are its three triggers. The timing of the note box is `createMarkDraft` (`lib/site-mark-draft.ts`), plain TypeScript tested with fake timers: `edit`, `flush`, `take` (the note for a status request) and `open`. The store's `change(host, patch)` now answers `true` when the server stored it and `false` when it did not (or the marks are not loaded), which the menu's line reads; the pages pass it through. The store itself, the routes and the stored shape are as they were.

## Checked

In a browser, on made-up sites at 1366 px: the pill on every unmarked row; a status pressed with the menu staying open and "Saved"; a note typed and saved on its own while the row's note line updated; Esc and reopening from the note line; the status taken off by pressing it again; an open and close with no change sent no request; the opened row's Edit note; the same on Site Counts, where a click on the note line opened the editor without opening the row; a failing save showed "Not saved", the toast and the old state, and Try again saved it.

## Not done

- A keyboard shortcut to mark the row under the cursor without the mouse.
- Marking several sites at once (the Directory's selection bar has Move and Remove only).
- A note longer than 500 characters, or several notes by several people: a mark is still one status and one note per site.
