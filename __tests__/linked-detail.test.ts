import { describe, test, expect } from 'vitest'
import { detailBody, detailCrumb, detailKey, detailTitle, formatMoment, sourceLabel, type DetailStep } from '@/lib/linked-detail'

// Every name, site and password below is synthetic: the repository is public.
const PW = 'Sup3rSecretPw'

describe('detailTitle: what the page says it is showing', () => {
  test('rows of a login, on a site, with a password; a site; a password', () => {
    expect(detailTitle({ kind: 'rows', login: 'alice_w' })).toBe('Every stored row of alice_w')
    expect(detailTitle({ kind: 'rows', login: 'alice_w', site: 'example-site.test' })).toBe('Rows of alice_w on example-site.test')
    expect(detailTitle({ kind: 'rows', login: 'alice_w', password: PW })).toBe('Rows of alice_w with this password')
    expect(detailTitle({ kind: 'site', login: 'alice_w', site: 'example-site.test' })).toBe('example-site.test')
    expect(detailTitle({ kind: 'password', login: 'alice_w', password: PW })).toBe('Who uses this password')
  })
})

describe('detailCrumb: one short word for the trail above the view', () => {
  test('a site is its name, a password is just "Password" (the value is not repeated in the trail), rows say whose and where', () => {
    expect(detailCrumb({ kind: 'site', login: 'alice_w', site: 'example-site.test' })).toBe('example-site.test')
    expect(detailCrumb({ kind: 'password', login: 'alice_w', password: PW })).toBe('Password')
    expect(detailCrumb({ kind: 'rows', login: 'alice_w' })).toBe('All rows')
    expect(detailCrumb({ kind: 'rows', login: 'alice_w', site: 'example-site.test' })).toBe('Rows on example-site.test')
    expect(detailCrumb({ kind: 'rows', login: 'alice_w', password: PW })).toBe('Rows with a password')
  })
})

describe('detailKey: one request per thing shown', () => {
  test('two steps that show the same thing have the same key, and a different login, site or password has another', () => {
    const a: DetailStep = { kind: 'site', login: 'alice_w', site: 'example-site.test' }
    expect(detailKey(a)).toBe(detailKey({ ...a }))
    expect(detailKey(a)).not.toBe(detailKey({ ...a, login: 'bob' }))
    expect(detailKey(a)).not.toBe(detailKey({ ...a, site: 'other.test' }))
    expect(detailKey({ kind: 'password', login: 'alice_w', password: PW })).not.toBe(detailKey({ kind: 'password', login: 'alice_w', password: `${PW}2` }))
    expect(detailKey({ kind: 'rows', login: 'alice_w' })).not.toBe(detailKey({ kind: 'rows', login: 'alice_w', site: 'example-site.test' }))
  })
})

describe('detailBody: the request that fills a view of rows', () => {
  test('only what the step names is sent', () => {
    expect(detailBody({ kind: 'rows', login: 'alice_w' })).toEqual({ login: 'alice_w' })
    expect(detailBody({ kind: 'rows', login: 'alice_w', site: 'example-site.test', password: PW })).toEqual({ login: 'alice_w', site: 'example-site.test', password: PW })
    expect(detailBody({ kind: 'site', login: 'alice_w', site: 'example-site.test' })).toEqual({ login: 'alice_w', site: 'example-site.test' })
    expect(detailBody({ kind: 'password', login: 'alice_w', password: PW })).toEqual({ login: 'alice_w', password: PW })
  })
})

describe('what a row shows', () => {
  test('the source is the breach name when there is one, else the file; the moment is the day and the minute', () => {
    expect(sourceLabel({ breach_name: 'Example breach', source_file: 'batch-1' })).toBe('Example breach')
    expect(sourceLabel({ breach_name: '', source_file: 'batch-1' })).toBe('batch-1')
    expect(sourceLabel({ breach_name: '', source_file: '' })).toBe('—')
    expect(formatMoment('2026-05-05 10:23:45')).toBe('2026-05-05 10:23')
    expect(formatMoment('')).toBe('—')
  })
})
