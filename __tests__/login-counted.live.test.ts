import { execSync } from 'node:child_process'
import { describe, expect, test } from 'vitest'

/**
 * LIVE check of lib/login-counted.ts against the real ulp.credentials (the running ulpsuite_clickhouse container). READ-ONLY. Skipped unless LC_LIVE=1:
 *
 *   LC_LIVE=1 npx vitest run __tests__/login-counted.live.test.ts
 *
 * It needs no values of yours and prints none: probes are picked by hash from one slice of the primary key (domains q*), plus two generic handles and one
 * generic password the README already names. It proves, on the real table:
 *   - a login under 500 groups is counted EXACTLY: its rows equal a plain count of the address index alone, and it is not capped;
 *   - a common login is capped, returns at most 500 groups' worth of numbers and never hangs: a quick answer, well inside the 30 s limit;
 *   - a password summary of a rare password equals a plain count, and a very popular one stops at the scan cap and says so.
 * Only counts and timings are printed.
 */
const LIVE = process.env.LC_LIVE === '1'

if (LIVE) {
  const ip = execSync("docker inspect ulpsuite_clickhouse --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}'").toString().trim()
  process.env.CLICKHOUSE_HOST = `http://${ip}:8123`
  process.env.CLICKHOUSE_USER = 'default'
  process.env.CLICKHOUSE_PASSWORD = ''
  process.env.CLICKHOUSE_DATABASE = 'ulp'
}

describe.skipIf(!LIVE)('the counted group on the live table', () => {
  test('logins: exact when under 500 groups, capped and quick when common', async () => {
    const { executeQuery } = await import('@/lib/clickhouse')
    const { addressEquals } = await import('@/lib/address-lookup')
    const { countLogin, COUNTED_LIMITS } = await import('@/lib/login-counted')
    const run = (sql: string, params: Record<string, unknown>) => executeQuery(sql, params) as Promise<Array<Record<string, unknown>>>

    const rare = (await run(
      `SELECT email AS login FROM ulp.credentials WHERE domain >= 'q' AND domain < 'r' AND login_type = 'username' AND length(email) BETWEEN 8 AND 14
       ORDER BY cityHash64(email) LIMIT 3 SETTINGS max_execution_time = 60`, {})).map(r => String(r.login))
    const medium = (await run(
      `SELECT email AS login FROM ulp.credentials WHERE domain >= 'q' AND domain < 'r' AND login_type = 'username' AND length(email) BETWEEN 5 AND 12
       GROUP BY email HAVING count() BETWEEN 6 AND 12 ORDER BY cityHash64(email) LIMIT 3 SETTINGS max_execution_time = 60`, {})).map(r => String(r.login))
    expect(rare.length, 'the probe slice should hold rare logins').toBeGreaterThan(0)

    const stats = { exact: 0, cappedProbes: 0, maxMs: 0, maxCappedMs: 0 }
    for (const login of [...rare, ...medium]) {
      const t = Date.now()
      const c = await countLogin(login, run)
      const ms = Date.now() - t
      if (c.capped) {
        stats.cappedProbes++
        stats.maxCappedMs = Math.max(stats.maxCappedMs, ms)
        expect(c.rows).toBeGreaterThan(0)
        continue
      }
      stats.exact++
      stats.maxMs = Math.max(stats.maxMs, ms)
      const plain = await run(`SELECT count() AS n FROM ulp.credentials WHERE ${addressEquals('n')} SETTINGS max_execution_time = 30`, { n: login })
      expect(c.rows, 'an uncapped login is counted exactly').toBe(Number(plain[0].n))
      expect(c.sites).toBeLessThanOrEqual(c.rows)
    }

    for (const login of ['admin', 'john']) {
      const t = Date.now()
      const c = await countLogin(login, run)
      const ms = Date.now() - t
      stats.maxCappedMs = Math.max(stats.maxCappedMs, ms)
      expect(c.capped, `${login} is too common to count exactly`).toBe(true)
      expect(c.rows).toBeGreaterThan(0)
      expect(c.topSites.length).toBeLessThanOrEqual(COUNTED_LIMITS.topSites)
      expect(ms, 'a common login still answers well inside the 30 s limit').toBeLessThan(25_000)
    }
    console.warn(`counted logins live: ${JSON.stringify(stats)}`)
    expect(stats.exact).toBeGreaterThan(0)
  }, 240_000)

  test('passwords: exact for a rare one, capped for a very popular one', async () => {
    const { executeQuery } = await import('@/lib/clickhouse')
    const { countPassword, COUNTED_LIMITS } = await import('@/lib/login-counted')
    const run = (sql: string, params: Record<string, unknown>) => executeQuery(sql, params) as Promise<Array<Record<string, unknown>>>

    const rare = (await run(
      `SELECT password AS p FROM ulp.credentials WHERE domain >= 'q' AND domain < 'r' AND length(password) BETWEEN 10 AND 16
       ORDER BY cityHash64(password) LIMIT 3 SETTINGS max_execution_time = 60`, {})).map(r => String(r.p))
    expect(rare.length).toBeGreaterThan(0)

    const stats = { exact: 0, maxMs: 0 }
    for (const p of rare) {
      const t = Date.now()
      const s = await countPassword(p, run)
      stats.maxMs = Math.max(stats.maxMs, Date.now() - t)
      if (s.capped) continue
      const plain = await run('SELECT count() AS n FROM ulp.credentials WHERE password = {p:String} SETTINGS max_execution_time = 30', { p })
      expect(s.rows, 'an uncapped password is counted exactly').toBe(Number(plain[0].n))
      expect(s.logins).toBeLessThanOrEqual(s.rows)
      expect(s.sites).toBeLessThanOrEqual(s.rows)
      stats.exact++
    }

    const popular = await countPassword('123456', run)
    expect(popular.capped).toBe(true)
    expect(popular.rows).toBe(COUNTED_LIMITS.passwordScanCap)
    expect(popular.topSites.length).toBeLessThanOrEqual(COUNTED_LIMITS.passwordTopSites)
    console.warn(`counted passwords live: ${JSON.stringify(stats)}`)
    expect(stats.exact).toBeGreaterThan(0)
  }, 240_000)
})
