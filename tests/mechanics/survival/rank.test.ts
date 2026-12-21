/**
 * What an upgrade is worth: the same runs with and without it, compared one by one.
 */
import { describe, expect, it } from 'vitest'
import { rankSurvivalUpgrades, simulateSurvivalRunOutcomes } from '../../../src/mechanics/survival'
import { survivalTestState } from '../../helpers/survival-state'

const state = survivalTestState()
const shared = { state, seeds: 40, baseSeed: 3, subSteps: 4 }

describe('rankSurvivalUpgrades', () => {
  const { ranked, baseline } = rankSurvivalUpgrades({
    ...shared,
    candidates: [{ stat: 'Health', toLevel: 340 }, { stat: 'Recovery Amount', toLevel: 60 }, { stat: 'Max Recovery', toLevel: 30 }],
  })
  const health = ranked.find(upgrade => upgrade.stat === 'Health')!

  it('gives the mean of the gains run by run, with its standard error', () => {
    const waves = (level: number) => simulateSurvivalRunOutcomes({ ...shared, state: survivalTestState({}, { Health: level }) }).map(run => run.deathWave)
    const without = waves(300)
    const gains = waves(340).map((wave, i) => wave - without[i]!)
    const mean = gains.reduce((sum, gain) => sum + gain, 0) / gains.length
    const variance = gains.reduce((sum, gain) => sum + (gain - mean) ** 2, 0) / (gains.length - 1)
    expect(health.meanWavesGained).toBeCloseTo(mean, 9)
    expect(health.wavesGainedError).toBeCloseTo(Math.sqrt(variance / gains.length), 9)
    expect(health.medianWavesGained).toBe(health.deathWave.median - baseline.median)
  })

  it('ranks by that mean per coin', () => {
    expect(health.wavesPerBillionCoins).toBeCloseTo(health.meanWavesGained / ((health.coins ?? 0) / 1e9), 6)
    const perCoin = ranked.map(upgrade => upgrade.wavesPerBillionCoins ?? Number.NEGATIVE_INFINITY)
    expect([...perCoin].sort((a, b) => b - a)).toEqual(perCoin)
  })

  it('gives a level already held no waves, no cost and no doubt', () => {
    expect(ranked.at(-1)).toMatchObject({ stat: 'Max Recovery', coins: 0, meanWavesGained: 0, wavesGainedError: 0, wavesPerBillionCoins: null })
  })
})
