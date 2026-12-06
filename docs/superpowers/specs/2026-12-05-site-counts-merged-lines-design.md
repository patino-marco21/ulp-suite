# Site counts: pasted lines that count to one host are one row — Design

Date: 2026-12-05
Status: **implemented** (page only; no query, DDL or import change, so no rehearsal). Related: `2026-10-26-site-counts-design.md` (the counts: a path in an entry is ignored), `2026-10-29-site-marks-design.md` (marks are kept per host).

## Why

The counts ignore a path, so every pasted line that has the same host is counted as that host and gets the same four numbers. A pasted list of 877 lines had 53 lines of one host and 15 of another: 75 of its first 83 lines repeated four hosts, each repeating the same numbers. The table was long, the badges ("877 counted, 686 with rows, 191 with none") counted lines, not sites, and a mark set on a host showed on every one of its lines.

The total "rows in all" was already right: the page kept one number per host (a total that added every line would have been 53 times too big for that host alone).

## What changed

`mergeSiteRows` (`lib/site-counts-input.ts`) turns the answered lines into one row per host:

- A host pasted on more than one line is one row, named by the host, with `lines` (the pasted lines, in the order pasted). A host pasted once keeps its line as its name and reads as before (`counted as ...` under it).
- An entry that is not a site has no host and stays its own row.
- When the lines of a host were counted in different requests and one of them failed (the time limit), the row takes the line that has a number: a number is never replaced by a gap.
- The rows given are not changed.

The page works on those rows everywhere it used the lines: the table, the sort, the mark chips ("Showing X of Y"), the badges, the totals. Next to the total it says how many lines the sites came from ("from 877 pasted lines") when the two differ. The progress bar still counts lines, because that is what is sent.

A merged row says "N pasted lines" where a single line says what it was counted as, and it opens (even with no rows) to a "Pasted as (N lines)" list, scrollable from 12 rem. The row component is shared with the Site Directory, which passes no lines and is unchanged.

The CSV has one line per site and a new last column `pasted`: the lines joined by `; ` when the site has more than one, empty otherwise. A reader that goes by column name is not affected; one that goes by position still finds the old eight first.

## Not done, on purpose

Counting the rows of each pasted path (a substring test on the URL column over every row of the site) is a different query, noted as "not asked for" in the counts design. The choice was one row per site.
