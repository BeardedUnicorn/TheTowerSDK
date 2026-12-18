import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { WORKSHOP_DATA } from '../../src/data/workshop/table'
import { WORKSHOP_UNLOCK_ROWS } from '../../src/data/workshop/unlocks'

/*
 * The workshop against game data v30.0.2 (facts/v30.0.2/workshop.json): every upgrade's coin cap, each
 * category's unlock prices, and the enhancement caps (also in facts/v29.2.0/workshop-enhancement-caps.json).
 * Per-level prices and values are not in the facts; WORKSHOP_DATA's level count is what is compared.
 */
type Category = 'attack' | 'defense' | 'utility'
interface FactCategory {
  upgrades: { index: number, name: string, maxLevel: number }[]
  unlockCosts: number[]
  enhancements: { index: number, name: string, maxLevel: number, baseCoinCost: number }[]
  enhancementUnlockSpend: number[]
}
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/workshop.json', import.meta.url), 'utf8')) as
  { gameVersion: string } & Record<Category, FactCategory>
const CATEGORIES: Category[] = ['attack', 'defense', 'utility']

/** The game's display name where WORKSHOP_DATA keys the stat differently. */
const TABLE_KEY: Record<string, string> = {
  'Attack Range': 'Range', 'Defense %': 'Defense Percent', 'Thorn Damage': 'Thorns',
}

describe('workshop, as game data v30.0.2 has it', () => {
  it('reads facts for the right build, with every WORKSHOP_DATA stat in it once', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    const named = CATEGORIES.flatMap(c => facts[c].upgrades.map(u => TABLE_KEY[u.name] ?? u.name))
    expect(named.sort()).toEqual(Object.keys(WORKSHOP_DATA).sort())
  })

  it.each(CATEGORIES)('%s: each upgrade has a table row for every level to the game\'s cap', category => {
    for (const upgrade of facts[category].upgrades) {
      const key = TABLE_KEY[upgrade.name] ?? upgrade.name
      expect(Object.keys(WORKSHOP_DATA[key]).length - 1, key).toBe(upgrade.maxLevel)
    }
  })

  it.each(CATEGORIES)('%s: unlock buttons cost what the game asks, in order', category => {
    const rows = WORKSHOP_UNLOCK_ROWS.filter(row => row.category === category).sort((a, b) => a.order - b.order)
    expect(rows.map(row => row.coins)).toEqual(facts[category].unlockCosts)
  })

  it('caps every enhancement as v29.2.0 did, starting each at 5 billion coins', () => {
    const v29 = JSON.parse(readFileSync(new URL('../../facts/v29.2.0/workshop-enhancement-caps.json', import.meta.url), 'utf8'))
    for (const category of CATEGORIES) {
      expect(facts[category].enhancements.map(e => e.maxLevel)).toEqual(Object.values(v29[category]))
      expect(new Set(facts[category].enhancements.map(e => e.baseCoinCost))).toEqual(new Set([5e9]))
    }
  })
})
