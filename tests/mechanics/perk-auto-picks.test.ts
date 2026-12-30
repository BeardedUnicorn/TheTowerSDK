/**
 * The perks an AFK run picks, and what they do to its survival.
 *
 * The rules are the game's (data v30.0.2): the ranking counts as many perks as the Auto Pick Ranking
 * lab has levels, and an offer without one is settled by its first option.
 */
import { describe, expect, it } from 'vitest'

import {
  NO_PERK_SURVIVAL,
  perkMaxLevel,
  perkSurvivalEffects,
  perkWavesDue,
  simulatePerkAutoPicks,
} from '../../src/mechanics/perks'
import type { PerkAutoPickPlan } from '../../src/mechanics/perks'
import { UnityRandom } from '../../src/mechanics/primitives/unity-random'
import { simulateSurvivalRunOutcomes } from '../../src/mechanics/survival'
import { survivalTestState } from '../helpers/survival-state'

const PLAN: PerkAutoPickPlan = {
  options: 4, firstPerks: [10], closedPerks: [45, 47], rankedPerks: [41, 10, 24, 3, 0, 9, 42], ultimateWeaponPerks: [20, 22, 23, 24, 25, 28],
  wavesRequiredLabLevel: 8, standardPerksBonusLabLevel: 14, improveTradeOffLabLevel: 7,
}
const picks = (plan: PerkAutoPickPlan, untilWave: number, seed: number) =>
  simulatePerkAutoPicks(plan, untilWave, UnityRandom.fromSeed(seed))
const SEEDS = Array.from({ length: 200 }, (_, seed) => seed + 1)

describe('the perks an AFK run picks', () => {
  it('come on the waves the schedule gives for the same picks', () => {
    for (const seed of SEEDS.slice(0, 40)) {
      const run = picks(PLAN, 5000, seed)
      const schedule = perkWavesDue({
        wavesRequiredLabLevel: 8, standardPerksBonusLabLevel: 14, count: run.length,
        perkWaveRequirementAt: run.flatMap((pick, index) => (pick.perk === 10 ? [index + 1] : [])),
      })!
      expect(run.map(pick => pick.wave)).toEqual(schedule.entries.map(entry => entry.wave))
    }
  })

  it('start with the first choice, unless a higher-ranked perk is offered beside it', () => {
    const firsts = SEEDS.map(seed => picks(PLAN, 200, seed)[0].perk)
    expect(new Set(firsts)).toEqual(new Set([10, 41]))
    const unranked = { ...PLAN, rankedPerks: [] }
    expect(SEEDS.every(seed => picks(unranked, 200, seed)[0].perk === 10)).toBe(true)
  })

  it('take perks far down the list once nothing offered is ranked', () => {
    const all = SEEDS.flatMap(seed => picks(PLAN, 1000, seed).map(pick => pick.perk))
    expect(all).toContain(48)
    expect(all).toContain(2)
  })

  it('never pass a perk\'s maximum, nor pick a closed one or that of a weapon not owned', () => {
    for (const seed of SEEDS.slice(0, 40)) {
      const run = picks(PLAN, 30_000, seed)
      const counts = new Map<number, number>()
      for (const { perk } of run) counts.set(perk, (counts.get(perk) ?? 0) + 1)
      for (const [perk, count] of counts) expect(count).toBeLessThanOrEqual(perkMaxLevel(perk)!)
      for (const perk of [45, 47, 21, 26, 27, 29]) expect(counts.has(perk)).toBe(false)
    }
  })

  it('roll each kind as often as the game: 20% weapons, 12% trade-offs, 68% standard', () => {
    const one = { ...PLAN, options: 1, firstPerks: [], closedPerks: [] }
    const kinds = Array.from({ length: 6000 }, (_, seed) => picks(one, 200, seed + 1)[0].perk)
    const share = (from: number, to: number) => kinds.filter(perk => perk >= from && perk <= to).length / kinds.length
    expect(share(20, 29)).toBeCloseTo(0.2, 1)
    expect(share(40, 49)).toBeCloseTo(0.12, 1)
    expect(share(0, 19)).toBeCloseTo(0.68, 1)
  })
})

describe('what perks do to a tower\'s survival', () => {
  const labs = { standardPerksBonus: 0.1, improveTradeOffPerks: 0.1 }

  it('is nothing without any', () => {
    expect(perkSurvivalEffects(new Map())).toEqual(NO_PERK_SURVIVAL)
  })

  it('multiplies Max Health up, and down for the coin and regen trade-offs', () => {
    expect(perkSurvivalEffects(new Map([[0, 2]]), labs).maxHealth).toBeCloseTo(1.4 * 1.1, 6)
    expect(perkSurvivalEffects(new Map([[41, 1]]), labs).maxHealth).toBeCloseTo(0.3, 6)
    const regen = perkSurvivalEffects(new Map([[47, 1]]), labs)
    expect([regen.maxHealth, regen.healthRegen]).toEqual([expect.closeTo(0.4, 6), expect.closeTo(8.8, 6)])
  })

  it('cuts enemies as the maxed lab does on the wiki, at the trade-off\'s price', () => {
    const health = perkSurvivalEffects(new Map([[42, 1]]), labs)
    expect([health.enemyHealth, health.healthRegen, health.lifesteal]).toEqual([0.45, 0.1, 0.1].map(value => expect.closeTo(value, 6)))
    expect(perkSurvivalEffects(new Map([[43, 1]]), labs).enemyDamage).toBeCloseTo(0.45, 6)
    expect(perkSurvivalEffects(new Map([[45, 1]]), labs).enemyDamage).toBeCloseTo(2.5, 6)
    expect(perkSurvivalEffects(new Map([[44, 1]]), labs).rangedDamage).toBeCloseTo(3, 6)
    expect(perkSurvivalEffects(new Map([[40, 1]]), labs).bossHealth).toBeCloseTo(8, 6)
    expect(perkSurvivalEffects(new Map([[48, 1]]), labs).bossHealth).toBeCloseTo(0.265, 6)
  })
})

