# Site tags: any number of tags on a Directory site, from the tool catalogue and the early-crypto lists — Design

Date: 2026-12-14
Status: **implemented**. SQLite and the page; no ClickHouse change, so no rehearsal. Related: `2026-12-05-site-categories-design.md` (the one-per-site list this sits beside, and the filter machinery it extends), `2026-11-21-site-directory-design.md` (the page).
The sites in this file are made up: the owner's lists, the sources and the seed stay on the owner's machine (`.scratch/`, which git ignores).

## Why

A site has one category, and the owner's two lists say several things about a site at once: a tax tool, in the 2010-11 lists, closed after a hack, used by wealthy holders for OTC trades. A category cannot hold that, and the catalogue showed it: 26 of its 73 tool sites sat in the wrong category (DeFi, Note-taking, "Crypto, unsorted"), because "Tools, data & tax" is one bucket for eight kinds of tool.

## What a tag is

One of a fixed list of 34 in five groups (`lib/site-tags-input.ts`). A site has any number of them. The list is in code and the column is text, so a new tag is one entry and needs no migration; a stored value no longer in the list is not shown. The group headings say where the claims come from, because a tag must not read as fact the list cannot back (a year is the year a list first names a site, not a verified launch).

| Group | Tags | Evidence |
|---|---|---|
| What it is (8) | tax tool, portfolio and analytics, accounting and ledgers, payments and payroll, tax infrastructure, data and research, audit and attestation, data import | the owner's tool catalogue |
| Early-crypto lists (7) | listed before 2008, 2008-09, 2010-11, 2012-13, 2014-16, 2017, year unknown | the earliest of: the Historical Exchange Index launch year, a year-headed list, a dated directory version, the 2011 mining directories |
| Status (3) | operating, closed, renamed or acquired | the Historical Exchange Index (active and limited = operating, dead and inactive = closed, acquired, rebranded and merged = renamed or acquired); the Bitcoin Wiki lists of defunct sites add "closed" (the index wins a conflict) |
| Failure (1) | hacked or collapsed | the Historical Exchange Index (hack or insolvency) only |
| Wealthy-holder use (15) | OTC and large trades, wallets and custody, early securities, investor and finance sites, trackers and market data, funds and investors, lending against holdings, private banks and wealth, luxury and precious metals, trading venues, mining and accumulation, coins and token projects, payments and spending, forums, news and learning, games and collectibles | the owner's lists of sites wealthy holders used; the Historical Exchange Index (OTC, institutional); web lists of OTC desks, prime brokers, custodians, funds, lenders, trackers, private banks, luxury and metals dealers; the 2010-13 exchange-volume dataset (the busiest early venues); the directory's own precious-metals page |

## How the seed was made

Every source the history file cites was fetched (188 public pages, 173 of them reachable, 75 MB), then the hubs among them were followed one level (280 more pages, the official-site links of 1,164 wiki pages through the wiki APIs), and the index's three public datasets were read (1,077 exchange records). Across everything 8,299 distinct hosts were found; 1,606 are in the directory (999 with rows) and 1,449 of those carry evidence for a tag. The 157 others are mentions in news pages with no date or status, and are not tagged. 6,151 found hosts are not in the directory; they would have to be counted first. 1,513 sites get at least one tag (939 with rows): 1,234 one, 232 two, 47 three or more. A news page naming a site is not evidence of its era, so only sources that carry a date, a status or a list the owner compiled for the purpose were used.

## The sites the sources named were added

