/**
 * The address a domain in the tables opens (design: docs/superpowers/specs/2026-11-21-mark-display-and-open-link-design.md): the front page of the host the
 * counts name, over https. A domain's arrow uses only the host. What a person pasted can be a whole URL, with a path or a query that holds a login and a
 * password (a credential line is `url:login:password`), and opening that page would send it to the site; the counts drop the path of an entry as well.
 *
 * A path's arrow (`pageUrl`, asked for by the owner on 2026-12-05: every path and URL shown as data opens its page) opens the page itself, but the link is
 * built again from checked parts and never copied: the scheme is read and replaced by https, the host must be a plain host, the query string and the fragment
 * are dropped, and a path that is not an ordinary path gets no link at all.
 */

/** Characters that cannot be in a plain host. `new URL` would drop a tab or a newline and take the rest, so they are refused before it is asked. */
const NOT_IN_A_HOST = /[\s\u0000-\u001f\u007f/\\?#@:%<>[\]()"'`|^{}]/

/** The URL to open for `host`, or null when it is not a plain host (then the table shows no link). */
export function siteUrl(host: string): string | null {
  if (host === '' || NOT_IN_A_HOST.test(host)) return null
  try {
    const url = new URL(`https://${host}/`)
    const plain = url.protocol === 'https:' && url.username === '' && url.password === '' && url.port === '' && url.search === '' && url.hash === '' && url.pathname === '/'
    return plain ? url.href : null
  } catch {
    return null
  }
}

/** Text longer than this is not an address; a path longer than this gets no link. */
const MAX_ADDRESS_LENGTH = 2048
const MAX_PATH_LENGTH = 1024

/** What a path must not hold: whitespace, a control character or a backslash (`new URL` would quietly change or drop them). */
const NOT_IN_A_PATH = /[\s\u0000-\u001f\u007f\\]/
/**
 * The shapes of the stored tails of passwords and of lines that were not split: a doubled slash, a star right after a slash, and a colon anywhere (a credential
 * line is `url:login:password`, so a colon in a path may be the start of a login). A real path with a colon in it gets no arrow: that costs a link, where the
 * other way costs a password sent to a site.
 */
const NOT_A_PATH = /\/\/|\/\*|:/
const PATH_CHARACTERS = /^\/[A-Za-z0-9._~!$&'()*+,;=@%/-]*$/

/**
 * The page to open for an address: `host/path`, or a whole URL as a table stores it, or a host alone (then the front page). Always an https URL built from the
 * parts that were checked: the host (a plain host, as `siteUrl` takes it) and the path, with the scheme replaced, the query string and the fragment dropped
 * and what is not ASCII percent-encoded. Null, so that the table shows no link, when the scheme is not http or https (a script, a data URL, a file), when the
 * host is not plain (a login before it, a port, a space), or when the path is not an ordinary path.
 */
export function pageUrl(address: string): string | null {
  const text = address.trim()
  if (text === '' || text.length > MAX_ADDRESS_LENGTH) return null

  let rest = text
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text)
  if (scheme) {
    if (!/^https?$/i.test(scheme[1])) return null
    rest = text.slice(scheme[0].length)
  }

  const end = rest.search(/[/?#]/)
  const host = end === -1 ? rest : rest.slice(0, end)
  if (siteUrl(host) === null) return null

  let path = '/'
  const tail = end === -1 ? '' : rest.slice(end)
  if (tail.startsWith('/')) {
    const stop = tail.search(/[?#]/)
    path = stop === -1 ? tail : tail.slice(0, stop)
  }
  if (path.length > MAX_PATH_LENGTH || NOT_IN_A_PATH.test(path) || NOT_A_PATH.test(path)) return null

  let encoded: string
  try {
    encoded = encodeURI(path)
  } catch {
    return null // a lone surrogate
  }
  if (!PATH_CHARACTERS.test(encoded)) return null

  try {
    const url = new URL(`https://${host}${encoded}`)
    const plain = url.protocol === 'https:' && url.username === '' && url.password === '' && url.port === '' && url.search === '' && url.hash === ''
    return plain ? url.href : null
  } catch {
    return null
  }
}
