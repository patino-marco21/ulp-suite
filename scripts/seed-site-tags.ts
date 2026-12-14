/**
 * Puts tags on the sites of a seed file on the Site Directory (design: docs/superpowers/specs/2026-12-14-site-tags-design.md).
 *
 *   tsx scripts/seed-site-tags.ts <seed.json>            prints what it would do and writes nothing
 *   tsx scripts/seed-site-tags.ts <seed.json> --apply    does it
 *
 * The seed is one JSON object, `{ "<host>": ["<tag id>", ...] }`, ids from lib/site-tags-input.ts. It holds the owner's site names, so it lives on the
 * owner's machine (.scratch/, which git ignores) and never in the repository. A site that is not in the directory, or a tag that is not in the list, is
 * skipped; a tag a site already has is left as it is. Unlike a category, a tag a person took off is put back by a second run, so this is run once, after
 * the preview, and not by anything automatic. Run it from the primary checkout (the database is ./data/ulp.db; SQLITE_PATH overrides it): it is safe while
 * the app runs. The database file belongs to the container's user: inside the container, run it as that user.
 */
import { readFileSync } from 'node:fs'
import { previewSiteTagSeed, seedSiteTags } from '@/lib/site-tags'

const [file, flag] = process.argv.slice(2)
if (!file || (flag !== undefined && flag !== '--apply')) {
  console.error('usage: tsx scripts/seed-site-tags.ts <seed.json> [--apply]')
  process.exit(2)
}

const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
  console.error('the seed must be one JSON object: { "<host>": ["<tag id>", ...] }')
  process.exit(2)
}
const map = parsed as Record<string, unknown>

const line = (verb: string, r: { added: number; kept: number; skipped: number }) =>
  `${verb}: ${r.added.toLocaleString()} tags put on sites, ${r.kept.toLocaleString()} already there (kept), ${r.skipped.toLocaleString()} skipped (not in the directory, or not a tag)`

if (flag === '--apply') console.log(line('done', seedSiteTags(map)))
else console.log(`${line('would do', previewSiteTagSeed(map))}\nnothing was written; add --apply to do it`)
