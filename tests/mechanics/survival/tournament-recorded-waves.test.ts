/**
 * The hit curve measured from tournaments recorded wave by wave.
 *
 * The recordings here are made by the simulator with a curve that is known, so what is measured from
 * them can be held to it. The runs are made up; no account's recording is in the package.
 */
import { describe, expect, it } from 'vitest'
import { TOURNAMENT_LEAGUE_TIER_BASES } from '../../../src/data/tournaments/data'
import {
  fitTournamentCalibration,
  readTournamentRecordings,
  recordedHitWindows,
  recordingOfRun,
  simulateSurvivalRun,
  simulateSurvivalRunOnce,
  steepnessFromRecordedWaves,
  SURVIVAL_DEFAULT_CALIBRATION,
  survivalSpawnCountsForWave,
} from '../../../src/mechanics/survival'
import type { SurvivalState, TournamentRecordedWave, TournamentRunTarget } from '../../../src/mechanics/survival'
import { survivalTestState } from '../../helpers/survival-state'

const REFERENCE = 1e6
const curveOf = (exponent: number) => ({
  ...SURVIVAL_DEFAULT_CALIBRATION,
  curves: {
    melee: { logHits: -2, exponent }, ranged: { logHits: -2, exponent }, bossElite: { logHits: -1, exponent },
  },
  referenceRatio: REFERENCE,
})

/* Strong enough to last some 500 waves: the speed-up shows one wave in ten, so a shorter run has little to measure. */
function stateOf(league: 'Gold' | 'Platinum', factor: number): SurvivalState {
  const base = survivalTestState()
  return {
    ...base,
    effectiveDamage: base.effectiveDamage * 20_000 * factor,
    tier: TOURNAMENT_LEAGUE_TIER_BASES[league],
    waveSkipChance: 0,
    bonuses: { ...base.bonuses, healthMultiplier: base.bonuses.healthMultiplier * 1500 * factor },
    tournament: { league, conditions: [] },
  }
}

/* Totals as a recorder would write them, over a few seeds so that the dice do not decide the test. */
function recordedRun(state: SurvivalState, exponent: number, group: string): TournamentRunTarget {
  const calibration = curveOf(exponent)
  const wave = simulateSurvivalRun({ state, calibration, seeds: 60 }).deathWave.median
  const runs = Array.from({ length: 12 }, (_, seed) => simulateSurvivalRunOnce({ state, calibration, rows: true }, seed + 1).rows!)
  const recordedWaves: TournamentRecordedWave[] = []
  const total = { enemies: 0, damageTaken: 0, damageBlocked: 0 }
  const shortest = Math.min(...runs.map(rows => rows.length))
  for (let i = 0; i < shortest; i += 1) {
    const at = runs[0]![i]!.wave
    total.enemies += Object.values(survivalSpawnCountsForWave(state, at)).reduce((sum, count) => sum + count, 0)
    total.damageTaken += runs.reduce((sum, rows) => sum + rows[i]!.damageTaken, 0) / runs.length
    total.damageBlocked += runs.reduce((sum, rows) => sum + rows[i]!.damageMitigated, 0) / runs.length
    recordedWaves.push({ wave: at, ...total })
  }
  return { runDate: group, group, wave, damageTaken: 0, packageHeal: 0, packages: 0, state, recordedWaves }
}

describe('steepnessFromRecordedWaves', () => {
  it.each([0.6, 1.1])('finds the exponent %d that made the recordings', (exponent) => {
    const runs = [recordedRun(stateOf('Gold', 4), exponent, 'day 1'), recordedRun(stateOf('Platinum', 8), exponent, 'day 2')]
    const measured = steepnessFromRecordedWaves(runs, REFERENCE)!
    expect(measured).toMatchObject({ runs: 2, tournaments: 2 })
    expect(Math.abs(measured.exponent / exponent - 1)).toBeLessThan(0.15)
    expect(measured.low).toBeLessThanOrEqual(measured.exponent)
    expect(measured.high).toBeGreaterThanOrEqual(measured.exponent)
  }, 30_000)

  it('is null without a recording long enough to show one', () => {
    const run = recordedRun(stateOf('Gold', 4), 0.6, 'day 1')
    expect(steepnessFromRecordedWaves([{ ...run, recordedWaves: undefined }], REFERENCE)).toBeNull()
    expect(steepnessFromRecordedWaves([{ ...run, recordedWaves: run.recordedWaves!.slice(-3) }], REFERENCE)).toBeNull()
  })
})

