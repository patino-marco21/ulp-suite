/**
 * Rehearsal of the Linked Logins lookups (docs/superpowers/specs/2026-11-26-linked-logins-accuracy-and-insight-design.md) on the BUILT candidate image, against
 * the ISOLATED rehearsal stack (docker-compose.rehearsal.yml: its own ClickHouse, app and volumes; it shares nothing with the real stack).
 *
 * It starts a FRESH install on the candidate image, seeds made-up rows, and drives the real session routes with a real login:
 *   - a phone number stored as `+digits`, `digits` and `00digits` (some on the same site with the same password): the counted group and the association
 *     see every form as one login, whichever form is typed, and no form of the number is offered as another login;
 *   - a username whose e-mail has the same password as four other logins, where the e-mail's handle shares letters with the username (raised from low to medium,
 *     with the evidence), and one where the shared password contains those letters (stays low: the guard);
 *   - a request of 10 logins, so the probes of three logins run together (12 queries at once) against a real ClickHouse;
 *   - an ordinary login is counted as before.
 *
 *   git archive <commit> | docker build -t ulp-suite-app:linked-candidate -
 *   CANDIDATE_IMAGE=ulp-suite-app:linked-candidate npx tsx scripts/e2e-linked.ts       # about 3 minutes; --keep leaves the stack running
 *
 * Exit 0 when every check passes, 1 when one fails, 2 when the rehearsal cannot start.
 */
import { execFileSync } from 'node:child_process'
import { randomBytes, randomInt } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PROJECT = 'ulp-rehearsal'
const COMPOSE_FILE = 'docker-compose.rehearsal.yml'
const BASE = 'http://127.0.0.1:3101'
const APP = 'ulprehearsal_app'
const CH = 'ulprehearsal_clickhouse'
if (!APP.startsWith('ulprehearsal_') || !CH.startsWith('ulprehearsal_') || !BASE.endsWith(':3101')) {
  throw new Error('refusing to run: this script only drives the isolated rehearsal stack')
}

const CANDIDATE_IMAGE = process.env.CANDIDATE_IMAGE ?? 'ulp-suite-app:linked-candidate'
const keep = process.argv.includes('--keep')
// With --keep the made-up admin login is written here (mode 0600) so the stack can be driven in a browser.
const CRED_FILE = process.env.CRED_FILE ?? ''
const N = randomInt(100000, 999999) // digits only, so no run of letters can come from it

// A phone number in three forms. Site one holds two forms with the same password.
const NUM = `1555${randomInt(1000000, 9999999)}`
const PHONE_SITES = [`ph1-${N}.example.test`, `ph2-${N}.example.test`, `ph3-${N}.example.test`]
const PHONE_PW = [`PhonePw-one-${N}`, `PhonePw-two-${N}`, `PhonePw-three-${N}`]

// Corroboration: alice_w<N> shares a password with five logins on one site; one of them has her handle.
const ALICE = `alice_w${N}`
const ALICE_MAIL = `alice.w${N}@mail.test`
const ALICE_SITE = `corr-${N}.example.test`
const ALICE_PW = `Sup3rSecret${N}Pw` // does not contain her name
const ALICE_EXTRA_SITE = `extra-${N}.example.test` // a site her e-mail has and she does not: what the link adds
// The guard: carol_d<N> shares a password that contains her name with five logins.
const CAROL = `carol_d${N}`
const CAROL_MAIL = `carol.d${N}@mail.test`
const CAROL_SITE = `guard-${N}.example.test`
const CAROL_PW = `Carol-Rocks-${N}` // contains "carol"

