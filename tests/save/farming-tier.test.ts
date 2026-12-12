import { describe, expect, it } from 'vitest'

import { rankFarmingTiersFromSave } from '../../src/save/farming-tier/rank'
import { PLANNING_HISTORY, PLANNING_SAVE } from '../helpers/planning-fixture'

/**
 * Ranking farming tiers on the trimmed tier-7 account the planning tools are tested on. Its own
 * runs fix the farm tier and the seconds a wave takes; other tiers are priced at waves given here.
 */
const SOURCES = { save: PLANNING_SAVE, snapshots: PLANNING_HISTORY }

/** Tier coin bonus, from the wiki "Tiers" table. */
const WIKI_TIER_COIN_BONUS: Record<number, number> = { 7: 5.8, 8: 6.6 }

describe('which tier earns the most an hour', () => {
  const ranking = rankFarmingTiersFromSave({ ...SOURCES, deathWaves: { 8: 1800, 9: 1400 }, tiers: [6, 7, 8, 9] })!

  it('reads the farm tier at the account\'s measured coins per hour', () => {
    expect(ranking.farmTier).toBe(7)
    const farm = ranking.rows.find(row => row.tier === 7)!
    expect(farm.waveSource).toBe('runs')
    expect(farm.coinsPerHour / ranking.measuredCoinsPerHour).toBeCloseTo(1, 9)
    expect(farm.relativeToFarmTier).toBeCloseTo(1, 9)
  })

  it('ranks best first and names the best', () => {
    const rates = ranking.rows.map(row => row.coinsPerHour)
    expect(rates).toEqual([...rates].sort((a, b) => b - a))
    expect(ranking.best).toBe(ranking.rows[0].tier)
    expect(ranking.rows.find(row => row.tier === 8)!.waveSource).toBe('given')
  })

  it('times a run by the account\'s own seconds per wave', () => {
    for (const row of ranking.rows) expect(row.hoursPerRun).toBeCloseTo((row.wave * ranking.secondsPerWave) / 3600, 6)
  })

  it('does not give a tier a wave it has no source for', () => {
    expect(ranking.notRanked).toEqual([{ tier: 6, reason: expect.stringMatching(/deathWaves|simulateMissing/) }])
  })

  it('pays tier 8 over tier 7 at the same wave by exactly the tier coin bonus', () => {
    // Tiers 7 and 8 share an enemy mix in the coin model (ordinaryCoinWeightAtTier 0.32 on both),
    // so the tier coin bonus is the only difference. Tier 9's mix pays less per kill (0.24), so
    // it is not held to the bare bonus ratio.
    const farmWave = ranking.rows.find(row => row.tier === 7)!.wave
    const same = rankFarmingTiersFromSave({ ...SOURCES, deathWaves: { 7: farmWave, 8: farmWave }, tiers: [7, 8] })!
    const rate = (tier: number) => same.rows.find(row => row.tier === tier)!.coinsPerHour
    expect(Math.abs(rate(8) / rate(7) / (WIKI_TIER_COIN_BONUS[8] / WIKI_TIER_COIN_BONUS[7]) - 1)).toBeLessThan(0.001)
  })

  it('pays less an hour for the same tier stopped earlier only through the wave, not the clock', () => {
    const short = rankFarmingTiersFromSave({ ...SOURCES, deathWaves: { 7: 1000 }, tiers: [7] })!.rows[0]
    expect(short.waveSource).toBe('given')
    expect(short.hoursPerRun).toBeCloseTo((1000 * ranking.secondsPerWave) / 3600, 6)
  })

  it('returns null for a save with no farm runs', () => {
    expect(rankFarmingTiersFromSave({ save: {} })).toBeNull()
  })
})
