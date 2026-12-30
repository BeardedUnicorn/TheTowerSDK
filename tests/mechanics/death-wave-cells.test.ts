import { describe, expect, it } from 'vitest'
import { computeWaveDropYield, deathWaveCellsMultiplier } from '../../src/mechanics'
import { baseCoinInput } from './resource-drops-coin-simulation.test'

/*
 * The lab is a multiplier for elites Death Wave tagged. It used to be added as cells to every elite,
 * so a level-1 lab paid 1.1 cells an elite on every tier, Death Wave owned or not.
 */
describe('the Death Wave Cells Bonus lab', () => {
  // Tier 20 past its last threshold: two elites a wave at 17.5 cells each, 35 cells.
  const cellsAt = (overrides: Parameters<typeof baseCoinInput>[0]) =>
    computeWaveDropYield(baseCoinInput({ tier: 20, enemyBalanceMasteryLevel: -1, ...overrides }), 4786, 1, 1).cells

  it('pays for the tagged share of elites and no others', () => {
    expect(cellsAt({})).toBe(35)
    expect(cellsAt({ deathWaveCellsBonusLevel: 20, coinWindowShares: { deathWave: 0 } })).toBe(35)
    // Level 20 is x3: half the elites tagged is x2, all of them x3.
    expect(cellsAt({ deathWaveCellsBonusLevel: 20, coinWindowShares: { deathWave: 0.5 } })).toBeCloseTo(70, 10)
    expect(cellsAt({ deathWaveCellsBonusLevel: 20, coinWindowShares: { deathWave: 1 } })).toBeCloseTo(105, 10)
    expect(cellsAt({ deathWaveCellsBonusLevel: 1, coinWindowShares: { deathWave: 1 } })).toBeCloseTo(38.5, 10)
  })

  it('pays nothing without the lab, or with no Death Wave to tag an elite', () => {
    expect(cellsAt({ deathWaveCellsBonusLevel: 0, coinWindowShares: { deathWave: 1 } })).toBe(35)
    expect(cellsAt({ deathWaveCellsBonusLevel: 20 })).toBe(35)
    expect(cellsAt({ deathWaveCellsBonusLevel: 20, coinWindowShares: { goldenTower: 1 } })).toBe(35)
  })

  it('leaves the Cells card\'s flat bonus out of the multiplier', () => {
    // Two elites x (17.5 x 3 + 14).
    expect(cellsAt({ deathWaveCellsBonusLevel: 20, coinWindowShares: { deathWave: 1 }, cellsCardFlatBonus: 14 })).toBeCloseTo(133, 10)
  })

  it('reads a lab not researched as x1 and keeps the share between none and all', () => {
    expect(deathWaveCellsMultiplier(0, 1)).toBe(1)
    expect(deathWaveCellsMultiplier(3, 0.25)).toBe(1.5)
    expect(deathWaveCellsMultiplier(3, 4)).toBe(3)
    expect(deathWaveCellsMultiplier(3, -1)).toBe(1)
    expect(deathWaveCellsMultiplier(3, Number.NaN)).toBe(1)
  })
})
