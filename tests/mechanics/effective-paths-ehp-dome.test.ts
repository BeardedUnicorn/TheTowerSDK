import { describe, expect, it } from 'vitest'
import { effectiveHealthConfigFromSheet, effectiveHealthLevelsFromSheet } from '../../src/mechanics/effective-paths/ehp-from-sheet'
import {
  computeEffectiveHealth,
  ZERO_EFFECTIVE_HEALTH_LEVELS,
  zeroEffectiveHealthConfig,
} from '../../src/mechanics/effective-paths/ehp-model'
import { planEffectiveHealthPath } from '../../src/mechanics/effective-paths/ehp-plan'
import type {
  EffectiveHealthDomeConfig,
  EffectiveHealthPlanOptions,
  SheetCells,
} from '../../src/mechanics/effective-paths/types'

const levels = ZERO_EFFECTIVE_HEALTH_LEVELS
const domeIds = ['domeBlock', 'domeAmplification', 'domeCooldown', 'domePreservation']
const config = (dome: EffectiveHealthDomeConfig = { owned: true }) => {
  const base = zeroEffectiveHealthConfig()
  return { ...base, health: { ...base.health, workshopValue: 100 }, dome }
}
const stone = (options: Partial<EffectiveHealthPlanOptions> = {}) => planEffectiveHealthPath({
  config: config({ owned: true, ownedUwPlusCount: 9 }), levels,
  variant: 'stone', steps: 1, available: (_, id) => domeIds.includes(id), ...options,
})

