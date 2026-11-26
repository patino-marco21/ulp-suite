import { describe, test, expect } from 'vitest'
import { countIdentities, groupLogins, handleStem, sameIdentity } from '@/lib/identity-groups'

// Every name below is made up: the repository is public.
describe('handleStem', () => {
  test.each([
    ['Maria.Lopez_77@mail.example', 'marialopez'],
    ['marialopez@other.example', 'marialopez'],
    ['maria-lopez', 'marialopez'],
    ['marialopez2024', 'marialopez'], // a number at the end is a suffix, not part of the name
    ['ab12cd34', 'ab12cd'],
    ['+15550100', ''],
  ])('%s is %j', (login, stem) => {
    expect(handleStem(login)).toBe(stem)
  })
})

describe('sameIdentity: one person written several ways', () => {
  test.each([
    ['marialopez@one.example', 'marialopez@two.example'], // another mail provider
    ['marialopez@one.example', 'maria.lopez@one.example'], // a separator
    ['marialopez27@one.example', 'marialopez09@one.example'], // a number
    ['marialopez@one.example', 'marialopes@one.example'], // one letter off in a long name
  ])('%s and %s are one identity', (a, b) => {
    expect(sameIdentity(a, b)).toBe(true)
  })

  test.each([
    ['john@one.example', 'john@two.example'], // a short name is shared by many people
    ['marialopez@one.example', 'mariagomez@one.example'], // two letters off
    ['marialopez@one.example', 'lopezmaria@one.example'],
    ['sam.ndike@one.example', 'janendike@one.example'], // containing a name is not being the same name
    ['ab12@one.example', 'ab12@two.example'],
  ])('%s and %s are not', (a, b) => {
    expect(sameIdentity(a, b)).toBe(false)
  })
})

describe('groupLogins', () => {
  const item = (login: string, extra = {}) => ({ login, ...extra })

  test('the first of a group leads, in the order given, and the others follow it', () => {
    const groups = groupLogins([
      item('marialopez@one.example'),
      item('other.person@one.example'),
      item('marialopez@two.example'),
      item('maria.lopez@three.example'),
    ])
    expect(groups.map(g => [g.lead.login, g.others.map(o => o.login)])).toEqual([
      ['marialopez@one.example', ['marialopez@two.example', 'maria.lopez@three.example']],
      ['other.person@one.example', []],
    ])
  })

  test('nothing to group is one group per item, and an empty list is no group', () => {
    expect(groupLogins([item('a@x.example'), item('b@x.example')])).toHaveLength(2)
    expect(groupLogins([])).toEqual([])
  })

  test('a long list is grouped in a moment', () => {
    const many = Array.from({ length: 4000 }, (_, i) => item(`person${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + (Math.floor(i / 26) % 26))}xyz${i % 7}@m${i}.example`))
    const t = Date.now()
    groupLogins(many)
    expect(Date.now() - t).toBeLessThan(2000)
  })
})

describe('countIdentities: how many different people a list of logins is', () => {
  test('one name written several ways is one person, every other login is another', () => {
    expect(countIdentities(['marialopez@one.example', 'marialopez@two.example', 'maria.lopez@three.example', 'other.person@one.example', 'john@one.example', 'john@two.example'])).toBe(4)
  })

  test('the same login twice is one, and nothing is none', () => {
    expect(countIdentities(['a@x.example', 'a@x.example'])).toBe(1)
    expect(countIdentities([])).toBe(0)
  })
})
