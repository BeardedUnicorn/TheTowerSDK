import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SUB_MODULE_SLOT_LEVELS } from '../../src/knowledge/compartments/modules'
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

/**
 * The fixture keeps every effect id the save lists, slots the module has not opened included. A
 * module has two slots, then one more at each of `SUB_MODULE_SLOT_LEVELS`.
 */
const accounts: Record<string, Account> = Object.fromEntries(Object.entries(fixture.accounts).map(([name, account]) => [name, {
  ...account,
  selectedLabLevels: { range: 0, shockwave_size: account.labLevels?.shockwave_size ?? 0 },
  modules: account.modules!.map(module => ({
    ...module,
    substatEffectIds: module.substatEffectIds.slice(0, 2 + SUB_MODULE_SLOT_LEVELS.filter(level => module.level >= level).length),
  })),
}]))

const result = (row: Fixture['rows'][number]) =>
  computeInRunCardValue({ ...accounts[row.account]!, stat: row.stat, level: row.level })

describe('computeInRunCardValue', () => {
  it('reproduces every set-up card read', () => {
    const off = fixture.rows
      .map(row => ({ row, value: result(row)?.value }))
      .filter(({ row, value }) => value === undefined || !agrees(value, row.shown))
      .map(({ row, value }) => `${row.account} ${row.stat} L${row.level}: shown ${row.shown}, SDK ${value}`)
    expect(off).toEqual([])
    expect(fixture.rows.length).toBeGreaterThan(70)
  })

  it('is the Workshop screen\'s number for every stat', () => {
    expect(IN_RUN_CARD_RULE_BY_STAT).toEqual({})
    for (const row of fixture.rows) {
      const screen = computeWorkshopScreenValue({ ...accounts[row.account]!, stat: row.stat, level: row.level })!
      expect(result(row)!.value, row.stat).toBe(screen.value)
    }
  })

  it('caps Range softly: the Tier 14 set-up showed 98.38 m at level 79', () => {
    // 69.5 m with the Range card at level 7 (x1.45) is 100.775 m before the cap.
    const range = computeInRunCardValue({ ...accounts.a3!, stat: 'Range', level: 79 })!
    expect(range.value.toFixed(2)).toBe('98.38')
    expect(range.unread).toEqual([])
  })

  it('takes the Damage and Cash cards only when active', () => {
    const account = accounts.a3!
    const off = { ...account, cards: account.cards!.map(card => ({ ...card, active: false })) }
    const ratio = (stat: string, level: number) =>
      computeInRunCardValue({ ...account, stat, level })!.value / computeInRunCardValue({ ...off, stat, level })!.value
    expect(ratio('Damage', 1505)).toBeCloseTo(4, 9)
    expect(ratio('Cash Bonus', 149)).toBeCloseTo(2.4, 9)
  })

  it('names what the card shows that the input does not give', () => {
    const mines = computeInRunCardValue({ ...accounts.a1!, stat: 'Land Mine Damage', level: 70 })!
    expect(mines.unread.some(entry => /damage, not the Workshop percentage/.test(entry))).toBe(true)
    const skip = computeInRunCardValue({ ...accounts.a1!, stat: 'Enemy Attack Level Skip', level: 0 })!
    expect(skip.unread.some(entry => /battle condition/.test(entry))).toBe(true)
  })

  it('returns null where the workshop has no such upgrade', () => {
    expect(computeInRunCardValue({ stat: 'Cells', level: 10 })).toBeNull()
  })
})
