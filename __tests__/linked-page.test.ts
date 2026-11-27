import { describe, test, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const page = read('app/linked/page.tsx')
const panel = read('components/linked-panel.tsx')
const loginResults = read('components/linked-login-results.tsx')
const passwordResults = read('components/linked-password-results.tsx')
const overview = read('components/linked-overview.tsx') + read('components/linked-overview-panels.tsx')
const candidate = read('components/linked-candidate.tsx')
const ui = read('components/linked-ui.tsx')
const overviewHooks = read('components/linked-overview-hooks.ts')
const credentialsPage = read('app/credentials/page.tsx')
const card = read('components/linked-overview-card.tsx') + overview
const guide = read('components/linked-guide.tsx')
const confidence = read('components/linked-confidence.tsx')
const sidebar = read('components/app-sidebar.tsx')
const sources = [page, panel, loginResults, passwordResults, card, guide, confidence, overviewHooks, candidate, ui]

describe('Linked Logins page', () => {
  test('is in the Search group of the sidebar, below Site Directory, open to every signed-in user, and points at /linked', () => {
    const entry = sidebar.match(/\{\s*title:\s*"Linked Logins"[^}]*\}/)
    expect(entry).toBeTruthy()
    expect(entry![0]).toContain('url: "/linked"')
    expect(entry![0]).not.toContain('adminOnly')
    const searchGroup = sidebar.match(/title: "Search",[\s\S]*?items: \[([\s\S]*?)\]/)
    expect(searchGroup![1]).toContain('"Linked Logins"')
    expect(searchGroup![1].indexOf('"Linked Logins"')).toBeGreaterThan(searchGroup![1].indexOf('"Site Directory"'))
  })

  test('requires a signed-in user and mounts the one panel, with no mode switch', () => {
    expect(page).toContain('useAuth(true)')
    expect(page).toContain('<LinkedPanel')
    expect(page).not.toContain('LinkedPasswordPanel')
    expect(existsSync(join(root, 'components/linked-login-panel.tsx'))).toBe(false)
    expect(existsSync(join(root, 'components/linked-password-panel.tsx'))).toBe(false)
  })

  test('login runs ask the session route in requests of the size the library names, with progress, a Stop and a Run the rest', () => {
    expect(panel).toContain('"/api/lookup/associate"')
    expect(panel).toContain('splitChunks(list, LINKED_REQUEST_SIZE)')
    expect(panel).toContain('AbortController')
    expect(panel).toContain('Stopped after ')
    expect(panel).toContain('Run the rest')
    expect(panel).toContain('remainingEntries(entries, rows)')
    expect(panel).toContain('linkedCsv(rows, filter)')
  })

  test('the box is read by what is recognized: Auto by default, a Password mode, and Auto for what to look for', () => {
    expect(panel).toContain('parseInputList(rawInput)')
    expect(panel).toContain('useState<InputMode>("auto")')
    expect(panel).toContain('useState<WantChoice>("auto")')
    expect(panel).toContain('describeKinds(kinds)')
    expect(panel).toContain('skippedSites')
  })

  test('the file input takes a .txt and nothing else', () => {
    expect(panel).toContain('accept=".txt,text/plain"')
    expect(panel).toMatch(/endsWith\("\.txt"\)/)
  })

  test('password mode asks the session routes with the password in the body, and shows it as typed', () => {
    expect(panel).toContain('"/api/lookup/password"')
    expect(panel).toContain('buildPasswordBody(')
    expect(panel).toContain('"/api/lookup/counted"')
    expect(panel).not.toContain('type="password"')
    expect(passwordResults).toContain('onOverview(row)')
    expect(panel).toContain('openRow(')
    expect(passwordResults).not.toContain('onFindLinked')
  })

  test('the overview card asks the counted route, per row, on demand, and says it counts all time', () => {
    expect(card).toContain('"/api/lookup/counted"')
    expect(card).toContain('Where it appears')
    expect(card).toContain('all time')
    expect(card).toContain('at least')
    expect(loginResults).toContain('onOverview')
    expect(loginResults).toContain('onOpen={onOverview}')
    expect(passwordResults).toContain('onOverview')
  })

  test('the overview has the inferred part: linked logins and password reuse, marked as a guess apart from the counts, with an export', () => {
    expect(card).toContain('a guess')
    expect(card).toContain('Same person?')
    expect(card).toContain('"/api/lookup/associate"')
    expect(card).toContain('"/api/lookup/password"')
    expect(card).toContain('reusablePasswords(')
    expect(card).toContain('overviewCsv(')
    expect(candidate).toContain('onOpen(c.login)')
    expect(overview).toContain('onOpen={open}')
    expect(overview).toContain('onOpen(s.login)')
  })

  test('the overview says what a link adds: the sites of each medium or high linked login that the login lacks, with the site marks', () => {
    expect(overviewHooks).toContain('"/api/lookup/counted"')
    expect(overviewHooks).toContain('addedSites(')
    expect(overviewHooks).toContain('c.confidence !== "low"')
    expect(overviewHooks).toContain('ADDED_SITES_MAX_LOGINS')
    expect(overviewHooks).toContain('"/api/lookup/marks"')
    expect(overview).toContain('useAddedSites(')
    expect(overview).toContain('useSiteMarks(')
    expect(overview).toContain('addedTotal')
    expect(candidate).toContain('Also on ')
  })

  test('a site of the counted group can be used to link the login, and the choice can be dropped', () => {
    expect(overview).toContain('Link by this site')
    expect(overview).toContain('onNarrow(s.domain)')
    expect(overview).toContain('onNarrow={narrowTo}')
    expect(overview).toContain('narrowTo("")')
    expect(overview).toContain('site: effectiveSite')
  })

  test('the weak hints sit behind a button when something stronger is listed, in the overview and in a list row', () => {
    expect(overview).toContain('splitHints(')
    expect(loginResults).toContain('splitHints(')
    expect(overview).toContain('weaker hint')
    expect(loginResults).toContain('weaker hint')
  })

  test('a sharer of a password that is also a linked login carries its confidence', () => {
    expect(overview).toContain('linkedLevelOf(')
  })

  test('a credential opens the same overview from its detail sheet', () => {
    expect(credentialsPage).toContain('LinkedOverviewCard')
    expect(credentialsPage).toContain('setOverviewLogin(cred.email)')
  })

  test('nothing entered goes into the address bar or into browser storage', () => {
    for (const source of sources) {
      expect(source).not.toContain('localStorage')
      expect(source).not.toContain('sessionStorage')
      expect(source).not.toContain('URLSearchParams')
      expect(source).not.toContain('router.push')
      expect(source).not.toContain('window.history')
      expect(source).not.toMatch(/fetch\(`/)
      expect(source).not.toContain('?login=')
      expect(source).not.toContain('?password=')
    }
  })

  test('one login opens its overview in the page, a list is checked one by one, and Ctrl+Enter looks up', () => {
    expect(panel).toContain('const shown = opened ?? single!')
    expect(panel).toContain('<LinkedOverview')
    expect(panel).toContain('entries.length === 1')
    expect(panel).toContain('void runEntries(entries, [])')
    expect(panel).toContain('e.ctrlKey || e.metaKey')
    expect(panel).toContain('Look up this login')
  })

  test('everything that has a default sits under Options, which says what is set and opens by itself on a site that is not one', () => {
    expect(panel).toContain('Options')
    expect(panel).toContain('activeOptions')
    expect(panel).toContain('optionsOpen || !site.ok')
    expect(panel).toContain('useState<PasswordType>("any")')
  })

  test('a result list can be read without opening it: the best link and its confidence on the row, the filter hides what it excludes, the confidence is explained', () => {
    expect(loginResults).toContain('best.login')
    expect(loginResults).toContain('ConfidenceBadge')
    expect(panel).toContain('rowMatches(row, filter)')
    expect(panel).toContain('HowSure')
    expect(confidence).toContain('CONFIDENCE_MEANING')
    expect(overview).toContain('HowSure')
  })

  test('the overview opens with three answer tiles that are its tabs, keeps a trail so Back and the breadcrumb return, and the empty page says what to paste', () => {
    expect(overview).toContain('overviewTiles(')
    expect(overview).toContain('role="tablist"')
    expect(overview).toContain('<Breadcrumb')
    expect(overview).toContain('title={`Back to ${backTo}`}')
    expect(overview).toContain('setTrail(')
    expect(guide).toContain('An e-mail address')
    expect(guide).toContain('A password')
    expect(panel).toContain('<LinkedGuide mode=')
  })

  test('one screen per login: no popup and no drill-down screen on the page, everything else opens in place, and Back returns to results that were kept', () => {
    // The page never opens the overview card, and the overview has no stack of views on top of it.
    expect(panel).not.toContain('LinkedOverviewCard')
    expect(panel).not.toContain('Dialog')
    expect(overview).not.toContain('DetailStep')
    expect(overview).not.toContain('LinkedDetailView')
    expect(existsSync(join(root, 'components/linked-detail.tsx'))).toBe(false)
    // A site opens under its row, a password under its card, a chip under its row or card.
    expect(overview).toContain('openSite')
    expect(overview).toContain('<SiteInline')
    expect(overview).toContain('<PasswordInline')
    expect(candidate).toContain('<PeekRows')
    expect(loginResults).toContain('<PeekRows')
    expect(passwordResults).toContain('<PeekRows')
    // The results are hidden, not unmounted, while an overview is open; Back restores where they were scrolled to.
    expect(panel).toContain('opened ? "hidden" : ""')
    expect(panel).toContain('resultsScroll')
    expect(overview).toContain('onExit')
    // Going Back to a login does not search again.
    expect(overview).toContain('cache.current.get(')
  })

  test('login:password lines: the password stays with its login, the row says it was used, the box says what was recognized, and the guide explains it', () => {
    expect(panel).toContain('passwordCounts(entries)')
    expect(panel).toContain('withPassword: sentPassword.has(')
    expect(panel).toContain('entries[0].password ||')
    expect(panel).toContain('askAccountPassword')
    expect(loginResults).toContain('row.withPassword')
    expect(guide).toContain('A login with its password')
    expect(panel).toContain('login:password')
  })
})