describe('perks in the survival simulator', () => {
  const waves = (plan?: PerkAutoPickPlan) =>
    simulateSurvivalRunOutcomes({ state: survivalTestState(plan ? { perks: plan } : {}), seeds: 12, baseSeed: 3 }).map(run => run.deathWave)
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
  /* Every wave a perk, so the small test account lives to hold some. */
  const fast = { ...PLAN, wavesRequiredLabLevel: 190, options: 4 }

  it('are drawn from a stream of their own: a plan with nothing to offer changes nothing', () => {
    const closed = Array.from({ length: 50 }, (_, index) => index)
    expect(waves({ ...fast, firstPerks: [], closedPerks: closed })).toEqual(waves())
  })

  it('carry a run further when health is ranked first, and less far when health is traded for coins', () => {
    const others = Array.from({ length: 50 }, (_, index) => index)
    const only = (perk: number) => ({ ...fast, firstPerks: [], rankedPerks: [], closedPerks: others.filter(index => index !== perk) })
    expect(mean(waves(only(0)))).toBeGreaterThan(mean(waves()))
    expect(mean(waves(only(41)))).toBeLessThan(mean(waves()))
  })
})

describe('perks in a tournament', () => {
  it('are none: a plan left on the state changes nothing', () => {
    const tournament = { league: 'Platinum' as const, conditions: [] }
    const waves = (perks?: PerkAutoPickPlan) =>
      simulateSurvivalRunOutcomes({ state: survivalTestState({ tournament, ...(perks ? { perks } : {}) }), seeds: 4, baseSeed: 3 })
    expect(waves({ ...PLAN, wavesRequiredLabLevel: 190 })).toEqual(waves())
  })
})

describe('Unlock a Random Ultimate Weapon with a pool to draw from', () => {
  const RANDOM_WEAPON = 11
  // Everything ranked behind perk 11, so a run takes it as soon as it is offered.
  const OWNED = [20, 22, 23, 24, 25, 28]
  const POOL = [21, 26, 27, 29]
  const bare: PerkAutoPickPlan = { ...PLAN, rankedPerks: [RANDOM_WEAPON, 41, 10, ...POOL] }
  const drawing: PerkAutoPickPlan = { ...bare, randomWeaponPool: POOL }

  it('changes nothing for a plan without a pool, nor for one with an empty pool', () => {
    // Pinned from before the option: the first ten perks of three seeds of PLAN.
    expect([1, 2, 3].map(seed => picks(PLAN, 1500, seed).slice(0, 10).map(pick => pick.perk))).toEqual([
      [10, 10, 7, 44, 9, 41, 1, 10, 3, 13],
      [10, 3, 24, 42, 3, 8, 10, 2, 9, 8],
      [10, 13, 3, 10, 3, 11, 10, 49, 14, 3],
    ])
    for (const seed of SEEDS.slice(0, 40)) {
      expect(picks({ ...bare, randomWeaponPool: [] }, 5000, seed)).toEqual(picks(bare, 5000, seed))
      expect(picks(bare, 5000, seed).some(pick => 'weaponPerk' in pick)).toBe(false)
    }
  })

  it('makes the same picks as without it up to the wave the weapon is given', () => {
    for (const seed of SEEDS.slice(0, 40)) {
      const without = picks(bare, 5000, seed)
      const at = without.findIndex(pick => pick.perk === RANDOM_WEAPON)
      expect(at).toBeGreaterThanOrEqual(0)
      const having = picks(drawing, 5000, seed)
      expect(having.slice(0, at)).toEqual(without.slice(0, at))
      expect(having[at]).toEqual({ ...without[at], weaponPerk: expect.any(Number) })
    }
  })

  it('gives one weapon not owned, and only that weapon\'s perk is picked afterwards', () => {
    let pickedLater = 0
    for (const seed of SEEDS) {
      const run = picks(drawing, 20_000, seed)
      const at = run.findIndex(pick => pick.perk === RANDOM_WEAPON)
      const given = run[at].weaponPerk!
      expect(POOL).toContain(given)
      const ofPool = run.flatMap((pick, index) => (POOL.includes(pick.perk) ? [{ perk: pick.perk, index }] : []))
      expect(ofPool.every(pick => pick.perk === given && pick.index > at)).toBe(true)
      pickedLater += ofPool.length
    }
    expect(pickedLater).toBeGreaterThan(SEEDS.length / 2)
  })

  it('gives each weapon about as often as the next, and never an owned one left in the pool', () => {
    const counts = new Map<number, number>()
    for (const seed of SEEDS) {
      const given = picks({ ...drawing, randomWeaponPool: [...POOL, ...OWNED] }, 5000, seed).find(pick => pick.perk === RANDOM_WEAPON)!.weaponPerk!
      counts.set(given, (counts.get(given) ?? 0) + 1)
    }
    // 200 draws over four weapons: 50 each, give or take 6.
    expect([...counts.keys()].sort()).toEqual(POOL)
    for (const count of counts.values()) expect(Math.abs(count - 50)).toBeLessThan(25)
  })
})
