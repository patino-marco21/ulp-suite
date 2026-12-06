/**
 * Proves the paths query of the Site Directory (lib/site-directory-paths.ts) on a real ClickHouse, on rows made up for it, with known answers.
 *
 *   tsx scripts/e2e-site-paths.ts            (the ClickHouse container must be running: CH_CONTAINER, default ulpsuite_clickhouse)
 *
 * It runs the query through `clickhouse-local` inside that container, on a table of its own in a throwaway directory, so it reads and writes nothing of the
 * live data and the server is not involved. The table has the two columns the query reads (`url`, `domain`) and the same sort key, so the reversed-domain
 * prefix match and the PREWHERE are the ones the app sends. What it checks: the host and its subdomains and nothing else (a name that only ends like the
 * site is not under it), `www.`, the query string, the fragment, a trailing slash and the case folded into one path, rows with no path counted apart, the
 * rows with what is not an address (a doubled slash, `/:`, a user name before the host) left out and counted, the order, the total, and a site with no rows.
 */
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'

// lib/site-directory-paths.ts reaches the app's SQLite file through lib/site-directory.ts: point it at a throwaway file so this script never opens ./data.
process.env.SQLITE_PATH = path.join(os.tmpdir(), `e2e-site-paths-${process.pid}.db`)

const CH = process.env.CH_CONTAINER ?? 'ulpsuite_clickhouse'
const HOST = 'corp.example'

const rows: Array<[string, string, number]> = [
  // the site itself
  ['https://corp.example/login', 'corp.example', 5],
  ['https://www.corp.example/login/', 'corp.example', 3], // www. and a trailing slash: the same path
  ['http://corp.example/Login?next=/a#x', 'corp.example', 2], // case, query string and fragment: the same path
  ['https://corp.example/account/settings#top', 'corp.example', 1],
  ['corp.example', 'corp.example', 4], // no scheme, no path
  ['https://corp.example/', 'corp.example', 2], // a slash alone is no path
  ['', 'corp.example', 1], // no url at all
  // a subdomain
  ['https://app.corp.example/signin', 'app.corp.example', 6],
  // what is left out: not addresses
  ['https://corp.example//corp.example', 'corp.example', 2],
  ['https://corp.example/::pw123', 'corp.example', 1],
  ['https://user@corp.example/x', 'corp.example', 1],
  // not under the site
  ['https://notcorp.example/login', 'notcorp.example', 50],
  ['https://corp.example.evil/login', 'corp.example.evil', 50],
]
const EXPECTED = {
  total: 28,
  none: 7,
  junk: 4,
  with_path: 17,
  items: [
    { path: 'corp.example/login', count: 10 },
    { path: 'app.corp.example/signin', count: 6 },
    { path: 'corp.example/account/settings', count: 1 },
  ],
}

function runLocal(host: string, sql: string): unknown[] {
  const values = rows.flatMap(([url, domain, n]) => Array.from({ length: n }, () => `('${url}', '${domain}')`)).join(',')
  const script = `CREATE DATABASE ulp;
CREATE TABLE ulp.credentials (url String, domain String) ENGINE = MergeTree ORDER BY domain;
INSERT INTO ulp.credentials VALUES ${values};
${sql} FORMAT JSONEachRow`
  const r = spawnSync('docker', ['exec', '-i', CH, 'clickhouse-local', '--multiquery', `--param_host=${host}`], { input: script, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`clickhouse-local failed: ${(r.stderr ?? '').slice(0, 600)}`)
  return r.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
}

let failures = 0
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`)
  if (!ok) {
    failures++
    if (detail !== undefined) console.log(`     ${JSON.stringify(detail)}`)
  }
}

async function main() {
  const { pathsSql, parsePaths } = await import('@/lib/site-directory-paths')

  const answer = runLocal(HOST, pathsSql(HOST).sql)
  const parsed = parsePaths(answer)
  const total = parsed.with_path + parsed.no_path + parsed.left_out
  check('the rows are the site and its subdomains and nothing else', total === EXPECTED.total, { total })
  check('the rows with no path are counted apart', parsed.no_path === EXPECTED.none, parsed)
  check('the rows with what is not an address are left out and counted', parsed.left_out === EXPECTED.junk, parsed)
  check('the rows with a path are the rest', parsed.with_path === EXPECTED.with_path, parsed)
  check('the paths are folded (www., trailing slash, case, query, fragment) and ordered by rows', JSON.stringify(parsed.items) === JSON.stringify(EXPECTED.items), parsed.items)
  check('the markers come first and are never in the list', parsed.items.every(i => i.path.includes('/')), parsed.items)

  const none = parsePaths(runLocal('nothing.example', pathsSql('nothing.example').sql))
  check('a site with no rows is empty, not an error', none.items.length === 0 && none.with_path === 0 && none.no_path === 0 && none.left_out === 0, none)

  console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