describe('Effective Paths v5.13.02.04 Dome eHP', () => {
  // Rev 88427 CQ5 and DVT_UWs EH:EO, evaluated independently at 55-digit
  // precision. SDK constants are deliberately absent from the expectations.
  it('uses the owned expected-hit model and one retained stack even while Preservation is locked', () => {
    expect(computeEffectiveHealth(config({ owned: false }), levels).effectiveHealth).toBe(100)
    expect(computeEffectiveHealth(config(), levels).domeReduction).toBeCloseTo(0.257524874164579, 14)
    expect(computeEffectiveHealth(config(), levels).effectiveHealth).toBeCloseTo(134.684646691001, 11)
    expect(computeEffectiveHealth(config(), { ...levels, domePreservation: 0 }).effectiveHealth)
      .toBeCloseTo(134.684646691001, 11)
    expect(computeEffectiveHealth(config(), { ...levels, domePreservation: 1 }).effectiveHealth)
      .toBeCloseTo(136.045097667678, 11)
    expect(computeEffectiveHealth(config({ owned: true, hitIntervalSeconds: -2 }), levels).effectiveHealth)
      .toBeCloseTo(134.680134680135, 11)
  })

  it('takes Core substats and assist capacity, and gates the cooldown perk on general perk eligibility', () => {
    const dome = {
      owned: true,
      hitIntervalSeconds: 50,
      cooldownPerk: true,
      block: { primary: 0.07, assist: 0.10 },
      amplification: { primary: 0.04, assist: 0.07 },
      cooldown: { primary: -20, assist: -25 },
      coreAssist: { equipped: true, stoneCapacity: 30, labCapacity: 19 },
    }
    const player = config(dome)
    const eligible = { ...player, perks: { ...player.perks, apply: true } }
    const ranks = { ...levels, domeBlock: 2, domeAmplification: 3, domeCooldown: 4, domePreservation: 2 }
    expect(computeEffectiveHealth(eligible, ranks).effectiveHealth).toBeCloseTo(261.740758587228, 10)
    expect(computeEffectiveHealth(player, ranks).effectiveHealth).toBeCloseTo(259.98970537215, 10)
    expect(computeEffectiveHealth({ ...eligible, dome: { ...dome, cooldownPerk: false } }, ranks).effectiveHealth)
      .toBeCloseTo(259.98970537215, 10)
    expect(computeEffectiveHealth({
      ...eligible, dome: { ...dome, coreAssist: { ...dome.coreAssist, equipped: false } },
    }, ranks).effectiveHealth).toBeCloseTo(211.677687206017, 10)
    expect(computeEffectiveHealth({ ...eligible, dome: { ...dome, hitIntervalSeconds: 0 } }, ranks).effectiveHealth)
      .toBeCloseTo(253.1018573845, 10)
  })

  it('buys Core assist capacity on the stone path and carries it into the next quote', () => {
    const player = config({
      owned: true,
      hitIntervalSeconds: 0,
      block: { primary: 0, assist: 0.20 },
      coreAssist: { equipped: true, stoneCapacity: 30, labCapacity: 19 },
    })
    const options: EffectiveHealthPlanOptions = {
      config: player, levels, variant: 'stone', steps: 2,
      available: (_, id) => id === 'assistSubstatCore',
    }
    // Revision 88427 eHP Stone CS5/CX5/DB5/BX6/J6 at the given stats.
    const plan = planEffectiveHealthPath(options)
    expect(plan.startingEffectiveHealth).toBeCloseTo(155.400155400155, 10)
    expect(plan.steps.map(({ id, level, cost }) => ({ id, level, cost }))).toEqual([
      { id: 'assistSubstatCore', level: 31, cost: 105 },
      { id: 'assistSubstatCore', level: 32, cost: 108 },
    ])
    expect(plan.steps[0].value).toBeCloseTo(155.879785509415, 10)
    expect(plan.steps[0].roi).toBeCloseTo(0.0045679058024737, 14)
    expect(plan.finalEffectiveHealth).toBeCloseTo(156.362385464553, 10)

    const cap = planEffectiveHealthPath({
      ...options,
      levels: { ...levels, assistSubstatCore: 68 },
      maxLevels: { assistSubstatCore: 100 },
    })
    expect(cap.steps.map(({ level, cost }) => ({ level, cost }))).toEqual([{ level: 69, cost: 219 }])
    expect(cap.finalEffectiveHealth).toBeCloseTo(176.591085681995, 10)

    expect(planEffectiveHealthPath({
      ...options,
      config: config({
        ...player.dome, owned: true,
        coreAssist: { equipped: false, stoneCapacity: 30, labCapacity: 19 },
      }),
    }).excluded).toContainEqual({
      id: 'assistSubstatCore',
      sheetName: 'Assist Module Substats - Core',
      reason: 'requires an owned Dome and an equipped Core assist',
    })
  })

  it('honors the stat block cap, effective block cap and cooldown floor independently', () => {
    expect(computeEffectiveHealth(config({
      owned: true, block: { primary: 0.74, assist: 0 }, hitIntervalSeconds: 0,
    }), levels).domeReduction).toBeCloseTo(0.8515, 14)
    expect(computeEffectiveHealth(config({ owned: true, cooldown: { primary: -400, assist: 0 } }), levels)
      .domeReduction).toBeCloseTo(0.264925, 14)
    expect(computeEffectiveHealth(config({ owned: true, hitIntervalSeconds: 10000 }), {
      ...levels, domeBlock: 35, domeAmplification: 19, domeCooldown: 25, domePreservation: 10,
    }).domeReduction).toBe(0.9999)
  })

  it('reads Dome ranks, toggle, both Core capacities and the lookahead from current cells', () => {
    const ids: SheetCells = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [
      `AD${5 + index * 4}`, '00 | Unlocked',
    ]))
    Object.assign(ids, { Z40: true, AD38: '02 | 31%', AD39: '03 | 4%', AD40: '04 | 260s', AD41: 'Lo | Locked' })
    const cells = {
      BH6: 100, AN4: 1, BE34: true, BE44: true, BE16: '3', BE17: '50',
      AT15: true, BQ27: 30, BI27: 19, AS17: 0.07, AU17: 0.10,
      AS18: 0.04, AU18: 0.07, AS19: -20, AU19: -25,
    }
    const readConfig = effectiveHealthConfigFromSheet(cells, ids)
    const readLevels = effectiveHealthLevelsFromSheet(cells, ids)
    expect(readConfig.dome).toMatchObject({ owned: true, hitIntervalSeconds: 50, preservationLookahead: 3, ownedUwPlusCount: 9 })
    expect(readLevels).toMatchObject({ domeBlock: 2, domeAmplification: 3, domeCooldown: 4, domePreservation: -1 })
    expect(computeEffectiveHealth(readConfig, { ...readLevels, domePreservation: 2 }).effectiveHealth)
      .toBeCloseTo(261.740758587228, 10)
    // Revision 88789 BE44 comes from the selected preset; BE34 is independent.
    // Use the same Core and Dome inputs in all three cases.
    const ranks = { ...readLevels, domePreservation: 2 }
    for (const preset of [{ BE44: false }, { BE44: true, BE34: false }, { BE44: undefined }]) {
      const read = effectiveHealthConfigFromSheet({ ...cells, ...preset }, ids)
      expect(computeEffectiveHealth(read, ranks).effectiveHealth).toBeCloseTo(259.98970537215, 10)
    }
    expect(effectiveHealthConfigFromSheet(cells, { Z40: true }).dome?.ownedUwPlusCount).toBeUndefined()
    expect(effectiveHealthLevelsFromSheet(cells, { AD41: '02 | 3 Stacks' }).domePreservation).toBe(2)
  })

  it('prices and scores all four next ranks from DG5:DJ5', () => {
    const candidates = new Map<string, { price: number, score: number }>()
    const plan = stone({
      onCandidateRoi: result => candidates.set(result.id, { price: result.price, score: result.rankingScore }),
    })
    expect(plan.steps[0]).toMatchObject({ id: 'domeBlock', cost: 10, level: 1 })
    expect(plan.finalEffectiveHealth).toBeCloseTo(140.296506969792, 11)
    const expected = [
      ['domeBlock', 10, 0.004166666666666667],
      ['domeAmplification', 30, 0.0003412756256029323],
      ['domeCooldown', 20, 0.000000057760584245],
      ['domePreservation', 4800, 0.0000056192268061941],
    ] as const
    expect([...candidates.keys()]).toEqual(domeIds)
    for (const [id, cost, factorPerStone] of expected) {
      expect(candidates.get(id)?.price).toBe(cost)
      expect(candidates.get(id)!.score / plan.startingEffectiveHealth).toBeCloseTo(factorPerStone, 15)
    }
  })

  it.each([[8, 3800], [9, 4800]])('uses native UW+ price with %i already owned and advances only one tier', (ownedUwPlusCount, unlockPrice) => {
    const plan = stone({
      config: config({ owned: true, ownedUwPlusCount }),
      steps: 2,
      available: (_, id) => id === 'domePreservation',
    })
    expect(plan.steps.map(step => [step.level, step.cost, step.cumulativeCost])).toEqual([
      [0, unlockPrice, unlockPrice], [1, 250, unlockPrice + 250],
    ])
    expect(plan.steps[0]).toMatchObject({ gain: 0, roi: 0, value: plan.startingEffectiveHealth })
    expect(plan.steps[0].rankingScore! / plan.startingEffectiveHealth).toBeCloseTo(
      ownedUwPlusCount === 8 ? 0.000006511167569082 : 0.0000056192268061941,
      15,
    )
    expect(plan.steps[1].value).toBeCloseTo(136.045097667678, 11)
  })

  it('explains unowned, capped, ineffective and unpriceable Dome candidates', () => {
    const entries = (options: Partial<EffectiveHealthPlanOptions>) =>
      stone(options).excluded.filter(entry => domeIds.includes(entry.id ?? ''))
    expect(entries({ config: config({ owned: false }) }).map(entry => entry.reason))
      .toEqual(Array(4).fill('The Dome is unowned'))
    expect(entries({ levels: { ...levels, domeBlock: 35, domeAmplification: 19, domeCooldown: 25, domePreservation: 10 } })
      .map(entry => entry.reason)).toEqual([35, 19, 25, 10].map(cap => `already at its cap of ${cap}`))
    expect(entries({ config: config({ owned: true, hitIntervalSeconds: 0, preservationLookahead: 1, ownedUwPlusCount: 8 }) }))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'domeCooldown', reason: expect.stringContaining('positive hit interval') }),
        expect.objectContaining({ id: 'domePreservation', reason: 'no positive Dome eHP gain' }),
      ]))
    expect(entries({ config: config({ owned: true }) })).toContainEqual({
      id: 'domePreservation', sheetName: 'Dome Preservation', reason: 'no unlock price for the supplied UW+ ownership count',
    })
    expect(stone({ levels: { ...levels, domeBlock: 1.5 } }).issues).toEqual([
      { path: 'domeBlock', message: 'invalid Dome rank' },
    ])
  })
})
