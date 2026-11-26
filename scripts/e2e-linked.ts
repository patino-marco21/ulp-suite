/**
 * Rehearsal of the Linked Logins lookups (docs/superpowers/specs/2026-11-26-linked-logins-accuracy-and-insight-design.md) on the BUILT candidate image, against
 * the ISOLATED rehearsal stack (docker-compose.rehearsal.yml: its own ClickHouse, app and volumes; it shares nothing with the real stack).
 *
 * It starts a FRESH install on the candidate image, seeds made-up rows, and drives the real session routes with a real login:
 *   - a phone number stored as `+digits`, `digits` and `00digits` (some on the same site with the same password): the counted group and the association
 *     see every form as one login, whichever form is typed, and no form of the number is offered as another login;
 *   - a username whose password is shared by logins that use it on very different numbers of sites: the one that uses it on 12 sites is first and high, its
 *     look-alikes (another provider, a separator) are ONE entry with the others beside it, the one-site sharers are low and in name order, and a login that has
 *     only the same handle is low and last (a handle counts for nothing);
 *   - a name of 12 characters or more that one address carries, on a login with six sites and no site or password given: it is one person, so the many-sites
 *     rule does not hold its link at low and the weak password link on that address is medium; a name that three addresses carry is held back as before;
 *   - a changed form of a password (the same word set apart by a symbol, other digits and capitals), asked for with `variants`, finds a login the exact password
 *     does not, as a low candidate that does not name the password; without it nobody is looked for; a word that three people build passwords on finds nobody
 *     (the family query runs on a real ClickHouse with the text index, which cuts a word at symbols and keeps digits that touch it);
 *   - the stored rows behind a login, a site and a password (what a click on the page opens), newest first, narrowed and limited on a real ClickHouse;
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

// Evidence only: alice_w<N> shares a password with six logins. BIG uses it on 12 sites; two look-alikes of BIG on one site each; three others on one site each.
const ALICE = `alice_w${N}`
const ALICE_SITE = `corr-${N}.example.test`
const ALICE_PW = `Sup3rSecret${N}Pw`
const BIG = `larry.big${N}@mail.test`
const BIG_ALIASES = [`larrybig${N}@other.test`, `larry_big${N}@third.test`]
const BIG_SITES = Array.from({ length: 11 }, (_, i) => `big${i}-${N}.example.test`) // plus ALICE_SITE: 12 sites
const SMALL = [1, 2, 3].map(i => `solo${i}-${N}@mail.test`)
const HANDLE_ONLY = `alice_w${N}@handle.test` // the same handle as her, nothing else
const MARKED_SITE = BIG_SITES[0]

// A rare name: a login on six sites (so the many-sites rule applies) whose name only one address carries; and the same shape with a name three addresses carry.
const RARE = `quietheron_${N}`
const RARE_PW = `HeronPw-${N}-x`
const RARE_SITES = Array.from({ length: 6 }, (_, i) => `rare${i}-${N}.example.test`)
const RARE_ADDRESS = `${RARE}@mail.test`
const CROWD = `crowdhandle${N}`
const CROWD_PW = `CrowdPw-${N}-x`
const CROWD_SITES = Array.from({ length: 6 }, (_, i) => `crowd${i}-${N}.example.test`)
const CROWD_ADDRESSES = [`${CROWD}@mail.test`, `${CROWD}@post.test`, `${CROWD}@gmail.test`]

// A changed form of a password: the word is made of letters only, so the made-up number is a separate part of the password. One other person builds on it; three
// other people build on the second word.
const FAM = `famuser${N}`
const FAM_SITE = `fam-${N}.example.test`
const FAM_PW = `Kestrelwind!${N}`
const FAM_OTHER = `fam.other${N}@mail.test`
const FAM_OTHER_PW = `kestrelwind_${N + 1}`
const CROWD_FAM = `famcrowd${N}`
const CROWD_FAM_PW = `Oakwinter!${N}1`
// Three different names (a name one letter off or with another number is the same person, which is counted once).
const CROWD_FAM_OTHERS = ['tobias.reinholt', 'ingrid.falk', 'yusuf.demir'].map((name, i) => ({ login: `${name}${N}@mail.test`, pw: `oakwinter_${N}${i + 1}` }))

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

interface Candidate { login: string; confidence: string; evidence: string; overlap: { sites: number; passwords: number; sharers: number; people: number; variants?: number }; reason: string; aliases?: string[] }
interface AssociateAnswer { login: string; login_sites: string[]; candidates_total: number; candidates: Candidate[]; errors: string[] }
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

    console.log('2. Seed: a phone number in three forms, a password shared by logins of very different reach, ten plain logins')
    const row = (domain: string, email: string, password: string) =>
      `SELECT 'https://${domain}/' AS url, '${email}' AS email, '${password}' AS password, '${domain}' AS domain, 'seed-${N}' AS source_file, '' AS breach_name`
    const rows: string[] = [
      row(PHONE_SITES[0], `+${NUM}`, PHONE_PW[0]),
      row(PHONE_SITES[0], NUM, PHONE_PW[0]), // the same site and password, another form of the same number
      row(PHONE_SITES[1], NUM, PHONE_PW[1]),
      row(PHONE_SITES[1], NUM, `${PHONE_PW[1]}-b`),
      row(PHONE_SITES[2], `00${NUM}`, PHONE_PW[2]),
      // someone else who shares a password with the phone number's +digits row
      row(PHONE_SITES[0], `phone.sharer${N}@mail.test`, PHONE_PW[0]),
      row(ALICE_SITE, ALICE, ALICE_PW),
      row(ALICE_SITE, BIG, ALICE_PW),
      ...BIG_SITES.map(d => row(d, BIG, ALICE_PW)),
      ...BIG_ALIASES.map(l => row(ALICE_SITE, l, ALICE_PW)),
      ...SMALL.map(l => row(ALICE_SITE, l, ALICE_PW)),
      row('handle.test', HANDLE_ONLY, `Unrelated-${N}-pw`),
      ...RARE_SITES.map(d => row(d, RARE, RARE_PW)),
      row(`rare-mail-${N}.example.test`, RARE_ADDRESS, RARE_PW),
      row(`rare-mail-${N}.example.test`, `rare.sharer1_${N}@mail.test`, RARE_PW),
      row(`rare-mail-${N}.example.test`, `rare.sharer2_${N}@mail.test`, RARE_PW),
      ...CROWD_SITES.map(d => row(d, CROWD, CROWD_PW)),
      row(`crowd-mail-${N}.example.test`, CROWD_ADDRESSES[0], CROWD_PW),
      row(`crowd-mail-${N}.example.test`, CROWD_ADDRESSES[1], `Other-${N}-a`),
      row(`crowd-mail-${N}.example.test`, CROWD_ADDRESSES[2], `Other-${N}-b`),
      row(`crowd-mail-${N}.example.test`, `crowd.sharer1_${N}@mail.test`, CROWD_PW),
      row(`crowd-mail-${N}.example.test`, `crowd.sharer2_${N}@mail.test`, CROWD_PW),
      row(FAM_SITE, FAM, FAM_PW),
      row(`fam2-${N}.example.test`, FAM_OTHER, FAM_OTHER_PW),
      row(FAM_SITE, CROWD_FAM, CROWD_FAM_PW),
      ...CROWD_FAM_OTHERS.map(o => row(`fam3-${N}.example.test`, o.login, o.pw)),
      ...Array.from({ length: 10 }, (_, i) => row(`plain${i}-${N}.example.test`, `plain${i}_${N}`, `PlainPw${i}-${N}`)),
    ]
    chQuery(`INSERT INTO ulp.credentials (url, email, password, domain, source_file, breach_name) ${rows.join(' UNION ALL ')}`)
    const seeded = chQuery(`SELECT count() FROM ulp.credentials WHERE source_file = 'seed-${N}'`)
    check('the seed is in', seeded === String(rows.length), `rows ${seeded}`)

    await login()
    if (keep && CRED_FILE) writeFileSync(CRED_FILE, `${secrets.REHEARSAL_ADMIN_EMAIL}\n${secrets.REHEARSAL_ADMIN_PASSWORD}\n`, { mode: 0o600 })
    const mark = await asSession('PUT', '/api/lookup/marks', { host: MARKED_SITE, status: 'todo', note: 'made-up note' })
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

    console.log('4. The evidence decides the order and the level; look-alikes are one entry; a handle counts for nothing')
    const alice = await associate({ login: ALICE, want: 'email', site: ALICE_SITE })
    const cands = alice.answer?.candidates ?? []
    check('the login that uses the password on 12 sites is first and high, with its overlap in numbers: 6 logins use the password, 4 different people (the three look-alikes are one)', cands[0]?.login === BIG && cands[0].confidence === 'high' && cands[0].overlap.sites === 12 && cands[0].overlap.passwords === 1 && cands[0].overlap.sharers === 6 && cands[0].overlap.people === 4, JSON.stringify(cands[0]))
    check('its two look-alikes (another provider, a separator) are beside it, not listed apart', JSON.stringify([...(cands[0]?.aliases ?? [])].sort()) === JSON.stringify([...BIG_ALIASES].sort()), JSON.stringify(cands[0]?.aliases))
    check('so there are 5 entries: the person, three one-site sharers and the handle-only login', alice.answer?.candidates_total === 5 && cands.length === 5, `total ${alice.answer?.candidates_total}`)
    check('the one-site sharers are low and in name order (the alphabet decides only among equals)', JSON.stringify(cands.slice(1, 4).map(c => [c.login, c.confidence])) === JSON.stringify(SMALL.map(l => [l, 'low'])), JSON.stringify(cands.slice(1, 4).map(c => c.login)))
    check('a login with only her handle is low and last, whatever the handle says', cands[4]?.login === HANDLE_ONLY && cands[4].confidence === 'low' && cands[4].overlap.passwords === 0, JSON.stringify(cands[4]))
    check('every entry says why it has its level, in its numbers', cands.length === 5 && cands.every(c => typeof c.reason === 'string' && c.reason.length > 0) && /12 sites among 4 people/.test(cands[0].reason), JSON.stringify(cands[0]?.reason))
    check('nothing was held back or left out for this pinned login', (alice.json?.results?.[0]?.held_low ?? -1) === 0 && (alice.json?.results?.[0]?.common_passwords ?? -1) === 0, JSON.stringify([alice.json?.results?.[0]?.held_low, alice.json?.results?.[0]?.common_passwords]))
    check('no answer says anything about a matching handle', !/corroborat|handle matches|shares "/.test(JSON.stringify(alice.json)))

    const big = await counted(BIG)
    check('the first entry has sites she lacks (what the link adds): 12 in all', big.status === 200 && big.c.sites === 12, JSON.stringify(big.c))
    const marks = await asSession('POST', '/api/lookup/marks', { hosts: [MARKED_SITE, ALICE_SITE] })
    check('the marks route returns the mark of that site only', marks.json?.marks?.[MARKED_SITE]?.status === 'todo' && !(ALICE_SITE in (marks.json?.marks ?? {})), JSON.stringify(marks.json).slice(0, 160))

    console.log('4b. A rare name is one person; a name several addresses carry is not')
    const rare = await associate({ login: RARE, want: 'email' })
    const rareCand = rare.answer?.candidates.find(c => c.login === RARE_ADDRESS)
    check('a login on six sites with a name only one address carries: rare_handle is set and nothing is held back', rare.json?.results?.[0]?.rare_handle === true && rare.json?.results?.[0]?.held_low === 0, JSON.stringify([rare.json?.results?.[0]?.rare_handle, rare.json?.results?.[0]?.held_low]))
    check('the address that carries the name and uses its password is medium (two signs), with the reason said', rareCand?.confidence === 'medium' && /^A name only 1 address carries \(\d+ characters\) and a password of the login in common: two signs that agree\.$/.test(rareCand?.reason ?? ''), JSON.stringify(rareCand))
    const crowd = await associate({ login: CROWD, want: 'email' })
    check('the same shape with a name three addresses carry is held back as before: not rare, links at low, the count says so', crowd.json?.results?.[0]?.rare_handle === false && (crowd.json?.results?.[0]?.held_low ?? 0) > 0 && crowd.answer?.candidates.every(c => c.confidence === 'low') === true, JSON.stringify([crowd.json?.results?.[0]?.rare_handle, crowd.json?.results?.[0]?.held_low]))
    check('and neither answer had a failed step', (rare.answer?.errors.length ?? 1) === 0 && (crowd.answer?.errors.length ?? 1) === 0, JSON.stringify([rare.answer?.errors, crowd.answer?.errors]))

    console.log('4c. A changed form of a password')
    const famOff = await associate({ login: FAM, want: 'email', site: FAM_SITE })
    check('without asking, no changed form is looked for: nobody is found and no variants are counted', (famOff.answer?.candidates.length ?? 1) === 0, JSON.stringify(famOff.answer?.candidates.map(c => c.login)))
    const fam = await associate({ login: FAM, want: 'email', site: FAM_SITE, variants: true })
    const famCand = fam.answer?.candidates.find(c => c.login === FAM_OTHER)
    check('when asked, a login that only uses the same word with another number and case, set apart by a symbol, is found, as low, with the change said and the numbers in the overlap', famCand?.confidence === 'low' && famCand.overlap.variants === 1 && famCand.overlap.passwords === 0 && /changed form of a password of the login/.test(famCand.evidence), JSON.stringify(famCand))
    check('no answer names the password or its word', !/kestrelwind/i.test(JSON.stringify(fam.json)), '')
    const famCrowd = await associate({ login: CROWD_FAM, want: 'email', site: FAM_SITE, variants: true })
    check('a word three other people build passwords on finds nobody', (famCrowd.answer?.candidates.length ?? 1) === 0 && (famCrowd.answer?.errors.length ?? 1) === 0, JSON.stringify(famCrowd.answer?.candidates.map(c => c.login)))

    console.log('4d. What a click opens: the stored rows behind a login, a site and a password')
    const rowsOf = async (body: Record<string, unknown>) => {
      const r = await asSession('POST', '/api/lookup/rows', body)
      return { status: r.status, json: r.json, rows: (r.json?.rows ?? []) as Array<{ url: string; domain: string; login: string; login_type: string; password: string; source_file: string; imported_at: string }> }
    }
    const allBig = await rowsOf({ login: BIG })
    check('every stored row of the 12-site login comes back, newest first, with the page, the password and the source', allBig.status === 200 && allBig.rows.length === 12 && allBig.rows.every(r => r.login === BIG && r.password === ALICE_PW && r.url.startsWith('https://') && r.source_file === `seed-${N}`) && allBig.rows.every((r, i, a) => i === 0 || a[i - 1].imported_at >= r.imported_at), JSON.stringify(allBig.rows.slice(0, 1)))
    check('the answer does not echo a password of the request', !('password' in (allBig.json ?? {})), Object.keys(allBig.json ?? {}).join(','))
    const onSite = await rowsOf({ login: BIG, site: ALICE_SITE })
    check('narrowed to a site: only the rows there', onSite.status === 200 && onSite.rows.length === 1 && onSite.rows[0].domain === ALICE_SITE, JSON.stringify(onSite.rows.map(r => r.domain)))
    const withPw = await rowsOf({ login: BIG, password: ALICE_PW })
    const withOther = await rowsOf({ login: BIG, password: `${ALICE_PW}-nope` })
    check('narrowed to a password: its rows, and none for a password it does not use', withPw.rows.length === 12 && withOther.status === 200 && withOther.rows.length === 0, `${withPw.rows.length}/${withOther.rows.length}`)
    const some = await rowsOf({ login: BIG, limit: 5 })
    check('a limit shows the newest few and says there are more', some.rows.length === 5 && some.json?.has_more === true && some.json?.partial === false, JSON.stringify([some.rows.length, some.json?.has_more, some.json?.partial]))
    const phoneRows = await rowsOf({ login: `+${NUM}` })
    check('a phone number is read in every form it is stored in: 5 rows', phoneRows.status === 200 && phoneRows.rows.length === 5, `rows ${phoneRows.rows.length}`)
    const badRows = await asSession('POST', '/api/lookup/rows', { login: BIG, site: 'not a site' })
    const noRows = await call('POST', '/api/lookup/rows', { login: BIG })
    check('a wrong site is a 400 and no session is a 401', badRows.status === 400 && noRows.status === 401, `${badRows.status}/${noRows.status}`)

    console.log('5. Ten logins in one request: the probes of three logins run together on a real ClickHouse')
    const items = [ALICE, NUM, ...Array.from({ length: 8 }, (_, i) => `plain${i}_${N}`)].map(l => ({ login: l, want: 'email', ...(l === ALICE ? { site: ALICE_SITE } : {}) }))
    const t = Date.now()
    const many = await asSession('POST', '/api/lookup/associate', { items })
    info('10 logins', `${Date.now() - t} ms`)
    const answers = (many.json?.results ?? []) as AssociateAnswer[]
    check('all ten are answered with no failed step', many.status === 200 && answers.length === 10 && answers.every(a => a.errors.length === 0), `status ${many.status}, ${answers.map(a => a.errors.join('/')).join(',')}`)
    const same = answers[0]?.candidates[0]
    check('and a login answers the same inside the request as alone', same?.login === BIG && same.confidence === 'high' && same.overlap.sites === 12, JSON.stringify(same))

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
