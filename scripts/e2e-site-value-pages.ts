/**
 * Proves the value pages query of the Site Directory (lib/site-directory-value-pages.ts) on a real ClickHouse, on rows made up for it, with known answers.
 *
 *   tsx scripts/e2e-site-value-pages.ts     (the ClickHouse container must be running: CH_CONTAINER, default ulpsuite_clickhouse)
 *
 * It runs the query through `clickhouse-local` inside that container, on a table of its own in a throwaway directory, so it reads and writes nothing of
 * the live data and the server is not involved (the same way scripts/e2e-site-paths.ts proves the paths). The table has the two columns the query reads
 * (`url`, `domain`) and the same sort key, so the reversed-domain prefix match and the PREWHERE are the ones the app sends. What it checks: the host and
 * its subdomains and nothing else, a value path is counted (balance, portfolio, holdings, wallet, funds, account overview), the same path with an
 * auth-flow word is not, a path that only coincidentally contains a value word mid-segment is not, case does not matter, and a site with no rows answers
 * zero rather than an error.
 */
import { spawnSync } from 'node:child_process'

const CH = process.env.CH_CONTAINER ?? 'ulpsuite_clickhouse'
const HOST = 'corp.example'

const rows: Array<[string, string, number]> = [
  // value pages of the site itself and a subdomain, in different cases and forms
  ['https://corp.example/balance', 'corp.example', 3],
  ['https://corp.example/Portfolio', 'corp.example', 2],
  ['https://corp.example/wallet/holdings/', 'corp.example', 1],
  ['https://corp.example/account/overview', 'corp.example', 1],
  ['https://app.corp.example/my-wallet', 'app.corp.example', 4],
  // a value word, but on an auth-flow path: excluded even though it matches the value pattern too
  ['https://corp.example/wallet/sign-up', 'corp.example', 5],
  ['https://corp.example/login?next=/balance', 'corp.example', 5],
  // a value word only as part of another word: not a path segment, so not counted
  ['https://corp.example/balanceofpower', 'corp.example', 5],
  ['https://corp.example/portfolioreview', 'corp.example', 5],
  // ordinary rows of the site: not value pages
  ['https://corp.example/login', 'corp.example', 10],
  ['corp.example', 'corp.example', 4],
  // not under the site
  ['https://notcorp.example/balance', 'notcorp.example', 50],
  ['https://corp.example.evil/balance', 'corp.example.evil', 50],
]
const EXPECTED = { total: 45, value_pages: 11 } // 3 + 2 + 1 + 1 + 4 on value pages; everything else (34 rows) is not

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
  const { valuePagesSql, parseValuePagesCount } = await import('@/lib/site-directory-value-pages')

  const totalOf = runLocal(HOST, `SELECT count() AS n FROM ulp.credentials PREWHERE reverse(domain) = reverse({host:String}) OR startsWith(reverse(domain), reverse(concat('.', {host:String})))`)
  check('the rows are the site and its subdomains and nothing else', Number((totalOf[0] as { n: string }).n) === EXPECTED.total, totalOf)

  const answer = runLocal(HOST, valuePagesSql(HOST).sql)
  const count = parseValuePagesCount(answer)
  check(
    'a value page is counted (balance, portfolio, holdings, wallet, account overview), a value word on an auth path and mid-word are not',
    count === EXPECTED.value_pages,
    { count, answer },
  )

  const none = parseValuePagesCount(runLocal('nothing.example', valuePagesSql('nothing.example').sql))
  check('a site with no rows answers zero, not an error', none === 0, none)

  console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
