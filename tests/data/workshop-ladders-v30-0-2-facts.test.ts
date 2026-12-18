import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import enhancementCosts from '../../src/data/workshop/enhancement-costs.json'
import { WORKSHOP_DATA } from '../../src/data/workshop/table'

/*
 * The workshop table against game data v30.0.2 (facts/v30.0.2/workshop-ladders.json): every upgrade's value,
 * cash price and coin price at every level, and every enhancement's coin price at every level.
 *
 * Tolerances, and why: the game keeps values in single precision (the table writes them widened, 4.750000477),
 * and builds prices from single-precision constants widened to double (a 1.0815 level factor is 1.0814999342
 * in the game) where the table's prices come from exact decimals, so coin prices sit up to ~3.2e-6 apart and a
 * cash price can round one unit the other way. The table's enhancement costs are the game's rounded to 3 to 5
 * significant figures. At each stat's cap the game prices nothing; the table keeps the stored cash cost there
 * for 31 of the 48 (see the workshop reference test), so that one cell is not compared.
 */
type Category = 'attack' | 'defense' | 'utility'
interface FactUpgrade {
  index: number
  name: string
  maxLevel: number
  levels: { level: number, value: number, cash: number, coins: number }[]
}
interface FactEnhancement { index: number, name: string, maxLevel: number, coinCosts: number[] }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/workshop-ladders.json', import.meta.url), 'utf8')) as
  { gameVersion: string, enhancements: Record<Category, FactEnhancement[]> } & Record<Category, FactUpgrade[]>
const CATEGORIES: Category[] = ['attack', 'defense', 'utility']

/** The game's name where WORKSHOP_DATA keys the stat differently. */
const TABLE_KEY: Record<string, string> = {
  'Attack Range': 'Range', 'Defense %': 'Defense Percent', 'Thorn Damage': 'Thorns',
}
/** enhancement-costs.json's names, in the game's order per category. */
const ENHANCEMENT_KEYS: Record<Category, string[]> = {
  attack: ['Damage', 'Rend Armor', 'Critical Factor', 'Damage/Meter', 'Super Crit Mult', 'Attack Speed'],
  defense: ['Health', 'Health Regen', 'Defense Absolute', 'Land Mine Damage', 'Wall Health', 'Orb Size'],
  utility: ['Cash Bonus', 'Coin Bonus', 'Cells / Kill Bonus', 'Free Upgrades', 'Recovery Package', 'Enemy Level Skips'],
}
const PRICE_TOLERANCE = 4e-6
const VALUE_TOLERANCE = 1e-6

const near = (a: number, b: number, rel: number, abs = 0) => Math.abs(a - b) <= Math.max(abs, rel * Math.abs(b))

/** Half a unit in the last significant figure the table kept (at least 3). */
function halfUnit(x: number): number {
  const mantissa = x.toPrecision(15).replace(/e.*$/, '').replace('.', '').replace(/^-?0+/, '').replace(/0+$/, '')
  const digits = Math.max(mantissa.length, 3)
  return 0.5 * 10 ** (Math.floor(Math.log10(Math.abs(x))) - digits + 1)
}

describe('workshop ladders, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, covering every WORKSHOP_DATA stat once', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    const names = CATEGORIES.flatMap(c => facts[c].map(u => TABLE_KEY[u.name] ?? u.name))
    expect(names.sort()).toEqual(Object.keys(WORKSHOP_DATA).sort())
  })

  it.each(CATEGORIES)('%s: every level\'s value, cash price and coin price', category => {
    const problems: string[] = []
    for (const upgrade of facts[category]) {
      const name = TABLE_KEY[upgrade.name] ?? upgrade.name
      const rows = WORKSHOP_DATA[name]!
      expect(Object.keys(rows)).toHaveLength(upgrade.maxLevel + 1)
      for (const fact of upgrade.levels) {
        const row = rows[fact.level]!
        const where = `${name} level ${fact.level}`
        if (!near(row.value, fact.value, VALUE_TOLERANCE, 1e-12)) problems.push(`${where} value ${row.value} vs ${fact.value}`)
        if (!near(row.coins, fact.coins, PRICE_TOLERANCE)) problems.push(`${where} coins ${row.coins} vs ${fact.coins}`)
        // At the cap the game's price is 0 (nothing to buy); the table keeps the stored cash cost there.
        const atCap = fact.level === upgrade.maxLevel
        if (!atCap && !near(row.cash, fact.cash, PRICE_TOLERANCE, 1)) problems.push(`${where} cash ${row.cash} vs ${fact.cash}`)
      }
      expect(rows[upgrade.maxLevel]!.coins, name).toBe(0)
    }
    expect(problems).toEqual([])
  })

  it.each(CATEGORIES)('%s: every enhancement level\'s coin price, as the table rounds it', category => {
    const costs = (enhancementCosts as { costs: Record<string, number[]> }).costs
    facts.enhancements[category].forEach((enhancement, i) => {
      const table = costs[ENHANCEMENT_KEYS[category][i]!]!
      expect(table, enhancement.name).toHaveLength(enhancement.maxLevel)
      enhancement.coinCosts.forEach((game, level) => {
        const rounded = table[level]!
        expect(Math.abs(game - rounded) <= halfUnit(rounded) * (1 + 1e-9), `${enhancement.name} level ${level + 1}: ${rounded} vs ${game}`).toBe(true)
      })
    })
  })
})