describe('fitTournamentCalibration with recorded waves', () => {
  const runs = [1, 4, 16].map((factor, i) => recordedRun(stateOf(i % 2 === 0 ? 'Gold' : 'Platinum', factor), 0.6, `day ${i}`))

  it('takes the steepness from the waves and only the height from the ends', () => {
    const fit = fitTournamentCalibration(runs)!
    expect(fit.recorded).toMatchObject({ runs: 3, tournaments: 3 })
    expect(fit.calibration.curves.melee.exponent).toBe(fit.recorded!.exponent)
    expect(fit.heldOutError).toBeLessThan(0.08)
    expect(fit.plausible.length).toBeGreaterThan(0)
  }, 30_000)

  it('fits exactly as before when no run is recorded', () => {
    const bare = runs.map(({ recordedWaves, ...run }) => { void recordedWaves; return run })
    const fit = fitTournamentCalibration(bare)!
    expect(fit.recorded).toBeNull()
    expect(fitTournamentCalibration(runs.map(run => ({ ...run, recordedWaves: [] })))).toEqual(fit)
  }, 30_000)
})

describe('recordedHitWindows', () => {
  const row = (wave: number, enemies: number, damageTaken: number, over: object = {}) => ({ wave, enemies, damageTaken, damageBlocked: 3 * damageTaken, ...over })

  it('counts blocked damage as thrown, over the enemies of the stretch', () => {
    expect(recordedHitWindows([row(500, 1000, 100), row(510, 1400, 500)], 600)).toEqual([{ wave: 505, enemies: 400, damagePerEnemy: 4 }])
  })

  it('leaves out the first half of the run, and what follows a Second Wind', () => {
    expect(recordedHitWindows([row(100, 0, 1), row(200, 400, 9), row(290, 800, 20)], 600)).toEqual([])
    expect(recordedHitWindows([row(500, 1000, 100), row(510, 1400, 500, { saveUsed: true })], 600)).toEqual([])
  })
})

describe('recordings of a file', () => {
  const recording = { endedAt: '2026-12-19T02:54:47.000Z', endWave: 634, waves: [{ wave: 600, enemies: 10, damageTaken: 1, damageBlocked: 2 }] }

  it('are matched by the wave a run ended on and about when', () => {
    const other = { ...recording, endedAt: '2026-12-19T09:00:00.000Z' }
    expect(recordingOfRun([other, recording], { runDate: '2026-12-19T02:54:41.942Z', wave: 634 })).toBe(recording)
    expect(recordingOfRun([recording], { runDate: '2026-12-19T02:54:41.942Z', wave: 642 })).toBeNull()
    expect(recordingOfRun([other], { runDate: '2026-12-19T02:54:41.942Z', wave: 634 })).toBeNull()
  })

  it('are read from a list or an object, and what is not whole is left out and said', () => {
    expect(readTournamentRecordings([recording])).toEqual({ recordings: [recording], warnings: [] })
    const read = readTournamentRecordings({ recordings: [
      { ...recording, conditions: ['More Enemies'], waves: [...recording.waves, { wave: 610, enemies: null, damageTaken: 1, damageBlocked: 1 }] },
      { endWave: 5 },
    ] })
    expect(read.recordings).toEqual([{ ...recording, conditions: ['More Enemies'] }])
    expect(read.warnings).toHaveLength(2)
    for (const wrong of [null, 'x', {}, 4]) expect(readTournamentRecordings(wrong).recordings).toEqual([])
  })
})