6,561 hosts found in the sources were not in the directory. 6,323 were real sites (CDN, ad-network and tracker names, CSS and JavaScript tokens that the text extraction mistook for hosts, and hash-like names were dropped); 751 of those were subdomains of sites that are not crypto (`travel.<big site>`), which are page-text noise, and were left out; 5,572 were added with no numbers, so the refresh counted them on its next tick (every one counted, no errors). They hold 214 million rows in 2,887 sites. Each got a category: the one the crypto directory itself gave it where it listed the site (181), the exchange registry's type (cex is "Exchanges & brokers", dex "Chains, coins & DeFi"), the existing rules and lists, and for what no rule placed, "Crypto, unsorted" when the name or the source says crypto and "Other (not crypto)" when neither does. The sites with 1,000 or more rows, and then those with 100 to 999, were read by hand and corrected (695 categories moved; news, reference and developer sites out of "Other", Stack Exchange sites by subject, crypto sites with plain names out of the rules' mistakes) and 33 junk hosts (`co.uk`, escaped-slash fragments) were removed. 966 of the new sites carry tags. The directory is now 11,624 sites, 5,175 with rows, none without a category.

## Finding more wealthy-holder sites (2026-12-14)

The owner's wealthy-holder questions were turns 4 to 11 of the history file, but only their labelled sub-sections had been tagged (172 sites). The whole of those lists (1,094 hosts, 862 of them with no more specific type) became "listed as used (other)"; the Historical Exchange Index's own text gave 41 OTC and 37 institutional exchanges; 52 list and comparison pages found by web search (OTC desks, custodians, prime brokers, fund and VC lists, whale trackers, private banks, lenders, luxury and metals) gave firms in each kind, checked to resolve before being added; the early exchange-volume dataset gave the 18 busiest venues of 2010-13. Five tags were added for what these found (funds and investors, lending against holdings, private banks and wealth, luxury and precious metals, listed as used). 1,408 sites now carry a wealthy-holder tag (989 with rows, holding about 100 million rows); 151 of them were added to the directory first and counted by the refresh. Every added site's page title was checked against the firm it was meant to be: 12 domains supplied from memory turned out to be other companies or parked pages (a band, a film studio, a domain for sale) and were removed, and two correct ones were added instead. A second round of searches yielded only ten new relevant firms, so the web-list route is close to exhausted; what is left is firms no list names. A tag in this group says a list or a source names the site, not that a particular wealthy holder used it.

## Splitting the catch-all (2026-12-14)

The first pass put 862 sites in "listed as used (other)": every host of the owner's wealthy-holder lists that no sub-section or other source typed. That was too many to mean anything. Each was read and given the tag for how a wealthy holder would use it: trading venues (270), mining and accumulation (157, with the faucets), coins and token projects (111), forums, news and learning (83), wallets and custody (65), trackers and market data (63), payments and spending (38), games and collectibles (10); exceptions went to the specific tags (OTC and large trades: the institutional and derivatives venues among the exchanges; lending: the P2P lenders; funds, early securities, luxury and metals, private banks). 27 obscure sites no reading could place stayed in "listed as used (other)" for the moment (and 2 with no wealth fit lost the tag); the next pass removed them and the tag. The two labels that were too narrow were renamed (custody includes wallets; trackers include explorers and market data).

## Only what is relevant (2026-12-14)

The owner's lists included a section of "non-crypto destinations", and the first seeds tagged all of it as wealthy-holder use: Discord, Twitter, LinkedIn, GitHub, Reddit, Slack, Skype, Quora, Telegram and the like, which have nothing to do with how a wealthy holder uses a site. They, the mainstream news and tech media (Reuters, FT, Bloomberg, WSJ, CNBC, Forbes, Wired, TechCrunch and others), the Internet Archive, event platforms and the consumer shopping, gift-card and travel sites were taken out of the group (45 sites keep their category and their other tags, and lose only the wealthy-holder tag). Real finance and investing items were moved to the tag that fits: the e-currency payment rails to spending, the venture firms to funds, a charting site to trackers, crypto events to forums and news. What stays in the general tag is only investor and finance sites (angel networks, investor data, the SEC, the exchanges and investor research), and its name now says so: "Investor & finance sites".

## A second look at what was left (2026-12-14)

