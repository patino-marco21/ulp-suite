# Site categories: every site on the Directory sorted into one of 21 categories — Design

Date: 2026-12-05
Status: **implemented**, then **the page redesigned the same day** (see "The page, redesigned" at the end, which replaces "The page" and "Routes" above where they differ). SQLite and the page; no ClickHouse change, so no rehearsal. Related: `2026-11-21-site-directory-design.md` (the page this extends), `2026-10-29-site-marks-design.md` (the host key and the chip pattern it shares).
The sites in this file are made up: the owner's lists and the seed stay on the owner's machine (`.scratch/`, which git ignores).

## Why

The Directory held 5,760 sites in one list: 2,100 with rows and 3,660 counted at none. Of the sites with rows, 1,770 were crypto and 330 were not (133 of those note-taking sites), and the two were mixed in one table by rows alone (note-taking apps beside exchanges beside mining pools). The ask: filters, or the equivalent, to categorise each entry.

The owner then said the sites with no rows "provide no value": the categories are made for the 2,100 sites that have rows, and the list now starts with those.

## What a category is

One of a fixed list of 21, in two groups (`lib/site-categories-input.ts`). A site has at most one; "not sorted yet" is no row. The list is in code and the column is text, so a new category is one entry and needs no migration; a stored value no longer in the list reads as "not sorted yet".

| Group | Categories |
|---|---|
| Crypto (12) | Exchanges & brokers · Chains, coins & DeFi · Wallets & custody · Mining & pools · Block explorers · Data, tax & trading tools · Crypto payments & on-ramps · NFTs, games & memes · Faucets, airdrops & earning · Gambling & betting · News, forums & learning · Crypto, unsorted |
| Not crypto (9) | Note-taking · Work & productivity · Email & big-tech accounts · Cloud storage & files · Banks, payments & brokers · Tax & personal finance · Developer & hosting · Social, media & reference · Other (not crypto) |

"Crypto, unsorted" is deliberate: in this data almost every site whose name says nothing is a crypto project, so the honest default for an unknown site is that pile, not "other". It is a work queue for the bulk sort below.

## How the first sort was made

Rules and hand-sorted lists, then read. Name patterns (`pool`, `wallet`, `scan`, `swap` and the like) and curated lists of brands placed the 2,100 sites with rows; the sites no rule could place were sorted by hand in two passes, and then the list of every category was read again and the misplaced sites moved (the first pass had put block explorers under payments, `mempool` under mining and a software review site under exchanges). 1,987 of the 2,100 are sorted (94.6%); 113 stay in "Crypto, unsorted". The sites with no rows are not sorted. The classifier and the result are the owner's data and live in `.scratch/site-categories/`; `scripts/seed-site-categories.ts` loads the result, never over a category already there.

## Storage

SQLite table `site_categories (host PK, category, source 'manual'|'seed', updated_by, updated_at)`, additive, in `lib/sqlite.ts`. Apart from `site_directory`, so removing a site from the directory (it comes back with its history reset) does not throw away the work of sorting it.

## The list

`GET /api/lookup/directory` takes two more parameters, `rows=with|none|all` (default `all`, as before; the page asks for `with`) and `category=all|none|group:crypto|group:not_crypto|<id>`. They run in SQLite with the search and the mark chip, so the endless list and the counts still work.

**Every chip shows what the list holds once it is chosen.** A chip's number is the count with every filter except its own family applied (a category chip counts under the search, rows and mark; a mark chip under the search, rows and category; a rows chip under the search, mark and category). A test chooses each chip and checks the list's total against the number the chip showed. The first page carries `total`, `marks`, `categories` and `rows_counts`.

## The page

- **A pill under each site's name** is its category and its menu: a native `<select>` (keyboard, phone and screen readers work), grouped as the filters are, tinted by group, with the word always on it. A change shows at once, rereads the chips and puts the old category back with a message if the save fails; the row stays where it is until the list is loaded again.
- **Chips above the list**: With rows / No rows / All (the page starts on "With rows"); All categories / Crypto / Not crypto / Not sorted yet; and under them the categories of the group chosen (every category that has a site when none is).
- **Sort the whole list**: when the list is narrowed by a search, a mark or a category, "Sort these N sites: Put them in…" puts every site of the list in a category (or takes the category off). It asks first, in a sentence with the number and the category. The server is sent the number the person was shown (`expect`) and changes nothing, answering 409, if the list is not that number any more. Searching a word and sorting the matches is how the unsorted pile is worked down. The rows filter alone is not a narrowing: one stray request cannot sort the whole directory.

## Routes

`PUT /api/lookup/categories {host, category|null}` and `POST /api/lookup/categories {category|null, query:{q,rows,mark,category}, expect}` (`app/api/lookup/categories/route.ts`; the one-site check and SQL in `lib/site-categories.ts`, the whole-list change in `lib/site-directory.ts`, which owns the list's filters). Session only, not on `/api/v1`, as the marks.

## Not done

- A category pill on the Site Counts page (the marks are there; the categories would need their own read, as the marks have `POST /api/lookup/marks`).
- Sorting a site automatically when it is first counted. A new site starts "not sorted yet" and is sorted by hand or in bulk.
- More than one category per site, and categories made in the page: the list is in code.

## The page, redesigned (2026-12-05, evening)

The first page was judged unacceptable by the owner, and on the page itself it was: four rows of chips (21 of them for the categories) pushed the list below the fold, the category was a tiny native select, and removing a site was a button inside the opened row. It is for a laptop or a bigger screen only (the owner said so), so there is no phone layout and the page is built for about 1280 to 1600 px.

- **Layout.** A permanent category list down the left (like folders: All sites, Not sorted yet, then Crypto and Not crypto with their categories, each with the number its chip promised). One toolbar line above the list: search, With rows / No rows / All, Mark, Sort. The list is the page.
- **Move.** A category is a button on each row that opens a menu of every category under its group, the current one ticked, "Not sorted yet (take the category off)" at the foot.
- **Remove.** A trash button at the end of every row, always visible. It asks first, in a dialog that names the site, says what is lost (its counts) and what is kept (its category and mark; it comes back, with its history reset, if it is counted again).
- **Select.** A checkbox on each row (Shift for a range) and one in the header. With sites selected the bar above the list becomes "N selected · Move to category · Remove · Clear selection", with "Select all N that match" when every loaded site is ticked and there are more. The bar is always there and always 56 px, and the toolbar is always one line, so nothing moves under the pointer when a site is ticked or a filter chosen (a first version put a second row under the toolbar and a taller bar over the list, and a run of two clicks landed on the wrong row; found by driving the page).
- **What narrows the list** is named in the bar as tags that each come off with a click, with Clear filters.
- **Sort.** The Sort menu lists every sort both ways (rows, on the site, on subdomains, subdomains, mark); the Rows and Mark headings still sort by click. The three subdomain numbers and the split are in the opened row, not in the list: with the app's menu and the category list beside it, a laptop leaves about 800 px for the list, and the columns did not fit (at 1600 px the site name was squeezed to nothing).
- **A bug no test saw:** the category button did not pass its ref and click on to the `<button>`, so the menu never opened. A test now checks the trigger's props land on the button.

Routes: `POST /api/lookup/categories` takes `{ category, hosts }` as well as `{ category, query, expect }`; `DELETE /api/lookup/directory` takes `{ host }`, `{ hosts }` or `{ query, expect }`. A list is at most 2,000 hosts; a query must narrow the list (the rows filter counts), so one request is never "everything"; `expect` answers 409 and changes nothing if the list is not the number shown. "No rows" + select all + Remove is the way to clear the sites with nothing in them.
