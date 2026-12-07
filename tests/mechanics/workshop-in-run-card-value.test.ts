import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { computeInRunCardValue, computeWorkshopScreenValue, IN_RUN_CARD_RULE_BY_STAT } from '../../src/mechanics'
import type { WorkshopScreenInput } from '../../src/mechanics'

/**
 * In-run upgrade cards at a battle's set-up, read by TowerCollect on game build 1301.
 *
 * `fixtures/mechanics/in-run-card-values.fixtures.json` holds each card the set-up pass read
 * (once per account, stat, level and text) with the account inputs from the battle's first export
 * copy. Only the values the test needs are kept: no run rows.
 */
type Account = Omit<WorkshopScreenInput, 'stat' | 'level'>
interface Fixture {
  accounts: Record<string, Account>
  rows: { account: string, tier: number, stat: string, level: number, shown: string }[]
}

const fixture = JSON.parse(
  readFileSync(new URL('../../fixtures/mechanics/in-run-card-values.fixtures.json', import.meta.url), 'utf8'),
) as Fixture

const SCALE: Record<string, number> = { '': 1, 'K': 1e3, 'M': 1e6, 'B': 1e9, 'T': 1e12 }

/** Whether `value`, cut or rounded to the digits `shown` carries, prints as `shown`. */
function agrees(value: number, shown: string): boolean {
  const match = /(\d[\d,]*)(?:\.(\d+))?\s*([KMBT]?)/.exec(shown)
  if (!match) return false
  const scale = SCALE[match[3] ?? '']!
  const step = 10 ** -(match[2]?.length ?? 0) * scale
  const printed = Number(`${match[1]!.replaceAll(',', '')}${match[2] ? `.${match[2]}` : ''}`) * scale
  const tolerance = step * 1e-6
  return Math.abs(value - printed) <= step / 2 + tolerance || (value >= printed - tolerance && value < printed + step)
}

const result = (row: Fixture['rows'][number]) =>
  computeInRunCardValue({ ...fixture.accounts[row.account]!, stat: row.stat, level: row.level })

describe('computeInRunCardValue', () => {
  it('reproduces every set-up card read', () => {
    const off = fixture.rows
      .map(row => ({ row, value: result(row)?.value }))
      .filter(({ row, value }) => value === undefined || !agrees(value, row.shown))
      .map(({ row, value }) => `${row.account} ${row.stat} L${row.level}: shown ${row.shown}, SDK ${value}`)
    expect(off).toEqual([])
    expect(fixture.rows.length).toBeGreaterThan(70)
  })

  it('adds what the Workshop screen leaves out for each in-run rule', () => {
    for (const stat of Object.keys(IN_RUN_CARD_RULE_BY_STAT)) {
      const rows = fixture.rows.filter(row => row.stat === stat)
      expect(rows.length, stat).toBeGreaterThan(0)
      // Each rule is needed: the Workshop screen's number misses at least one read.
      const missed = rows.filter(row => {
        const screen = computeWorkshopScreenValue({ ...fixture.accounts[row.account]!, stat: row.stat, level: row.level })
        return !screen || !agrees(screen.value, row.shown)
      })
      expect(missed.length, stat).toBeGreaterThan(0)
    }
  })

  it('takes the Damage and Cash cards only when active', () => {
    const account = fixture.accounts.a3!
    const off = { ...account, cards: account.cards!.map(card => ({ ...card, active: false })) }
    const screen = computeWorkshopScreenValue({ ...off, stat: 'Damage', level: 1505 })!
    expect(computeInRunCardValue({ ...off, stat: 'Damage', level: 1505 })!.value).toBe(screen.value)
    expect(computeInRunCardValue({ ...account, stat: 'Damage', level: 1505 })!.value).toBeCloseTo(screen.value * 4, 6)
    expect(computeInRunCardValue({ ...account, stat: 'Cash Bonus', level: 149 })!.formula).toMatch(/Cash card/)
  })

  it('names the in-run sources it does not settle', () => {
    const range = computeInRunCardValue({ ...fixture.accounts.a3!, stat: 'Range', level: 79 })!
    expect(range.unread.some(entry => entry.startsWith('in-run:'))).toBe(true)
    const lms = computeInRunCardValue({ ...fixture.accounts.a1!, stat: 'Land Mine Damage', level: 70 })!
    expect(lms.unread.some(entry => /damage, not the Workshop percentage/.test(entry))).toBe(true)
  })

  it('returns null where the Workshop screen has no formula', () => {
    expect(computeInRunCardValue({ stat: 'Knockback Force', level: 10 })).toBeNull()
  })
})
