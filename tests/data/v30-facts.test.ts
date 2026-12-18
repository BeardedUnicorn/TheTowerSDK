import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  getNextUltimateWeaponPlusStoneCost,
  getNextUltimateWeaponStoneCost,
  ULTIMATE_WEAPON_UNLOCK_STONE_COSTS_BY_OWNED,
  UW_PLUS_UNLOCK_STONE_COSTS_BY_OWNED,
  uwStoneChartData,
  VAULT_V29_HARMONY,
} from '../../src/data'
import { CURRENT_GAME_VERSION, ULTIMATE_WEAPON_TOTAL_STONE_COST, UW_PLUS_UNLOCK_TOTAL_STONES } from '../../src/knowledge'
import { PLAYER_DATA_FIELDS_BY_DOMAIN } from '../../src/data/player-stats/fields.data'
import { findUltimateWeaponCatalogRow, PERK_IMPORT_CATALOG } from '../../src/save'

/**
 * What the SDK says about game v30, against what was read from it (facts/v30.0.0).
 *
 * The facts say where each value came from. This holds the SDK to the values that were read, and
 * holds it to saying nothing about the ones that were not: The Dome has unlock prices, a save
 * slot and maximum levels, and no stone ladder.
 */
const read = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../../facts/v30.0.0/${name}`, import.meta.url), 'utf8')) as T

interface UwFacts {
  gameVersion: string
  build: number
  unlockStoneCostsByOwned: { values: number[], build1301: number[] }
  plusUnlockStoneCostsByOwned: { values: number[], build1301: number[] }
  statMaxLevels: { theDome: Record<string, number> }
  plusMaxLevel: { theDome: Record<string, number> }
  theDome: {
    slot: { index: number }
    names: { weapon: { text: string }, plus: { text: string }, stats: Array<{ text: string }> }
    blockPercentByLevel: { values: number[] }
    perk: { index: number }
  }
  notRead: string[]
}
const uw = read<UwFacts>('ultimate-weapons.json')
const exportFields = read<{ newTopLevelFields: Array<{ name: string }> }>('export-fields.json')
const check = read<{ computed: { sameAsBuild1301: boolean }, vault: { newUpgrades: number[] } }>('game-files-check.json')

describe('game v30, as it was read', () => {
  it('is the build the timeline calls current', () => {
    expect(uw.gameVersion).toBe('v30.0.0')
    expect(uw.build).toBe(1320)
    expect(CURRENT_GAME_VERSION).toBe(uw.gameVersion)
  })

  it('prices the tenth weapon and its plus as the game does', () => {
    expect([...ULTIMATE_WEAPON_UNLOCK_STONE_COSTS_BY_OWNED]).toEqual(uw.unlockStoneCostsByOwned.values)
    expect([...UW_PLUS_UNLOCK_STONE_COSTS_BY_OWNED]).toEqual(uw.plusUnlockStoneCostsByOwned.values)
    // The nine rungs before v30 did not move.
    expect(uw.unlockStoneCostsByOwned.values.slice(0, 9)).toEqual(uw.unlockStoneCostsByOwned.build1301)
    expect(uw.plusUnlockStoneCostsByOwned.values.slice(0, 9)).toEqual(uw.plusUnlockStoneCostsByOwned.build1301)
    expect(getNextUltimateWeaponStoneCost(9)).toBe(3650)
    expect(getNextUltimateWeaponPlusStoneCost(9)).toBe(4800)
    expect(ULTIMATE_WEAPON_TOTAL_STONE_COST).toBe(uw.unlockStoneCostsByOwned.values.reduce((sum, n) => sum + n, 0))
    expect(UW_PLUS_UNLOCK_TOTAL_STONES).toBe(uw.plusUnlockStoneCostsByOwned.values.reduce((sum, n) => sum + n, 0))
  })

  it('names The Dome in the save slot the export gives it', () => {
    const row = findUltimateWeaponCatalogRow(uw.theDome.slot.index)
    expect(row).toMatchObject({ index: 9, name: uw.theDome.names.weapon.text, plusName: uw.theDome.names.plus.text })
    expect(uw.theDome.names.stats.map(stat => stat.text)).toEqual(['Block %', 'Amplification', 'Cooldown'])
  })

  it('records a Block % for every level up to the maximum the game gives', () => {
    const block = uw.theDome.blockPercentByLevel.values
    expect(block).toHaveLength(uw.statMaxLevels.theDome['Block %'] + 1)
    expect(block[0]).toBe(0.25)
    expect(block.at(-1)).toBe(0.8)
    expect([...block].sort((a, b) => a - b)).toEqual(block)
    expect(uw.statMaxLevels.theDome).toEqual({ 'Block %': 35, 'Amplification': 19, 'Cooldown': 25 })
    expect(uw.plusMaxLevel.theDome).toEqual({ Preservation: 10 })
  })

  it('gives The Dome the stone ladder game data v30.0.2 reads, and v30.0.0 did not', () => {
    expect(uw.notRead.join(' ')).toMatch(/stone cost of any level/)
    const dome = Object.values(uwStoneChartData).find(weapon => weapon.name === 'The Dome')
    expect(dome?.stats.map(stat => [stat.name, stat.levels.length - 1]))
      .toEqual([['Block %', 35], ['Amplification', 19], ['Cooldown', 25], ['Preservation', 10]])
    expect(dome?.stats[3].levels.at(-1)).toEqual({ level: 10, value: '11', cost: 2500 })
    const block = dome?.stats[0].levels
    expect([block?.[0], block?.at(-1)]).toEqual([
      { level: 0, value: '25%', cost: 'Unlock' }, { level: 35, value: '80%', cost: 350 },
    ])
    expect(dome?.stats[2].levels.at(-1)).toEqual({ level: 25, value: '50s', cost: 650 })
    expect(findUltimateWeaponCatalogRow(9)).toMatchObject({ maxLevel: null, plusMaxLevel: null, upgradeNames: null })
  })

  it('puts perk 29 in the catalog, now that game data v30.0.2 gives its text', () => {
    expect(uw.theDome.perk.index).toBe(29)
    expect(PERK_IMPORT_CATALOG.find(perk => perk.index === 29))
      .toMatchObject({ pool: 'ultimate_weapon', name: 'The Dome Cooldown -20%', maxLevel: 1 })
  })

  it('knows every save field v30 added', () => {
    const known = new Set(Object.values(PLAYER_DATA_FIELDS_BY_DOMAIN).flat().map(field => field.name))
    for (const field of exportFields.newTopLevelFields) {
      const decoded = `${field.name.charAt(0).toLowerCase()}${field.name.slice(1)}`
      expect(known.has(decoded), decoded).toBe(true)
    }
  })

  it('lists the vault upgrade v30 added, and only that one', () => {
    expect(check.vault.newUpgrades).toEqual([2400])
    expect(check.computed.sameAsBuild1301).toBe(true)
    expect(VAULT_V29_HARMONY.upgrades.find(upgrade => upgrade.vaultId === 2400)).toMatchObject({
      category: 'Gameplay', name: 'Perk Presets', levelCosts: [20], levelValues: [3], unit: 'plain',
    })
  })
})
