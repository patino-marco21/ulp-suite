# Site paths: the paths with the most rows of a site, in the Site Directory — Design

Date: 2026-12-05
Status: **implemented** (a read-only ClickHouse query and a few SQLite columns; no DDL on the credentials table). Related: `2026-11-21-site-directory-design.md` (the page, and the split by login type this follows), `2026-10-26-site-counts-design.md` (why a suffix match needs the reversed-domain key; "a path in an entry is ignored").
The sites in this file are made up: the owner's lists stay on the owner's machine.

## Why

A site's count says how many rows it has and the subdomains with the most rows, but not which pages the logins are for. The owner asked for "the paths with the most rows", the way the subdomains with the most rows already work. The counts design had left it out on purpose: a path is not stored, so counting by path is a different, heavier query than counting by host.

## What a path is

The credentials table stores each row's full `url` and no path column (and has no room to add one cheaply: a materialised column would rewrite over three billion rows). So the path is cut out of `url` at query time, for the same rows as the site's count: the host and every subdomain, found by the reversed-domain key.

A row is reduced to `host/path`: the scheme, a leading `www.`, the query string, the fragment and a trailing slash are dropped, and it is lower-cased. So `https://www.corp.example/Login/?next=/a#x` and `http://corp.example/login` are one row. The host is kept, so a path on a subdomain reads `app.corp.example/signin`.

Two kinds of row are counted apart and never listed:

- **No path:** the url is the host alone. In three sites measured this was 91%, 43% and 99.9% of the rows, so the list ranks only the rows that have a path and says how many have none.
- **Left out:** a url that carries what is not an address: a doubled slash after the host (`host//host2`), `/:` or `/*` after the host, or a user name before the host. These are the stored tails of passwords and of lines that were not split (see the leading-colon and password-tail defects in the parser notes); showing them would show pieces of passwords. They are counted ("N left out") and never shown.

## The query

One read, in the shape of the split by login type (`lib/site-directory-breakdown.ts`): the reversed-domain ranges in `PREWHERE`, then the url is read only for the granules they leave. An inner query makes `host/path`; the next names the no-path and left-out rows with two keys that have no `/` (a real path always has one); the group is ordered so those two keys come first and then the paths, most rows first; `LIMIT 12` returns both markers and ten paths; `sum(count()) OVER ()` gives the site's total so the rows with a path are total minus the two. `max_execution_time = 20` with `timeout_overflow_mode = 'throw'` and `max_memory_usage = 3 GB` make a site that is too broad an error, which the page shows as "too broad to read the paths in the time allowed".

### Measured (2026-12-05, the live table, read-only, 8 threads, query cache off, the operating system's cache not dropped)

| Site rows | Time | Read | Memory |
|---|---|---|---|
| 1,496 | 0.20 s | 13.4 M rows, 396 MiB | 103 MiB |
| 20,017 | 0.16 s | 4.1 M rows, 119 MiB | 44 MiB |
| 212,541 | 0.24 s | 12.1 M rows, 376 MiB | 110 MiB |
| 1,901,322 | 0.48 s | 28.3 M rows, 839 MiB | 116 MiB |
| 23,801,533 | 6.3 s | 316.9 M rows, 10.4 GiB | 150 MiB |
| 110,012,120 | 11.3 s | 496.3 M rows, 13.9 GiB | 149 MiB |

The row total the query returns equals the site's count exactly on the three sites it was compared on (212,541, 1,901,322 and 23,801,533 rows), so it reads the same rows as the count. A cold read will be slower than these; the biggest site in the directory has about 132 M rows, so the largest sites may answer "too broad".

### Proof on a real ClickHouse

`scripts/e2e-site-paths.ts` runs the query the app sends through `clickhouse-local` in the ClickHouse container, on a table made up for it (so it reads and writes nothing of the live data), and checks 7 things with known answers: the host and its subdomains and nothing else (a name that only ends like the site, and a name that only starts like it, are not under it), `www.`, query string, fragment, trailing slash and case folded into one path, rows with no path counted apart, the rows to leave out left out and counted, the order and the total, and a site with no rows. All pass on ClickHouse 26.3.17.4.

## Storage and routes

SQLite, five columns on `site_directory`: `paths` (the top ten as JSON), `paths_with`, `paths_none`, `paths_junk` and `paths_at`. They are added to a directory made before them (idempotent `ALTER`). A removed site loses them with the rest of its row.

`POST /api/lookup/directory/paths` body `{ host }` answers `{ success, site }` (504 too broad, 503 while the reversed-domain key is being rebuilt, 404 not in the directory). It shares the split's limit of two heavy reads at once in the app (`heavyQueryLimiter`): a closed connection does not stop a ClickHouse query, so a quick run of clicks on broad sites would otherwise pile up reads of 14 GiB each.

## The page

In an opened row, under "Subdomains with the most rows" and above "Logins by type": **Paths with the most rows**, ten of them, each with its rows and its share of the rows that have a path, each with the little arrow that opens that page in another tab (see "The arrow" below). Under the list: "N rows with a path · N with the host only · N left out (not an address). Read 3 days ago." and a **Refresh** button; a sentence "Read over N rows; the site has M now." when the table has moved on. A site with no paths says "No paths: every row is the bare host."; a site with no rows says so and reads nothing.

The click is the demand: opening a row that has none reads them (together with the split), and Recount and Refresh read them again. There is no automatic refresh: each read is gigabytes on a broad site, and the split's refresh after every batch is cost enough.

## Not done

- A **folders** view (everything under `/applications` as one line), which would merge locale variants of a page. It needs a second grouping over the same rows.
- An automatic refresh of the stored paths after an import.
- Paths on the Site Counts page: **done 2026-12-06** (`2026-12-06-site-counts-paths-and-split-design.md`): counted sites are kept in the directory, and the paths are read when a row is opened, never for the whole count.

## The arrow

Added the same night, at the owner's request: every site, path and URL shown as data has the little arrow that opens it in another tab. This replaces the earlier rule that an arrow opened a site's front page only and never a path.

- A **site name** (or a domain) still opens its front page, `https://host/`.
- A **path or a URL** opens that page. The link is never copied from the text: `pageUrl` (`lib/site-url.ts`) reads the scheme and replaces it with https (a script, a data URL or a file is refused), requires a plain host (no login before it, no port, no space), keeps the path, **drops the query string and the fragment**, percent-encodes what is not ASCII, and gives **no arrow** for a path that is not an ordinary path: a doubled slash, a star after a slash, a space or control character, a backslash, or **a colon anywhere** (a credential line is `url:login:password`, so a colon in a path may be the start of a login; a real path with a colon loses its arrow, which costs a link where the other way costs a password sent to a site). Text over 2,048 characters, or a path over 1,024, gets none either.
- The link opens in a new tab with `rel="noopener noreferrer"` and no referrer, and its click never opens the row or dialog it sits in.
- Where: the paths of an opened Directory row; the lines pasted for a merged site on Site Counts; the URL and the domain of a row in the Credentials table, the domain in Lookup results, the URL and domain of the monitor matches, and the domain of a breach (list and page). Site names and subdomains already had it.
