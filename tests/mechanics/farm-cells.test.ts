import { describe, expect, it } from 'vitest'
import { accumulateWaveEcon, farmCellsPerHour, waveSkipSpawnFraction } from '../../src/mechanics'
import { baseCoinInput } from './resource-drops-coin-simulation.test'

describe('cells per hour of a farm run', () => {
  // Tier 20's last elite threshold is behind wave 4,786: two elites a wave from there, 17.5 cells each.
  const late = (extra = {}) => {
    const at = (wave: number) => farmCellsPerHour({ tier: 20, wave, wavesPerHour: 600, ...extra })!
    return at(4886).cellsPerRun - at(4786).cellsPerRun
  }

  it('pays two elites a wave their tier\'s average once both are certain', () => {
    expect(late()).toBeCloseTo(100 * 2 * 17.5, 6)
  })

  it('adds the Cells card to every elite after the multipliers', () => {
    expect(late({ cellsCardFlatBonus: 10 })).toBeCloseTo(100 * 2 * 27.5, 6)
    // (17.5 x 1.2 enhancement x 2 Death Wave) x 1.05 mastery + 10.
    expect(late({ cellsPerKillBonusLevel: 20, deathWaveCellsMultiplier: 2, cellsCardMasteryMultiplier: 1.05, cellsCardFlatBonus: 10 }))
      .toBeCloseTo(100 * 2 * 54.1, 6)
  })

  it('pays a skipped wave 1.1 times a played one, with no elites killed on it', () => {
    const played = farmCellsPerHour({ tier: 7, wave: 2000, wavesPerHour: 600 })!
    const skipping = farmCellsPerHour({ tier: 7, wave: 2000, wavesPerHour: 600, skippedWaveShare: 0.2 })!
    expect(skipping.cellsPerRun / played.cellsPerRun).toBeCloseTo(1.02, 10)
    expect(skipping.eliteKills / played.eliteKills).toBeCloseTo(0.8, 10)
  })

  it('counts the gap between runs, which costs a short run more', () => {
    const run = farmCellsPerHour({ tier: 7, wave: 1200, wavesPerHour: 600, gapHours: 0.5 })!
    expect(run.hoursPerRun).toBe(2.5)
    expect(run.cellsPerHour).toBeCloseTo(run.cellsPerRun / 2.5, 10)
  })

  it('adds elites for an Enemy Balance mastery from level 0, and none when it is not owned', () => {
    const at = (level?: number) => farmCellsPerHour({ tier: 7, wave: 2000, wavesPerHour: 600, enemyBalanceMasteryLevel: level })!.eliteKills
    expect(at(-1)).toBe(at())
    expect(at(0)).toBeGreaterThan(at(-1))
    expect(at(9)).toBeGreaterThan(at(0))
  })

  it.each([[1, 3000], [7, 2000], [14, 3000]])('on tier %i to wave %i agrees with the wave simulator within one percent', (tier, wave) => {
    // Card level 7 skips 19% of the time and 1.235 waves a skip; the simulator compounds chains.
    const simulated = accumulateWaveEcon(baseCoinInput({ tier, targetWave: wave, waveSkipActive: true, waveSkipCardLevel: 7, enemyBalanceMasteryLevel: -1 })).cells
    const quick = farmCellsPerHour({ tier, wave, wavesPerHour: 600, skippedWaveShare: 1 - waveSkipSpawnFraction(0.19, 1.235) })!.cellsPerRun
    expect(Math.abs(quick / simulated - 1)).toBeLessThan(0.01)
  })

  it.each([
    { tier: 0 }, { tier: 7.5 }, { tier: 99 }, { wave: 0 }, { wavesPerHour: 0 }, { skippedWaveShare: 1 }, { skippedWaveShare: -0.1 },
    { gapHours: -1 }, { cellsCardFlatBonus: -2 }, { cellsCardMasteryMultiplier: 0.5 }, { deathWaveCellsMultiplier: 0 }, { wave: Number.NaN },
  ])('gives no figure for %o', (bad) => {
    expect(farmCellsPerHour({ tier: 7, wave: 1000, wavesPerHour: 600, ...bad })).toBeNull()
  })
})
