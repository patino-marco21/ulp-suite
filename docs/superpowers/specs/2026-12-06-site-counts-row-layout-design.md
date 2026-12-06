# Site Counts: the opened row laid out like the Directory's — Design

Date: 2026-12-06
Status: **implemented** (layout only: no query, no route, no stored data). Related: `2026-12-06-site-counts-paths-and-split-design.md` (what the row reads), `2026-12-05-site-categories-design.md` (the Directory's opened row, the layout this follows).
The sites in this file are made up.

## Why

The first version of the paths, the split and the category on the Site Counts page was appended under the row's existing body, so on a wide screen the subdomains ran full width on top, the category sat alone under them, and the paths and the split were a second pair below. The owner wanted the subdomains and the paths "right next to each other like they were" (the Directory's opened row), not stacked, and the split not floating on its own.

## The layout

Top to bottom, as in the Directory's opened row:

1. The note (or "Add a note").
2. The line of numbers ("63,271 on the site itself · 48,780 on 68 subdomains") with the **category** at its right end.
3. One two-column grid (from 1024 px): **Subdomains with the most rows** on the left, **Paths with the most rows** on the right. Both are lists of a row each (the name, its arrow, its rows at the right; the paths add their share), with the same row height, so the two read across. A site with no subdomains keeps the left column with "No subdomains.", so the paths do not move to the left.
4. The pasted lines of a site that stands for several.
5. **Logins by type** across the full width, with the line about an imported window under it when the count had one.

Below 1024 px the grid is one column (subdomains, then paths), as the Directory's is.

## How

`SiteRowBody` (`components/site-count-row.tsx`) takes two more slots next to `extra`: `meta` (at the end of the line of numbers) and `beside` (the second column of the grid). `SiteRowDetail` carries them; the page fills them from `siteCountParts` (`components/site-count-more.tsx`), which returns the category, the paths and the split as three nodes (and, while the record is read, could not be read or is gone, a block in the paths' place that says so). `Section`, `Quiet` and `WorkingNote` moved to `components/site-detail-parts.tsx` so the row and the Directory's detail share them without importing each other.

## Checked

In a browser at 1366 px and at 1850 px wide, on made-up sites: subdomains left and paths right, level at the top; the split full width under them; the category at the end of the numbers line.
