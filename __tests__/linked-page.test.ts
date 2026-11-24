import { describe, test, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const page = read('app/linked/page.tsx')
const panel = read('components/linked-panel.tsx')
const loginResults = read('components/linked-login-results.tsx')
const passwordResults = read('components/linked-password-results.tsx')
const card = read('components/linked-overview-card.tsx')
const sidebar = read('components/app-sidebar.tsx')
const sources = [page, panel, loginResults, passwordResults, card]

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
    expect(passwordResults).toContain('onFindLinked')
  })

  test('the overview card asks the counted route, per row, on demand, and says it counts all time', () => {
    expect(card).toContain('"/api/lookup/counted"')
    expect(card).toContain('Counted from the table')
    expect(card).toContain('all time')
    expect(card).toContain('at least')
    expect(loginResults).toContain('onOverview')
    expect(loginResults).toContain('onOverview(c.login)')
    expect(passwordResults).toContain('onOverview')
  })

  test('the overview card has the inferred group: linked identities and password reuse, labelled apart from the counts, with an export', () => {
    expect(card).toContain('Inferred, check the evidence')
    expect(card).toContain('"/api/lookup/associate"')
    expect(card).toContain('"/api/lookup/password"')
    expect(card).toContain('reusablePasswords(')
    expect(card).toContain('overviewCsv(')
    expect(card).toContain('onOpenLogin')
    expect(panel).toContain('onOpenLogin={setOverviewLogin}')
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
})
