/**
 * The search for a cheap mix that reaches a tournament wave, on an account of two upgrades: small
 * enough to try every mix and know the cheapest.
 */
import { describe, expect, it } from 'vitest'
import { planTournamentWave, simulateSurvivalRun, SURVIVAL_DEFAULT_CALIBRATION } from '../../../src/mechanics/survival'
import type { SurvivalState, TournamentPlanInput, TournamentPlanLevels } from '../../../src/mechanics/survival'
import { survivalTestState } from '../../helpers/survival-state'

const calibration = { ...SURVIVAL_DEFAULT_CALIBRATION, referenceRatio: 1e6 }
const CHECK_SEEDS = 60

function stateAt(levels: TournamentPlanLevels): { state: SurvivalState, mode: 'afk' } {
  const base = survivalTestState()
  return {
    mode: 'afk',
    state: {
      ...base,
      tier: 5,
      waveSkipChance: 0,
      bonuses: { ...base.bonuses, healthMultiplier: 2 * 1.5 ** levels.health! },
      effectiveDamage: 1000 * 1.5 ** levels.damage!,
      tournament: { league: 'Gold', conditions: [], secondWindSeconds: 25, demonModeSeconds: 240 },
    },
  }
}
const input: TournamentPlanInput = {
  candidates: [
    { id: 'health', name: 'Health', kind: 'workshop', fromLevel: 0, maxLevel: 12, price: level => ({ coins: 10 * level ** 2, labDays: 0 }) },
    { id: 'damage', name: 'Damage lab', kind: 'lab', fromLevel: 0, maxLevel: 12, price: level => ({ coins: 0, labDays: 25 * level ** 1.5 }) },
  ],
  stateAt, calibration, targetWaves: [], coinsPerDay: 10, labSlots: 5, searchSeeds: 24, checkSeeds: CHECK_SEEDS,
}
const days = (levels: TournamentPlanLevels) => input.candidates.reduce((sum, c) => {
  const price = c.price(levels[c.id]!)!
  return sum + price.coins / 10 + price.labDays / 5
}, 0)
const median = (levels: TournamentPlanLevels, wave: number) =>
  simulateSurvivalRun({ ...stateAt(levels), calibration, seeds: CHECK_SEEDS, baseSeed: 7919, maxWave: wave * 2 }).deathWave.median
const today = median({ health: 0, damage: 0 }, 2000)
const ceiling = median({ health: 12, damage: 12 }, 4000)
const TARGET = Math.round(today + (ceiling - today) * 0.45)

describe('planTournamentWave', () => {
  const plan = planTournamentWave({ ...input, targetWaves: [TARGET, Math.round((today + TARGET) / 2), ceiling + 200] })
  const [near, target, far] = plan.steps

  it('reaches the wave, on seeds the search did not use', () => {
    expect(near!.targetWave).toBeLessThan(target!.targetWave)
    for (const step of [near!, target!]) {
      expect(step.reachable).toBe(true)
      expect(step.chance).toBeGreaterThanOrEqual(0.5)
      expect(step.purchases.length).toBeGreaterThan(0)
    }
  })

  it('costs at most a third more than the cheapest of all 169 mixes', () => {
    let cheapest = Number.POSITIVE_INFINITY
    for (let health = 0; health <= 12; health += 1) {
      for (let damage = 0; damage <= 12; damage += 1) {
        const cost = days({ health, damage })
        if (cost < cheapest && median({ health, damage }, TARGET) >= TARGET) cheapest = cost
      }
    }
    expect(target!.days).toBeGreaterThanOrEqual(cheapest - 1e-9)
    expect(target!.days).toBeLessThanOrEqual(cheapest * 1.34)
  })

  it('costs less for a nearer wave, and adds up its own purchases', () => {
    expect(near!.days).toBeLessThan(target!.days)
    expect(target!.coins).toBe(target!.purchases.reduce((sum, p) => sum + p.coins, 0))
    expect(target!.days).toBeCloseTo(target!.coins / 10 + target!.labDays / 5, 8)
  })

  it('says a wave past every upgrade is out of reach, and where that build ends', () => {
    expect(far!.reachable).toBe(false)
    expect(far!.purchases).toEqual([])
    expect(far!.deathWave.median).toBeLessThan(ceiling + 200)
    expect(far!.deathWave.median).toBeGreaterThan(target!.targetWave)
  })

  it('buys nothing for a wave the account already reaches', () => {
    const [step] = planTournamentWave({ ...input, targetWaves: [Math.round(today * 0.7)] }).steps
    expect(step!.purchases).toEqual([])
    expect(step!.days).toBe(0)
  })

  it('scores each list under a second model, and says nothing without one', () => {
    expect(target!.secondMedian).toBeNull()
    const weaker = (levels: TournamentPlanLevels) => {
      const { state, mode } = stateAt(levels)
      return { mode, state: { ...state, effectiveDamage: state.effectiveDamage / 20 } }
    }
    const [step] = planTournamentWave({ ...input, secondModel: { stateAt: weaker, calibration }, targetWaves: [TARGET] }).steps
    expect(step!.purchases).toEqual(target!.purchases)
    expect(step!.secondMedian).toBeLessThan(step!.deathWave.median)
  })

  it('scores each list under the other curves it is given', () => {
    const flat = { ...calibration, curves: { ...calibration.curves, melee: { logHits: -2, exponent: 0.5 } } }
    const [step] = planTournamentWave({ ...input, otherCalibrations: [flat], targetWaves: [TARGET] }).steps
    expect(step!.medianRange.low).toBeLessThan(step!.medianRange.high)
    expect(step!.deathWave.median).toBeLessThanOrEqual(step!.medianRange.high)
    expect(step!.deathWave.median).toBeGreaterThanOrEqual(step!.medianRange.low)
  })
})
