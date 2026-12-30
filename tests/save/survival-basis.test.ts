/**
 * What a simulated death wave says it stands on. The account is the public tier-7 one, with runs
 * made up here: only which figures the runs carry matters, not their size.
 */
import { describe, expect, it } from 'vitest'
import { rankFarmingTiersByCellsFromSave, rankFarmingTiersFromSave, rankSurvivalUpgradesFromSave, simulateSurvivalRunFromSave } from '../../src/save'
import { fitSurvivalCalibration } from '../../src/mechanics'
import { PLANNING_HISTORY, PLANNING_SAVE } from '../helpers/planning-fixture'

const run = (day: number, extra: object) => ({
  battleDate: `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`,
  tier: 7, wave: 2000 + day, realTime: 10_000, damageTaken: 1e12, defensePercentBlocked: 4e12, killedBy: 0,
  recoveryPackages: 1000, recoveryPackagesRegen: 1e12, totalEnemies: 120_000, totalBasic: 120_000, ...extra,
})
const withRuns = (extra: object) => ({ ...PLANNING_SAVE as object, runs: [1, 2, 3].map(day => run(day, extra)) })
const BY_SOURCE = { orbDamage: 7e19, projectilesDamage: 3e19 }
const calibration = fitSurvivalCalibration([]).calibration

const basisOf = (save: unknown, options: object = {}) => simulateSurvivalRunFromSave({ save, tier: 7, seeds: 2, ...options })!

describe('the basis of a simulated death wave', () => {
  it('is reliable with a calibration, runs on the tier and a kill speed they measured', () => {
    expect(basisOf(withRuns(BY_SOURCE), { calibration }).basis).toEqual({ calibrated: true, tierMeasured: true, killSpeedMeasured: true, reliable: true })
  })

  it('is not without the calibration, and the warning names what makes one', () => {
    const { basis, warnings } = basisOf(withRuns(BY_SOURCE))
    expect(basis).toEqual({ calibrated: false, tierMeasured: true, killSpeedMeasured: true, reliable: false })
    expect(warnings).toContainEqual(expect.stringContaining('survival.calibrateFromHistory'))
  })

  it('is not where no run records what dealt the damage', () => {
    expect(basisOf(withRuns({}), { calibration }).basis).toEqual({ calibrated: true, tierMeasured: true, killSpeedMeasured: false, reliable: false })
  })

  it('is not on a tier the account has no run on, calibrated or not', () => {
    const save = withRuns(BY_SOURCE)
    expect(basisOf(save, { tier: 9, calibration }).basis).toEqual({ calibrated: true, tierMeasured: false, killSpeedMeasured: false, reliable: false })
    expect(basisOf(save, { tier: 9 }).basis).toEqual({ calibrated: false, tierMeasured: false, killSpeedMeasured: false, reliable: false })
  })

  it('comes with an upgrade ranking too', () => {
    const rank = (options: object) => rankSurvivalUpgradesFromSave({ save: withRuns(BY_SOURCE), tier: 7, seeds: 2, candidates: [{ stat: 'Health', toLevel: 1400 }], ...options })!
    expect(rank({ calibration }).basis.reliable).toBe(true)
    expect(rank({}).basis).toMatchObject({ calibrated: false, reliable: false })
  })
})

describe('a tier ranking that simulated a wave', () => {
  const options = { save: PLANNING_SAVE, snapshots: PLANNING_HISTORY, tiers: [7, 9], simulateMissing: true, survivalCalibration: calibration }

  it.each([['coins', rankFarmingTiersFromSave], ['cells', rankFarmingTiersByCellsFromSave]] as const)('passes on what the survival model warned of, by tier, for %s', (_, rank) => {
    const { warnings, rows } = rank(options)!
    expect(rows.find(row => row.tier === 9)!.waveSource).toBe('simulated')
    expect(warnings).toContainEqual(expect.stringMatching(/^simulated wave on tier 9: no finished farming runs on tier 9/))
    expect(warnings).toContainEqual(expect.stringMatching(/^simulated wave on tier 9: kill speed is the Damage value alone/))
  })

  it('says nothing of the survival model when it was not run', () => {
    const { warnings } = rankFarmingTiersFromSave({ ...options, simulateMissing: false })!
    expect(warnings.filter(warning => warning.includes('simulated'))).toEqual([])
  })
})
