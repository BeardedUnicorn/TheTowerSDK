/**
 * The weapon Unlock a Random Ultimate Weapon gives. Run records here are made up.
 */
import { describe, expect, it } from 'vitest'
import { uwStoneChartData } from '../../src/data'
import { findGrantedUltimateWeapon, findGrantedUltimateWeaponStats, listUltimateWeaponCatalogRows } from '../../src/save'

const CHAIN_LIGHTNING = 0
const SMART_MISSILES = 1
const DEATH_WAVE = 2
const GOLDEN_TOWER = 5
const BLACK_HOLE = 7

describe('which weapon a finished run was given', () => {
  it.each([
    ['Chain Lightning', { destroyedByChainLightning: 12 }],
    ['Smart Missiles', { smartMissileDamage: '1.2e30' }],
    ['Death Wave', { taggedByDeathwave: 900 }],
    ['Chrono Field', { enemiesHitByChronoFieldThisRound: 40 }],
    ['Inner Land Mines', { innerLandMineDamage: 5 }],
    ['Golden Tower', { coinsFromGoldenTower: 1e9 }],
    ['Poison Swamp', { swampDamage: 3e20 }],
    ['Black Hole', { destroyedInBlackhole: 7 }],
    ['Spotlight', { destroyedInSpotlight: 700 }],
    ['The Dome', { TheDomeBlocked: 3e9 }],
  ])('names %s from what the run counted', (name, counted) => {
    expect(findGrantedUltimateWeapon({ tier: 7, wave: 2000, ...counted }, [])?.name).toBe(name)
  })

  it('looks past the weapons the account owns', () => {
    const run = { taggedByDeathwave: 900, coinsFromGoldenTower: 1e9, destroyedInBlackhole: 7 }
    expect(findGrantedUltimateWeapon(run, [DEATH_WAVE, GOLDEN_TOWER])?.index).toBe(BLACK_HOLE)
    expect(findGrantedUltimateWeapon(run, [DEATH_WAVE, GOLDEN_TOWER, BLACK_HOLE])).toBeNull()
  })

  it('says nothing for a run without one, or with two, which the perk cannot give', () => {
    expect(findGrantedUltimateWeapon({ tier: 7, smartMissileDamage: 0, taggedByDeathwave: null }, [])).toBeNull()
    expect(findGrantedUltimateWeapon({ smartMissileDamage: 5, taggedByDeathwave: 3 }, [])).toBeNull()
  })

  it('does not take Chain Lightning\'s damage counter as proof, since Smite writes there too', () => {
    expect(findGrantedUltimateWeapon({ chainLightningDamage: 1e30 }, [])).toBeNull()
    expect(findGrantedUltimateWeapon({ chainLightningDamage: 1e30, smartMissileDamage: 5 }, [])?.index).toBe(SMART_MISSILES)
  })
})

describe('how far upgraded that weapon comes', () => {
  const charts = Object.values(uwStoneChartData) as { name: string, stats: { name: string, levels: { level: number, value: string, cost: number | string }[] }[] }[]
  const listed = listUltimateWeaponCatalogRows().filter(row => row.name !== 'The Dome')

  it('is known for the nine weapons the wiki lists and not for The Dome', () => {
    expect(listed).toHaveLength(9)
    expect(findGrantedUltimateWeaponStats(9)).toBeNull()
    expect(findGrantedUltimateWeaponStats(12)).toBeNull()
    expect(findGrantedUltimateWeaponStats(CHAIN_LIGHTNING)).toMatchObject({ name: 'Chain Lightning', stats: [{ value: 46 }, { value: 3 }, { value: 15.5 }] })
  })

  it.each(listed.map(row => [row.name, row.index] as const))('has %s on its own stone ladder, at the price the wiki gives', (name, index) => {
    const granted = findGrantedUltimateWeaponStats(index)!
    const chart = charts.find(entry => entry.name === name)!
    let stones = 0
    for (const { stat, value, level } of granted.stats) {
      const { levels } = chart.stats.find(entry => entry.name === stat)!
      expect(Number.parseFloat(levels.find(row => row.level === level)!.value.replace('x', ''))).toBe(value)
      for (const row of levels) if (row.level > 0 && row.level <= level) stones += Number(row.cost)
    }
    expect(stones).toBe(granted.stoneValue)
  })
})
