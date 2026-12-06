import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, test, expect } from 'vitest'
import { pageUrl, siteUrl } from '@/lib/site-url'
import { SiteLink } from '@/components/site-link'

const source = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8')

describe('siteUrl — the address a domain opens', () => {
  test('is the front page of the host over https', () => {
    expect(siteUrl('corp.example')).toBe('https://corp.example/')
    expect(siteUrl('app.eu.corp.example')).toBe('https://app.eu.corp.example/')
    expect(siteUrl('203.0.113.7')).toBe('https://203.0.113.7/')
    expect(siteUrl('xn--mnchen-3ya.example')).toBe('https://xn--mnchen-3ya.example/')
  })

  test('is null for anything that is not a plain host, so a pasted line can never carry a path, a login or a scheme into the link', () => {
    for (const bad of [
      '', ' ', 'corp example', 'corp.example/login', 'corp.example/login:bob:secret', 'corp.example?next=1', 'corp.example#top', 'corp.example:8443',
      'bob@corp.example', 'bob:secret@corp.example', 'https://corp.example', 'javascript:alert(1)', 'data:text/html,x', '//corp.example', 'corp.example\\x',
      '<corp.example>', 'corp.example\n', '%00.example',
    ]) {
      expect(siteUrl(bad), JSON.stringify(bad)).toBeNull()
    }
  })

  test('the result is always an https origin with nothing after the slash', () => {
    for (const host of ['a.example', 'b.c.example', '1.2.3.4']) {
      const url = new URL(siteUrl(host)!)
      expect(url.protocol).toBe('https:')
      expect([url.username, url.password, url.port, url.search, url.hash, url.pathname]).toEqual(['', '', '', '', '', '/'])
    }
  })
})

describe('pageUrl — the address a path, or a URL in a table, opens', () => {
  test('is the page on the site over https: the host and the path, and nothing else', () => {
    expect(pageUrl('corp.example/login')).toBe('https://corp.example/login')
    expect(pageUrl('app.corp.example/account/settings')).toBe('https://app.corp.example/account/settings')
    expect(pageUrl('corp.example/users/sign_in')).toBe('https://corp.example/users/sign_in')
    expect(pageUrl('corp.example/a-b_c.d~e')).toBe('https://corp.example/a-b_c.d~e')
  })

  test('takes a whole URL as the table stores it: the scheme is read and then the link is built again over https, www. is kept, the query and the fragment are dropped', () => {
    expect(pageUrl('http://corp.example/login')).toBe('https://corp.example/login')
    expect(pageUrl('HTTPS://WWW.Corp.Example/Login/?next=/admin&token=abc#top')).toBe('https://www.corp.example/Login/')
    expect(pageUrl('https://corp.example/path?x=1')).toBe('https://corp.example/path')
    expect(pageUrl('https://corp.example/path#frag')).toBe('https://corp.example/path')
  })

  test('is the front page for a host alone, with or without a scheme, a slash or a query', () => {
    expect(pageUrl('corp.example')).toBe('https://corp.example/')
    expect(pageUrl('https://corp.example')).toBe('https://corp.example/')
    expect(pageUrl('https://corp.example/')).toBe('https://corp.example/')
    expect(pageUrl('https://corp.example?x=1')).toBe('https://corp.example/')
  })

  test('encodes what is not plain ASCII, so a path of another alphabet still opens', () => {
    expect(pageUrl('corp.example/über')).toBe('https://corp.example/%C3%BCber')
  })

  test('is null for a scheme that is not http or https, so a pasted line can never open a script, a data URL or a file', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt://x', 'data:text/html,x', 'ftp://corp.example/file', 'file:///etc/passwd', 'chrome://settings', 'mailto:a@corp.example', 'view-source:https://corp.example']) {
      expect(pageUrl(bad), bad).toBeNull()
    }
  })

  test('is null when the host is not a plain host: a login before it, a port, a space, a path where the host should be', () => {
    for (const bad of ['', ' ', 'bob@corp.example/login', 'bob:secret@corp.example/login', 'corp.example:8443/login', 'corp example/login', '/login', '//corp.example/login', 'https:///login', 'https://', '%00.example/x']) {
      expect(pageUrl(bad), JSON.stringify(bad)).toBeNull()
    }
  })

  test('is null for a path that is not an ordinary path: a doubled slash, a star after a slash, a colon anywhere (a credential line is url:login:password), a space, a control character', () => {
    for (const bad of ['corp.example//corp.example', 'corp.example/::pw123', 'corp.example/:pw', 'corp.example/*', 'corp.example/login:bob:secret', 'corp.example/a:b', 'corp.example/x:pass', 'corp.example/a b', 'corp.example/a\tb', 'corp.example/a\nb', 'corp.example/a\\b', 'corp.example/a//b']) {
      expect(pageUrl(bad), JSON.stringify(bad)).toBeNull()
    }
  })

  test('is null for text that is too long to be an address', () => {
    expect(pageUrl(`corp.example/${'a'.repeat(3000)}`)).toBeNull()
    expect(pageUrl(`corp.example/${'a'.repeat(500)}`)).not.toBeNull()
  })

  test('the result is always an https URL with no login, no port, no query and no fragment, and the same host as was asked for', () => {
    for (const address of ['corp.example/login', 'https://www.corp.example/a/b/?q=1#x', 'app.corp.example', '203.0.113.7/admin']) {
      const url = new URL(pageUrl(address)!)
      expect(url.protocol).toBe('https:')
      expect([url.username, url.password, url.port, url.search, url.hash]).toEqual(['', '', '', '', ''])
      expect(address).toContain(url.hostname.replace(/^www\./, ''))
    }
  })

  test('agrees with siteUrl for a host alone', () => {
    for (const host of ['corp.example', 'app.eu.corp.example', '203.0.113.7']) expect(pageUrl(host)).toBe(siteUrl(host))
  })
})

