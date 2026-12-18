import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { guardianUpgrades, unreleasedGuardianUpgrades } from '../../src/data/guardians/upgrades.data'
import {
  GUARDIAN_BASE_CHIPS,
  GUARDIAN_SHOP_CHIPS,
  GUARDIAN_SLOT_BIT_COST,
} from '../../src/knowledge/compartments/guardian'

/*
 * The Guardian chips against game data v30.0.2 (facts/v30.0.2/guardian-chips.json): every chip benefit's cap,
 * value at each level and bit price of each level, and the slot prices. guardianUpgrades counts levels from 1
 * (row k is the game's level k - 1) and puts on row k the price of reaching it.
 */
interface FactBenefit { index: number, name: string, maxLevel: number, values: number[], bitCosts: number[] }
interface FactChip { chipType: number, key: string, name: string, benefits: FactBenefit[] }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/guardian-chips.json', import.meta.url), 'utf8')) as
  { gameVersion: string, chips: FactChip[], slotCosts: number[], slotCostAfter: number }

type Rows = readonly Record<string, string | number | null>[]
/** guardianUpgrades table → its fields: [game chip, game benefit, value column, cost column, display scale]. */
const FIELDS: Record<keyof typeof guardianUpgrades, [string, string, string, string, number][]> = {
  attack: [
    ['Attack', 'Percentage', 'percentage', 'attackCost', 100],
    ['Attack', 'Cooldown', 'cooldown', 'cooldownCost', 1],
    ['Attack', 'Targets', 'targets', 'targetsCost', 1],
  ],
  ally: [
    ['Ally', 'Recovery Amount', 'recoveryAmount', 'recoveryCost', 100],
    ['Ally', 'Max Recovery', 'maxRecovery', 'maxRecoveryCost', 1],
    ['Ally', 'Cooldown', 'cooldown', 'cooldownCost', 1],
  ],
  bounty: [
    ['Bounty', 'Multiplier', 'multiplier', 'multiplierCost', 1],
    ['Bounty', 'Cooldown', 'cooldown', 'cooldownCost', 1],
    ['Bounty', 'Targets', 'targets', 'targetsCost', 1],
  ],
  fetch: [
    ['Fetch', 'Cooldown', 'cooldown', 'cooldownCost', 1],
    ['Fetch', 'Find Chance', 'findChance', 'findChanceCost', 100],
    ['Fetch', 'Double Find Chance', 'doubleFindChance', 'doubleFindChanceCost', 100],
  ],
  summon: [
    ['Summon', 'Cooldown', 'cooldown', 'cooldownCost', 1],
    ['Summon', 'Duration', 'duration', 'durationCost', 1],
    ['Summon', 'Cash Bonus', 'cashBonus', 'cashBonusCost', 1],
  ],
  scout: [
    ['Scout', 'Cooldown', 'cooldown', 'cooldownCost', 1],
    ['Scout', 'Range Bonus', 'rangeBonus', 'rangeBonusCost', 1],
    ['Scout', 'Duration', 'duration', 'durationCost', 1],
  ],
}
/** Chips the game defines that no SDK chip list names: three without prices, and the unreleased Repair. */
const NOT_IN_SDK = ['Catch', 'Scare', 'Rush', 'Repair']
const REPAIR: [string, string, string, string, number][] = [
  ['Repair', 'Health %', 'healthPercent', 'healthPercentCost', 100],
  ['Repair', 'Overheal %', 'overheal', 'overhealCost', 100],
  ['Repair', 'Cooldown', 'cooldown', 'cooldownCost', 1],
]

const parse = (cell: string | number) => typeof cell === 'number' ? cell : Number(/-?[\d.]+/.exec(cell)?.[0])
/** The game computes in single precision: 0.01 x 6 is 0.0599999986. */
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b))

function benefit(chip: string, name: string): FactBenefit {
  const found = facts.chips.find(c => c.name === chip)?.benefits.find(b => b.name === name)
  if (!found) throw new Error(`no ${chip} ${name} in the facts`)
  return found
}

describe('Guardian chips, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, with every SDK chip in it', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    const sdk = new Set<string>([...GUARDIAN_BASE_CHIPS, ...GUARDIAN_SHOP_CHIPS])
    expect(facts.chips.map(c => c.name).filter(n => !sdk.has(n))).toEqual(NOT_IN_SDK)
  })

  function expectLadders(rows: Rows, fields: [string, string, string, string, number][]) {
    for (const [chip, name, valueKey, costKey, scale] of fields) {
      const fact = benefit(chip, name)
      const filled = rows.filter(row => row[valueKey] !== null)
      expect(filled.length, `${chip} ${name}`).toBe(fact.maxLevel + 1)
      filled.forEach((row, level) => {
        const want = fact.values[level]! * scale
        expect(close(parse(row[valueKey]!), want), `${chip} ${name} level ${level}: ${row[valueKey]} vs ${want}`).toBe(true)
        expect(row[costKey], `${chip} ${name} level ${level} price`).toBe(level === 0 ? 0 : fact.bitCosts[level - 1])
      })
    }
  }

  it.each(Object.keys(FIELDS) as (keyof typeof guardianUpgrades)[])('%s: every level\'s value and price', table => {
    expectLadders(guardianUpgrades[table] as unknown as Rows, FIELDS[table])
  })

  it('repair (unreleased): every level\'s value and price', () => {
    expectLadders(unreleasedGuardianUpgrades.repair as unknown as Rows, REPAIR)
  })

  it('prices the 2nd and 3rd chip slots as the game does', () => {
    expect(GUARDIAN_SLOT_BIT_COST[2]).toBe(facts.slotCosts[0])
    expect(GUARDIAN_SLOT_BIT_COST[3]).toBe(facts.slotCosts[1])
  })
})