Every tag of the group was read again against one standard: does the site have a plausible role in how a wealthy holder holds, trades, moves, lends, invests in, tracks or spends value, or does it serve wealthy or institutional clients? 201 sites had none and lost the tag (they keep their category and their other tags): casual, mobile and SMS wallets and wallet infrastructure (45, from "wallets and custody"); faucets, micro-earning sites, mining calculators and desktop mining software (37, from "mining"); national Bitcoin associations and embassies, event sites, wikis, podcasts, blogs, directories, tip bots and content platforms (54, from "forums, news and learning"); ICO calendars and ratings, a developer IDE, a mining calculator and non-crypto data sites (22, from "trackers"); the 27 unplaceable sites of "listed as used (other)", which is gone as a tag; tipping services, game platforms, developer and audit tools with a token only in name, ATM and kiosk makers, and a mining company that was not the Cumberland desk. What stays is the venues, custodians, wallets that hold large sums (hardware, multisig, paper, hosted wallets that were large), funds, lenders, private banks, luxury and metals, market data and on-chain intelligence, coins, and the major forums and news. 1,160 sites are now in the group.

## Storage

SQLite table `site_tags (host, tag, source 'manual'|'seed', updated_by, updated_at)`, primary key `(host, tag)`, an index on `(tag, host)`, additive, in `lib/sqlite.ts`. Apart from `site_directory`, so removing a site (it comes back with its history reset) does not throw away its tags.

## The list

`GET /api/lookup/directory` takes `tags=a,b` (comma-separated; unknown ones ignored): the sites that satisfy ALL of them, one `EXISTS` each, as a fifth facet beside search, rows, mark and category. An item is a tag id (the site has it) or `group:<id>` (the site has at least one tag of that group, like the category list's `group:crypto`), so "any wealthy-holder tag" and "Closed" together give the closed sites that wealthy holders used. The first page carries `tag_counts` (for each tag, how many sites of the list have it) and `tag_group_counts` (for each group, how many have at least one of its tags; a site with two counts once). The list already holds the tags chosen, so choosing one more gives exactly the number the menu showed, and a tag already chosen shows the list's own total. The category, mark and rows chips count under the tags chosen too. A test chooses every tag under five different lists and checks the list's total against the number shown. Each site of a page carries `tags`, read for the whole page in one query.

## The page (a laptop; no phone layouts)

- **A Tags button** in the toolbar, beside Mark, with the number of choices made. It opens a menu of the five groups in two columns, each group's heading a button of its own: clicking "Wealthy-holder use" shows every site that has any tag of that group (its number beside it), and the tags under it narrow that further (what it is and wealthy-holder use on the left, the early-crypto lists, status and failure on the right), every tag with its number; the menu stays open while tags are chosen.
- **Chips on a row**, under the site's name: two, what is scanned for first (a failure, a status, then what it is, who used it, when), then "+N". Every tag is in the title. A chip has the dot of its group and its name; closed and renamed have their own colours; the name is always there.
- **The opened row** has a Tags line: each tag with an x that takes it off, and "Add" opening the menu of the tags the site does not have.
- **The selection bar** has Tag, a menu with Add and Take off, which applies one tag to the ticked sites (or to the whole list if "select all that match" was chosen, with `expect` as for a move).
- The tags chosen are named in the bar above the list and each comes off with a click; "Clear filters" clears them too.

## Routes

`PUT /api/lookup/tags` `{ host, add?, remove? }` -> `{ tags }` (404 for a site not in the directory). `POST /api/lookup/tags` `{ add?, remove?, hosts }` or `{ add?, remove?, query, expect }` -> `{ changed }`: 409 and nothing changed if the list is not `expect` sites any more; the query must narrow the list (a search, a mark, a category, a tag or the rows filter). Session-authenticated, not on `/api/v1`, like the categories.

## Not done, on purpose

- The 751 non-crypto subdomains, and the sites with fewer than 100 rows that were categorised by rules and defaults only, were not read by hand.
- No automatic re-seed: a tag a person took off would come back. The seed (`scripts/seed-site-tags.ts`) is a one-off with a preview.
- No tags on Site Counts, and no Undo after a tag change (it is one click to reverse).
