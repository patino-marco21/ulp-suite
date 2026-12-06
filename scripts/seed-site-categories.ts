/**
 * Gives the sites of a seed file a category on the Site Directory (design: docs/superpowers/specs/2026-12-05-site-categories-design.md).
 *
 *   tsx scripts/seed-site-categories.ts <seed.json>            prints what it would do and writes nothing
 *   tsx scripts/seed-site-categories.ts <seed.json> --apply    does it
 *
 * The seed is one JSON object, `{ "<host>": "<category id>" }`, ids from lib/site-categories-input.ts. It holds the owner's site names, so it lives on the
 * owner's machine (.scratch/, which git ignores) and never in the repository. A site that is not in the directory, or whose category is not in the list, is
 * skipped; a site that already has a category (a person's or an earlier seed's) keeps it, so a second run, or a run after some sorting by hand, changes
 * nothing that was decided. Run it from the primary checkout (the database is ./data/ulp.db; SQLITE_PATH overrides it): it is safe while the app runs.
 */
import { readFileSync } from 'node:fs'
import { previewSiteCategorySeed, seedSiteCategories } from '@/lib/site-categories'

const [file, flag] = process.argv.slice(2)
if (!file || (flag !== undefined && flag !== '--apply')) {
  console.error('usage: tsx scripts/seed-site-categories.ts <seed.json> [--apply]')
  process.exit(2)
}

const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
  console.error('the seed must be one JSON object: { "<host>": "<category id>" }')
  process.exit(2)
}
const map = parsed as Record<string, unknown>

const line = (verb: string, r: { added: number; kept: number; skipped: number }) =>
  `${verb}: ${r.added.toLocaleString()} sites given a category, ${r.kept.toLocaleString()} already had one (kept), ${r.skipped.toLocaleString()} skipped (not in the directory, or not a category)`

if (flag === '--apply') console.log(line('done', seedSiteCategories(map)))
else console.log(`${line('would do', previewSiteCategorySeed(map))}\nnothing was written; add --apply to do it`)
