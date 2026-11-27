import { describe, test, expect } from 'vitest'
import { formatMoment, rowsBody, rowsKey, sourceLabel } from '@/lib/linked-detail'

// Every name, site and password below is synthetic: the repository is public.
const PW = 'Sup3rSecretPw'

describe('rowsBody: the request that fills a table of stored rows', () => {
  test('only what the query names is sent', () => {
    expect(rowsBody({ login: 'alice_w' })).toEqual({ login: 'alice_w' })
    expect(rowsBody({ login: 'alice_w', site: 'example-site.test', password: PW })).toEqual({ login: 'alice_w', site: 'example-site.test', password: PW })
    expect(rowsBody({ login: 'alice_w', site: '', password: '' })).toEqual({ login: 'alice_w' })
  })
})

describe('rowsKey: one request per thing shown', () => {
  test('the same query has the same key, and a different login, site or password has another', () => {
    const a = { login: 'alice_w', site: 'example-site.test' }
    expect(rowsKey(a)).toBe(rowsKey({ ...a }))
    expect(rowsKey(a)).not.toBe(rowsKey({ ...a, login: 'bob' }))
    expect(rowsKey(a)).not.toBe(rowsKey({ ...a, site: 'other.test' }))
    expect(rowsKey({ login: 'alice_w', password: PW })).not.toBe(rowsKey({ login: 'alice_w', password: `${PW}2` }))
    expect(rowsKey({ login: 'alice_w' })).not.toBe(rowsKey({ login: 'alice_w', site: 'example-site.test' }))
  })
})

describe('sourceLabel and formatMoment: what a stored row says about where and when', () => {
  test('the breach name is preferred to the file, and a row with neither says so', () => {
    expect(sourceLabel({ breach_name: 'Some Breach', source_file: 'a.txt' })).toBe('Some Breach')
    expect(sourceLabel({ breach_name: '', source_file: 'a.txt' })).toBe('a.txt')
    expect(sourceLabel({ breach_name: '', source_file: '' })).toBe('—')
  })

  test('a moment is its day and minute, and nothing is a dash', () => {
    expect(formatMoment('2026-11-20 10:15:33')).toBe('2026-11-20 10:15')
    expect(formatMoment('')).toBe('—')
  })
})
