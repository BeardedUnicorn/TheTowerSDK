import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { uwStoneChartData } from '../../src/data/ultimate-weapons/stones.data'
import { ULTIMATE_WEAPON_PLUS_STAT } from '../../src/knowledge/compartments/ultimate-weapons'

/*
 * Every weapon's plus stone ladder against game data v30.0.2 (facts/v30.0.2/ultimate-weapons.json).
 *
 * The game prices a plus level from one of five tables chosen by weapon: three shared trees, Golden
 * Tower's own and The Dome's own. The nine older ladders here were written before the game was read
 * for them; agreeing level for level is what makes The Dome's Preservation, read the same way,
 * trustworthy.
 */
interface PlusCosts { id: number, internalName: string, costs: number[] }
const facts: { gameVersion: string, plusStoneCostsByLevel: PlusCosts[], theDome: { plus: { activationsKeptByLevel: number[] } } }
  = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/ultimate-weapons.json', import.meta.url), 'utf8'))

/** The game's weapon id -> this catalog's key. */
const WEAPON_KEY = [
  'chain_lightning', 'smart_missiles', 'death_wave', 'chrono_field', 'inner_land_mines',
  'golden_tower', 'poison_swamp', 'black_hole', 'spotlight', 'the_dome',
] as const

describe('ultimate weapon plus ladders, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, one ladder per weapon', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(facts.plusStoneCostsByLevel.map(row => row.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it.each(facts.plusStoneCostsByLevel.map(row => [WEAPON_KEY[row.id], row] as const))(
    '%s plus costs what the game asks at every level', (key, row) => {
      const weapon = uwStoneChartData[key]
      const plus = weapon.stats.find(stat => stat.name === ULTIMATE_WEAPON_PLUS_STAT[weapon.name])
      expect(plus, `${weapon.name} has its plus in the ladder`).toBeDefined()
      const costs = plus!.levels.filter(level => level.level > 0).map(level => level.cost)
      expect(costs).toEqual(row.costs)
    })

  it('gives Preservation the activations the game keeps: its level plus one', () => {
    const preservation = uwStoneChartData.the_dome.stats.find(stat => stat.name === 'Preservation')!
    expect(preservation.levels.map(level => Number(level.value))).toEqual(facts.theDome.plus.activationsKeptByLevel)
  })
})
