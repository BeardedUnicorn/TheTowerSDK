import { describe, expect, it } from 'vitest'
import {
  SHARED_CHART_REGISTRY, findChartByPathId, findChartsByRendererKey, getLookupCellByKeys,
  resolveCanonicalToolDataset, resolveCanonicalToolLookupTable, toSharedChartTablePreviewRows,
} from '../../src/charts'

// Upgrade stones only, typed out by hand so a changed ladder has to be changed here too.
// Ported from TmRxJD/TheTowerSDK 0.14.4, where they were frozen against its own ladders.
const fixtures = [
  ['spotlight', 'Spotlight', 'Multiplier', 20071, 'Angle', 29690, 'Quantity', 3725, 53486, 'Light Range', 37050, 90536],
  ['black_hole', 'Black Hole', 'Size', 2291, 'Duration', 5392, 'Cooldown', 2040, 9723, 'Consume', 19050, 28773],
  ['poison_swamp', 'Poison Swamp', 'Damage', 28716, 'Duration', 3500, 'Cooldown', 2010, 34226, 'Death Creep', 23800, 58026],
  ['golden_tower', 'Golden Tower', 'Multiplier', 8434, 'Duration', 14052, 'Cooldown', 4700, 27186, 'Golden Combo', 20070, 47256],
  ['chrono_field', 'Chrono Field', 'Duration', 5530, 'Speed', 2910, 'Cooldown', 1506, 9946, 'Chrono Loop', 16350, 26296],
  ['inner_land_mines', 'Inner Land Mines', 'Damage', 20817, 'Quantity', 425, 'Cooldown', 1800, 23042, 'Charged Mines', 18570, 41612],
  ['death_wave', 'Death Wave', 'Damage', 17591, 'Quantity', 2950, 'Cooldown', 8850, 29391, 'Kill Wall', 19050, 48441],
  ['smart_missiles', 'Smart Missiles', 'Damage', 29661, 'Quantity', 6966, 'Cooldown', 2550, 39177, 'Cover Fire', 12650, 51827],
  ['chain_lightning', 'Chain Lightning', 'Damage', 15710, 'Quantity', 655, 'Chance', 2010, 18375, 'Smite', 12650, 31025],
  ['the_dome', 'The Dome', 'Block %', 6300, 'Amplification', 5700, 'Cooldown', 6950, 18950, 'Preservation', 13750, 32700],
] as const

describe('Ultimate Weapons — Max Costs', () => {
  const key = 'uw-max-costs'
  it('has one searchable entry that needs no individual weapon argument', () => {
    const entry = findChartByPathId('ultimate-weapons:stone-costs:max-costs')
    expect(entry?.title).toBe('Ultimate Weapon Max Costs')
    expect(findChartsByRendererKey(key)).toEqual([entry])
    expect(SHARED_CHART_REGISTRY.filter(chart => /max costs/i.test(chart.title))).toEqual([entry])
    const chart = resolveCanonicalToolDataset(key, [])!
    expect(chart.title).toBe(entry?.title)
    expect(chart.rows).toHaveLength(11)
    expect(chart.columns.map(column => column.key)).toEqual([
      'weapon', 'stat1', 'cost1', 'stat2', 'cost2', 'stat3', 'cost3', 'base', 'plusStat', 'plus', 'total',
    ])
  })

  for (const [id, ...cells] of fixtures) {
    it(`renders all stats and upgrade-only totals for ${id}`, () => {
      const table = resolveCanonicalToolLookupTable(key, [])!
      const chart = resolveCanonicalToolDataset(key, [])!
      expect(toSharedChartTablePreviewRows(chart)).toContainEqual(cells)
      expect(table.columnIds.map(column => getLookupCellByKeys(table, id, column)?.value)).toEqual(cells)
    })
  }

  it('excludes weapon and UW+ unlocks and labs from the aggregate', () => {
    const table = resolveCanonicalToolLookupTable(key, [])!
    expect(['base', 'plus', 'total'].map(column => getLookupCellByKeys(table, 'total', column)?.value))
      .toEqual([263502, 192990, 456492])
  })

  it('is backed by a plus chart that prices The Dome too', () => {
    const plus = resolveCanonicalToolDataset('uw-plus-upgrades', [])!
    const dome = plus.rows.map(row => Object.values(row).map(String)).find(row => row.includes('The Dome'))
    expect(dome).toContain('Preservation')
    expect(dome).toContain('11')
  })
})
