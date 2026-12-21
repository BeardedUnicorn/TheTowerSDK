/**
 * The farming fit against runs whose answer is known: simulated from a chosen curve, then fitted blind.
 */
import { describe, expect, it } from 'vitest'
import { fitSurvivalCalibration, simulateSurvivalRun, simulateSurvivalRunOutcomes, survivalCalibrationAt, survivalRatioAtWave } from '../../../src/mechanics/survival'
import type { SurvivalCalibration, SurvivalRunTarget, SurvivalState } from '../../../src/mechanics/survival'
import { survivalTestState } from '../../helpers/survival-state'

const REFERENCE_WAVE = 200
const truth = survivalCalibrationAt(-3, 0.5, survivalRatioAtWave(survivalTestState(), REFERENCE_WAVE), REFERENCE_WAVE)
/* Accounts of growing Health and Damage, so the runs end over a range of waves. */
const accounts = [200, 300, 450, 600, 800, 1000].map((health, i) => survivalTestState({ effectiveDamage: 1000 * 4 ** i }, { Health: health }))

/* One run of an account, as its record would tell it. */
function played(state: SurvivalState, seed: number, calibration: SurvivalCalibration = truth): SurvivalRunTarget {
  const [run] = simulateSurvivalRunOutcomes({ state, calibration, seeds: 1, baseSeed: seed, subSteps: 4 })
  return {
    runDate: `2026-01-${String(seed).padStart(2, '0')}T00:00:00.000Z`,
    wave: run!.deathWave, damageTaken: run!.damageTaken, packageHeal: run!.packageHeal, packages: run!.packages,
    state, mode: 'afk',
  }
}

const runs = accounts.map((state, i) => played(state, i + 1))
const options = { seeds: 8, subSteps: 4, skipLeaveOneOut: true }
/* Three of them, on fewer seeds, where a check needs more than one fit. */
const few = [runs[0]!, runs[2]!, runs[4]!]
const quick = { ...options, seeds: 4, subSteps: 2 }
const median = (state: SurvivalState, calibration: SurvivalCalibration) =>
  simulateSurvivalRun({ state, calibration, seeds: 60, baseSeed: 99, subSteps: 4 }).deathWave.median

describe('fitSurvivalCalibration', () => {
  const fits = [1, 2, 3].map(baseSeed => fitSurvivalCalibration(runs, { ...options, baseSeed }).calibration)

  it('finds a curve that ends an account it never saw where the real one does', () => {
    const unseen = survivalTestState({ effectiveDamage: 12_000 }, { Health: 520 })
    const real = median(unseen, truth)
    for (const fit of fits) expect(Math.abs(median(unseen, fit) / real - 1)).toBeLessThan(0.12)
  })

  it('says the same whatever the seed', () => {
    const waves = fits.map(fit => median(accounts[3]!, fit))
    expect(Math.max(...waves) / Math.min(...waves)).toBeLessThan(1.08)
  })

  it('has two numbers: the groups share them, a boss or elite landing e times the hits', () => {
    for (const { curves, healthScale } of fits) {
      expect(curves.ranged).toEqual(curves.melee)
      expect(curves.bossElite).toEqual({ logHits: curves.melee.logHits + 1, exponent: curves.melee.exponent })
      expect(healthScale).toBe(1)
    }
  })

  it('leaves max health alone unless asked, and then finds the multiplier a state is missing', () => {
    const missing = few.map(run => ({ ...run, state: { ...run.state, bonuses: { ...run.state.bonuses, healthMultiplier: run.state.bonuses.healthMultiplier / 10 } } }))
    expect(fitSurvivalCalibration(missing, quick).calibration.healthScale).toBe(1)
    const { healthScale } = fitSurvivalCalibration(missing, { ...quick, fitHealthScale: true }).calibration
    expect(healthScale).toBeGreaterThan(4)
    expect(healthScale).toBeLessThan(25)
  }, 20_000)

  it('predicts each run from the others, and only from `start` with no passes', () => {
    const held = fitSurvivalCalibration(few, { ...quick, skipLeaveOneOut: false })
    expect(held.perRun).toHaveLength(few.length)
    expect(held.leaveOneOutError).toBeCloseTo(held.perRun.reduce((sum, run) => sum + Math.abs(run.error), 0) / few.length, 12)
    const back = fitSurvivalCalibration(few, { ...quick, passes: 0, start: truth })
    expect(back.calibration).toEqual(truth)
    expect(fitSurvivalCalibration([], { start: truth })).toEqual({ calibration: truth, perRun: [], leaveOneOutError: null, loss: 0 })
  }, 20_000)
})
