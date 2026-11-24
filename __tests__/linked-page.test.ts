import { describe, test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const page = read('app/linked/page.tsx')
const loginPanel = read('components/linked-login-panel.tsx')
const passwordPanel = read('components/linked-password-panel.tsx')
const results = read('components/linked-login-results.tsx')
const sidebar = read('components/app-sidebar.tsx')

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

  test('requires a signed-in user and has the two modes', () => {
    expect(page).toContain('useAuth(true)')
    expect(page).toContain('LinkedLoginPanel')
    expect(page).toContain('LinkedPasswordPanel')
    expect(page).toContain('onFindLinked')
  })

  test('login mode asks the session route in requests of the size the library names, with progress and a Stop', () => {
    expect(loginPanel).toContain('"/api/lookup/associate"')
    expect(loginPanel).toContain('splitChunks(logins, LINKED_REQUEST_SIZE)')
    expect(loginPanel).toContain('AbortController')
    expect(loginPanel).toContain('Stopped after ')
    expect(loginPanel).toContain('linkedCsv(rows, filter)')
  })

  test('the file input takes a .txt and nothing else', () => {
    expect(loginPanel).toContain('accept=".txt,text/plain"')
    expect(loginPanel).toMatch(/endsWith\("\.txt"\)/)
  })

  test('the account password is offered for a single login only, and is a masked field', () => {
    expect(loginPanel).toContain('accountPasswordFor(logins, password)')
    expect(loginPanel).toContain('logins.length === 1')
    expect(loginPanel).toContain('type="password"')
  })

  test('password mode asks the session route with the password in the body, masked, with a reveal', () => {
    expect(passwordPanel).toContain('"/api/lookup/password"')
    expect(passwordPanel).toContain('buildPasswordBody(')
    expect(passwordPanel).toContain('type={reveal ? "text" : "password"}')
    expect(passwordPanel).toContain('findLinkedTarget(')
    expect(passwordPanel).toContain('res.status === 408')
  })

  test('no password goes into the address bar or into browser storage', () => {
    for (const source of [page, loginPanel, passwordPanel, results]) {
      expect(source).not.toContain('localStorage')
      expect(source).not.toContain('sessionStorage')
      expect(source).not.toContain('URLSearchParams')
      expect(source).not.toContain('router.push')
      expect(source).not.toContain('window.history')
    }
    expect(passwordPanel).not.toMatch(/fetch\(`/)
    expect(passwordPanel).not.toContain('?password=')
  })
})