describe('SiteLink — the arrow beside a domain', () => {
  const link = (props: Parameters<typeof SiteLink>[0]) => renderToStaticMarkup(createElement(SiteLink, props))

  test('is a real link that opens a new tab and tells the opened site nothing about this app', () => {
    const out = link({ host: 'corp.example' })
    expect(out).toContain('<a ')
    expect(out).toContain('href="https://corp.example/"')
    expect(out).toContain('target="_blank"')
    expect(out).toContain('rel="noopener noreferrer"')
    expect(out).toContain('referrerPolicy="no-referrer"')
    expect(out).toContain('lucide-arrow-up-right')
  })

  test('has a name for assistive tools and a tooltip that say which site and that it opens a new tab', () => {
    const out = link({ host: 'corp.example' })
    expect(out).toContain('aria-label="Open corp.example in a new tab"')
    expect(out).toContain('title="Open corp.example in a new tab"')
  })

  test('is not a button, so it can sit in a row whose own button count the tests pin', () => {
    expect(link({ host: 'corp.example' })).not.toContain('<button')
  })

  test('with a label it shows the words next to the arrow', () => {
    const out = link({ host: 'corp.example', label: 'Open site' })
    expect(out).toContain('Open site')
    expect(out).toContain('aria-label="Open corp.example in a new tab"')
  })

  test('is nothing at all for a host that is not a plain host', () => {
    expect(link({ host: '' })).toBe('')
    expect(link({ host: 'corp.example/login' })).toBe('')
  })

  test('with an address it opens that page, named for the address, and is nothing for an address that is not an ordinary one', () => {
    const out = link({ address: 'app.corp.example/signin' })
    expect(out).toContain('href="https://app.corp.example/signin"')
    expect(out).toContain('aria-label="Open app.corp.example/signin in a new tab"')
    expect(out).toContain('target="_blank"')
    expect(out).toContain('rel="noopener noreferrer"')
    expect(out).toContain('referrerPolicy="no-referrer"')
    expect(link({ address: 'corp.example/::pw' })).toBe('')
    expect(link({ address: 'javascript:alert(1)' })).toBe('')
    expect(link({ address: '' })).toBe('')
  })

  test('a host still opens the front page, and never a path, however it is given', () => {
    expect(link({ host: 'corp.example/login' })).toBe('')
    expect(link({ host: 'corp.example' })).toContain('href="https://corp.example/"')
  })

  test('its click stops at the link: the row it sits in opens its detail on a click, which an arrow must not do', () => {
    expect(source('components/site-link.tsx')).toContain('onClick={event => event.stopPropagation()}')
  })
})