const results: Array<{ ok: boolean; label: string }> = []
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
function check(label: string, ok: boolean, detail = ''): boolean {
  results.push({ ok, label })
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? `  (${detail})` : ''}`)
  return ok
}
const info = (label: string, value: unknown) => console.log(`  INFO  ${label}: ${value}`)

function sh(cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env): string {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', env, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 << 20 }).trim()
  } catch (err) {
    const stderr = String((err as { stderr?: unknown }).stderr ?? '').trim().split('\n').slice(-6).join(' | ')
    throw new Error(`${cmd} ${args.slice(0, 4).join(' ')} failed: ${stderr || (err instanceof Error ? err.message : String(err))}`)
  }
}

async function waitFor<T>(label: string, fn: () => T | Promise<T>, timeoutMs: number, intervalMs = 2000): Promise<T | null> {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    try {
      const v = await fn()
      if (v) return v
    } catch { /* not yet */ }
    await sleep(intervalMs)
  }
  console.log(`  ... gave up waiting for: ${label}`)
  return null
}

interface Candidate { login: string; confidence: string; evidence: string; corroboration?: string }
interface AssociateAnswer { login: string; login_sites: string[]; candidates: Candidate[]; errors: string[] }
interface CountedAnswer { success?: boolean; rows: number; sites: number; passwords: number }

async function main(): Promise<number> {
  try { sh('docker', ['image', 'inspect', CANDIDATE_IMAGE]) } catch { console.error(`The image ${CANDIDATE_IMAGE} is missing.`); return 2 }
  if (sh('docker', ['ps', '-aq', '--filter', 'name=ulprehearsal_']) !== '') {
    console.error(`A rehearsal stack already exists. Remove it first:  docker compose -f ${COMPOSE_FILE} -p ${PROJECT} down -v`)
    return 2
  }
  const memAvailKb = Number(/MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))?.[1] ?? 0)
  if (memAvailKb < 6 * 1024 * 1024) {
    console.error(`Only ${(memAvailKb / 1048576).toFixed(1)} GiB of memory is available; the rehearsal needs about 6 GiB.`)
    return 2
  }

  const dockerCfg = mkdtempSync(join(tmpdir(), 'rehearsal-docker-'))
  writeFileSync(join(dockerCfg, 'config.json'), '{}') // this laptop's global Docker config has a broken credsStore
  const secrets = {
    REHEARSAL_JWT_SECRET: randomBytes(32).toString('hex'),
    REHEARSAL_ADMIN_EMAIL: 'admin@rehearsal.test',
    REHEARSAL_ADMIN_PASSWORD: randomBytes(18).toString('base64url') + 'Aa1!',
    REHEARSAL_WEBHOOK_SECRET: randomBytes(16).toString('hex'),
  }
  const env: NodeJS.ProcessEnv = { ...process.env, DOCKER_CONFIG: dockerCfg, REHEARSAL_APP_IMAGE: CANDIDATE_IMAGE, ...secrets }
  const compose = (args: string[]) => sh('docker', ['compose', '-f', COMPOSE_FILE, '-p', PROJECT, ...args], env)
  const chQuery = (sql: string) => sh('docker', ['exec', CH, 'clickhouse-client', '--async_insert=0', '--query', sql])
  const chOrEmpty = (sql: string) => { try { return chQuery(sql) } catch { return '' } }
  const appHealthy = () => sh('docker', ['inspect', '-f', '{{.State.Health.Status}}', APP]) === 'healthy'

  let cookie = ''
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    let json: any = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers }
  }
  const asSession = (method: string, path: string, body?: unknown) => call(method, path, body, cookie ? { cookie } : {})
  const login = async () => {
    const res = await call('POST', '/api/auth/login', { email: secrets.REHEARSAL_ADMIN_EMAIL, password: secrets.REHEARSAL_ADMIN_PASSWORD })
    const setCookie = (res.headers as any).getSetCookie?.() as string[] | undefined
    const auth = (setCookie ?? []).map(c => /(?:^|;\s*)auth=([^;]+)/.exec(c)?.[1]).find(Boolean)
    if (res.status !== 200 || !auth) throw new Error(`login failed (${res.status})`)
    cookie = `auth=${auth}`
  }
  const associate = async (item: Record<string, unknown>) => {
    const r = await asSession('POST', '/api/lookup/associate', item)
    return { status: r.status, answer: r.json?.results?.[0] as AssociateAnswer | undefined, json: r.json }
  }
  const counted = async (loginName: string) => {
    const r = await asSession('POST', '/api/lookup/counted', { login: loginName })
    return { status: r.status, c: r.json as CountedAnswer }
  }

  try {
    console.log(`1. A fresh install on the candidate image (${CANDIDATE_IMAGE})`)
    compose(['up', '-d'])
    const chUp = await waitFor('ClickHouse healthy', () => sh('docker', ['inspect', '-f', '{{.State.Health.Status}}', CH]) === 'healthy', 240_000)
    const chStable = await waitFor('ClickHouse on its native port', async () => {
      for (let i = 0; i < 3; i++) { if (chOrEmpty('SELECT 1') !== '1') return false; await sleep(2000) }
      return true
    }, 180_000, 1000)
    check('ClickHouse started from the production init SQL', !!chUp && !!chStable)
    if (!chUp || !chStable) return 1
    sh('docker', ['restart', APP], env)
    const up = await waitFor('app healthy', appHealthy, 300_000)
    check('the candidate app started and ran its migrations', !!up)
    if (!up) return 1

    console.log('2. Seed: a phone number in three forms, two logins with a corroborating and a name-built password, ten plain logins')
    const row = (domain: string, email: string, password: string) =>
      `SELECT 'https://${domain}/' AS url, '${email}' AS email, '${password}' AS password, '${domain}' AS domain, 'seed-${N}' AS source_file, '' AS breach_name`
    const rows: string[] = [
      row(PHONE_SITES[0], `+${NUM}`, PHONE_PW[0]),
      row(PHONE_SITES[0], NUM, PHONE_PW[0]), // the same site and password, another form of the same number
      row(PHONE_SITES[1], NUM, PHONE_PW[1]),
      row(PHONE_SITES[1], NUM, `${PHONE_PW[1]}-b`),
      row(PHONE_SITES[2], `00${NUM}`, PHONE_PW[2]),
      row(ALICE_SITE, ALICE, ALICE_PW),
      row(ALICE_SITE, ALICE_MAIL, ALICE_PW),
      row(ALICE_EXTRA_SITE, ALICE_MAIL, `Other-${N}-pw`),
      ...[1, 2, 3, 4].map(i => row(ALICE_SITE, `x${i}-${N}@mail.test`, ALICE_PW)),
      row(CAROL_SITE, CAROL, CAROL_PW),
      row(CAROL_SITE, CAROL_MAIL, CAROL_PW),
      ...[1, 2, 3, 4].map(i => row(CAROL_SITE, `y${i}-${N}@mail.test`, CAROL_PW)),
      // someone else who shares a password with the phone number's +digits row
      row(PHONE_SITES[0], `phone.sharer${N}@mail.test`, PHONE_PW[0]),
      ...Array.from({ length: 10 }, (_, i) => row(`plain${i}-${N}.example.test`, `plain${i}_${N}`, `PlainPw${i}-${N}`)),
    ]
    chQuery(`INSERT INTO ulp.credentials (url, email, password, domain, source_file, breach_name) ${rows.join(' UNION ALL ')}`)
    const seeded = chQuery(`SELECT count() FROM ulp.credentials WHERE source_file = 'seed-${N}'`)
    check('the seed is in', seeded === String(rows.length), `rows ${seeded}`)

    await login()
    if (keep && CRED_FILE) writeFileSync(CRED_FILE, `${secrets.REHEARSAL_ADMIN_EMAIL}\n${secrets.REHEARSAL_ADMIN_PASSWORD}\n`, { mode: 0o600 })
    const mark = await asSession('PUT', '/api/lookup/marks', { host: ALICE_EXTRA_SITE, status: 'todo', note: 'made-up note' })
    check('a site mark can be set for the overview to show', mark.status === 200, `status ${mark.status}`)
    const anon = await call('POST', '/api/lookup/counted', { login: ALICE })
    check('the routes need a session (401 without one)', anon.status === 401, `status ${anon.status}`)

    console.log('3. A phone number is one login whatever form it is typed in')
    for (const typed of [`+${NUM}`, NUM, `00${NUM}`]) {
      const r = await counted(typed)
      check(`counted as ${typed === NUM ? 'digits' : typed.startsWith('+') ? '+digits' : '00digits'}: 5 rows (every form), 3 sites, 4 passwords`, r.status === 200 && r.c.rows === 5 && r.c.sites === 3 && r.c.passwords === 4, JSON.stringify(r.c).slice(0, 160))
    }
    const phone = await associate({ login: NUM, want: 'email' })
    check('the association sees the number on its 3 sites', phone.status === 200 && phone.answer?.login_sites.length === 3, JSON.stringify(phone.answer?.login_sites))
    check('and finds the e-mail that shares its password', !!phone.answer?.candidates.some(c => c.login === `phone.sharer${N}@mail.test`), JSON.stringify(phone.answer?.candidates.map(c => c.login)))
    const asPhone = await associate({ login: `+${NUM}`, want: 'phone' })
    const forms = new Set([`+${NUM}`, NUM, `00${NUM}`])
    check('no form of the number is offered as another login', asPhone.status === 200 && !asPhone.answer?.candidates.some(c => forms.has(c.login)), JSON.stringify(asPhone.answer?.candidates.map(c => c.login)))
    check('and the lookup raised no error', (asPhone.answer?.errors.length ?? 1) === 0 && (phone.answer?.errors.length ?? 1) === 0, JSON.stringify(asPhone.answer?.errors))

    console.log('4. A handle that shares letters corroborates a password link; a password built from the name does not')
    const alice = await associate({ login: ALICE, want: 'email' })
    const aliceHit = alice.answer?.candidates.find(c => c.login === ALICE_MAIL)
    check('her e-mail is medium, raised by the handle, with the letters and the evidence', aliceHit?.confidence === 'medium' && aliceHit.corroboration === 'alice' && /raised from low to medium/.test(aliceHit.evidence), JSON.stringify(aliceHit))
    check('and it is listed first; the four others that share the password stay low', alice.answer?.candidates[0]?.login === ALICE_MAIL && alice.answer.candidates.filter(c => c.login.startsWith('x')).every(c => c.confidence === 'low' && c.corroboration === undefined), JSON.stringify(alice.answer?.candidates.map(c => [c.login.slice(0, 8), c.confidence])))
    const carol = await associate({ login: CAROL, want: 'email' })
    const carolHit = carol.answer?.candidates.find(c => c.login === CAROL_MAIL)
    check('a password that holds the name does not corroborate: the e-mail stays low, without the letters', carolHit?.confidence === 'low' && carolHit.corroboration === undefined, JSON.stringify(carolHit))

    const mail = await counted(ALICE_MAIL)
    check('her e-mail has a site she lacks (what the link adds), and the mark of that site is readable', mail.status === 200 && mail.c.sites === 2, JSON.stringify(mail.c))
    const marks = await asSession('POST', '/api/lookup/marks', { hosts: [ALICE_EXTRA_SITE, ALICE_SITE] })
    check('the marks route returns the mark of that site only', marks.json?.marks?.[ALICE_EXTRA_SITE]?.status === 'todo' && !(ALICE_SITE in (marks.json?.marks ?? {})), JSON.stringify(marks.json).slice(0, 160))

    console.log('5. Ten logins in one request: the probes of three logins run together on a real ClickHouse')
    const items = [ALICE, CAROL, NUM, ...Array.from({ length: 7 }, (_, i) => `plain${i}_${N}`)].map(l => ({ login: l, want: 'email' }))
    const t = Date.now()
    const many = await asSession('POST', '/api/lookup/associate', { items })
    info('10 logins', `${Date.now() - t} ms`)
    const answers = (many.json?.results ?? []) as AssociateAnswer[]
    check('all ten are answered with no failed step', many.status === 200 && answers.length === 10 && answers.every(a => a.errors.length === 0), `status ${many.status}, ${answers.map(a => a.errors.join('/')).join(',')}`)
    const sameAlice = answers[0]?.candidates.find(c => c.login === ALICE_MAIL)
    check('and a login answers the same inside the request as alone', sameAlice?.confidence === 'medium' && sameAlice.corroboration === 'alice', JSON.stringify(sameAlice))

    console.log('6. An ordinary login is counted as it always was')
    const plain = await counted(`plain3_${N}`)
    check('one row, one site, one password', plain.status === 200 && plain.c.rows === 1 && plain.c.sites === 1 && plain.c.passwords === 1, JSON.stringify(plain.c))
  } catch (err) {
    check('the rehearsal ran to the end', false, err instanceof Error ? err.message : String(err))
  } finally {
    if (keep) {
      console.log(`\nStack left running (--keep). App: ${BASE}. Remove it with:\n  REHEARSAL_JWT_SECRET=x REHEARSAL_ADMIN_EMAIL=x@x.test REHEARSAL_ADMIN_PASSWORD=x REHEARSAL_WEBHOOK_SECRET=x docker compose -f ${COMPOSE_FILE} -p ${PROJECT} down -v`)
    } else {
      try { compose(['down', '-v', '--remove-orphans']) } catch (err) { console.error('teardown failed:', err instanceof Error ? err.message : String(err)) }
    }
  }

  const failed = results.filter(r => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  return failed.length === 0 ? 0 : 1
}

main().then(code => process.exit(code), err => { console.error(err); process.exit(1) })
