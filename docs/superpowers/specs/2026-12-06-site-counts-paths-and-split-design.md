# Site Counts: the paths, the split and the category of an opened row — Design

Date: 2026-12-06
Status: **implemented** (no query, no DDL and no new route: the page reuses what the Site Directory built). Related: `2026-12-05-site-paths-design.md` (the paths; its "Not done" list had this page), `2026-11-21-site-directory-design.md` (the split by login type), `2026-12-05-site-categories-design.md` (the category).
The sites in this file are made up: the owner's lists stay on the owner's machine.

## Why

The Site Directory's opened row shows more than the Site Counts row: the paths with the most rows, the split of the logins by type and the site's category. The owner asked for them on the Site Counts page too. The paths design had left the page out because "its rows are not stored, and a count of 100 sites would then read every site's urls". Both halves of that no longer hold: counting a site puts it in the directory (`recordSites`, lib/site-directory.ts), which keeps its paths and its split, and nothing is read for a count: a read is the click on a row.

## What an opened row shows

A row with rows now shows (the layout is in `2026-12-06-site-counts-row-layout-design.md`: the paths beside the subdomains, the split across the width under them, the category at the end of the line of numbers):

- **Category:** the site's category as the button that opens the menu to move it (the same menu as the directory). A site with none says "Add a category".
- **Paths with the most rows:** the block of the directory (ten paths, each with its rows, its share and the arrow that opens it; how many rows have a path, have the host only, were left out; when they were read; Refresh; Try again).
- **Logins by type:** the block of the directory (the bar, the legend, when it was worked out; Try again).

Both blocks are one component each (`PathsSection`, `SplitSection` in `components/site-directory-detail.tsx`), used by the directory's opened row and by this page, so they cannot drift apart. A row whose count is 0, or has an error, does not open (as before): there is nothing to read.

## How a row gets them

Opening a row (`useSiteExtras`, `hooks/use-site-extras.ts`) first reads the kept record of the one host (`GET /api/lookup/directory?host=`, a read of SQLite, a few ms), then works out only what the record has none of, through the routes the directory uses (`POST /api/lookup/directory/paths` and `/breakdown`), which share the limit of two heavy reads at once. So:

- A site opened before, on either page, shows its paths and split at once, and both pages show the same numbers.
- A site never opened reads its paths (0.2 s to 11 s, measured in the paths design: 2 M rows 0.5 s, 24 M rows 6 s, 110 M rows 11 s) and its split (about 0.1 s) together, and says "Reading the paths…" while it does.
- A read that fails (too broad for 20 s, or the reversed-domain key being rebuilt) says why in the row with Try again, and the next opening tries again, as in the directory.
- A site that was removed from the directory after it was counted says "no longer in the Site Directory… Count it again": a count puts it back.
- A category moves at once and goes back, with a message, if it was not saved.

What it does not do: read anything before a row is opened. Counting 800 sites reads no paths.

## The imported window

The page can count "only imported in a window". The paths and the split are over all of the site's rows, as the directory keeps them (a count with a window adds the site and never overwrites the kept numbers, for the same reason). A row of a windowed count therefore says "The paths and the split cover all of the site's rows, not only the ones imported in the window." The page remembers whether the rows on screen were counted over a window at the time of the count, not at the time of the look. A read limited to the window would need its own query and could not be kept; it is not built.

## Not done

- A column or a bar for the split in the row itself, or the top path as a column: each would read every counted site's rows before any click.
- Paths or the split in the CSV, for the same reason.
- Paths and split limited to the imported window.
