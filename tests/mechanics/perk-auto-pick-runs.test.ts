/**
 * What a perk plan picks over many AFK runs.
 *
 * Where a number can be known without playing the offers it is pinned to it: a plan with one perk
 * open has nothing to roll, so its waves are the wiki's ("Perks": the 1st perk at wave 200, x1.20
 * Max Health five times) and the pool shares are the wiki's 20%, 12% and 68%.
 */
import { describe, expect, it } from 'vitest'

import { PERK_AUTO_PICK_DEFAULT_SEEDS, PERK_AUTO_PICK_MAX_SEEDS, simulatePerkAutoPickRuns } from '../../src/mechanics/perks'
import type { PerkAutoPickPlan } from '../../src/mechanics/perks'

const EVERY_PERK = Array.from({ length: 50 }, (_, index) => index)
const WEAPON_PERKS = [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
const NO_LABS = { wavesRequiredLabLevel: 0, standardPerksBonusLabLevel: 0, improveTradeOffLabLevel: 0 }
const OPEN: PerkAutoPickPlan = { options: 4, firstPerks: [], closedPerks: [], rankedPerks: [], ultimateWeaponPerks: WEAPON_PERKS, ...NO_LABS }
/* Only this perk can be offered, so nothing about the run is random. */
const only = (perk: number, more: Partial<PerkAutoPickPlan> = {}): PerkAutoPickPlan =>
  ({ ...OPEN, closedPerks: EVERY_PERK.filter(index => index !== perk), ...more })
const MAX_HEALTH = 0
const COINS_FOR_HEALTH = 41
const PERK_WAVE_REQUIREMENT = 10

describe('the runs of a perk plan', () => {
  it('give the same answer for the same seed, and another for another', () => {
    const input = { plan: { ...OPEN, rankedPerks: [COINS_FOR_HEALTH, 3] }, untilWave: 3000, seeds: 60, effectsAtWaves: [1000, 3000] }
    expect(simulatePerkAutoPickRuns(input)).toEqual(simulatePerkAutoPickRuns(input))
    expect(simulatePerkAutoPickRuns({ ...input, baseSeed: 2 })).not.toEqual(simulatePerkAutoPickRuns(input))
    expect(simulatePerkAutoPickRuns(input)).toMatchObject({ seeds: 60, baseSeed: 1, untilWave: 3000 })
  })

  it('take the one open perk on the wiki\'s waves, up to its maximum', () => {
    const runs = simulatePerkAutoPickRuns({ plan: only(MAX_HEALTH), untilWave: 650, seeds: 20 })
    expect(runs.perks).toEqual([{ perk: MAX_HEALTH, rank: null, runShare: 1, meanQuantity: 3, firstWave: { p10: 200, median: 200, p90: 200 } }])
    expect(runs.picks).toEqual({ perRun: { p10: 3, median: 3, p90: 3 }, rankedPerRun: 0, firstOptionPerRun: 3, firstPerkChoicePerRun: 0 })
    /* Five is the perk's maximum, however long the run. */
    expect(simulatePerkAutoPickRuns({ plan: only(MAX_HEALTH), untilWave: 9000, seeds: 20 }).perks[0].meanQuantity).toBe(5)
    /* A Waves Required lab at 8 brings the first perk to wave 192. */
    expect(simulatePerkAutoPickRuns({ plan: only(MAX_HEALTH, { wavesRequiredLabLevel: 8 }), untilWave: 200, seeds: 20 }).perks[0].firstWave?.median).toBe(192)
  })

  it('count a pick as ranked only when its perk is ranked', () => {
    const ranked = simulatePerkAutoPickRuns({ plan: only(MAX_HEALTH, { rankedPerks: [MAX_HEALTH] }), untilWave: 650, seeds: 20 })
    expect(ranked.picks).toMatchObject({ rankedPerRun: 3, firstOptionPerRun: 0 })
    expect(ranked.perks[0].rank).toBe(1)
  })

  it('count a first perk choice apart from the other first options, and not at all once it is ranked', () => {
    const first = { ...OPEN, firstPerks: [PERK_WAVE_REQUIREMENT] }
    const unranked = simulatePerkAutoPickRuns({ plan: first, untilWave: 2000, seeds: 80 })
    expect(unranked.picks.firstPerkChoicePerRun).toBe(1)
    expect(unranked.perks.find(tally => tally.perk === PERK_WAVE_REQUIREMENT)).toMatchObject({ runShare: 1, firstWave: { p10: 200, median: 200, p90: 200 } })
    const ranked = simulatePerkAutoPickRuns({ plan: { ...first, rankedPerks: [PERK_WAVE_REQUIREMENT] }, untilWave: 2000, seeds: 80 })
    expect(ranked.picks.firstPerkChoicePerRun).toBe(0)
    /* A second and third choice count on their own offers only. */
    const three = simulatePerkAutoPickRuns({ plan: { ...OPEN, firstPerks: [PERK_WAVE_REQUIREMENT, MAX_HEALTH, 3] }, untilWave: 2000, seeds: 80 })
    expect(three.picks.firstPerkChoicePerRun).toBe(3)
  })

  it('add up: every pick is ranked or a first option, and the perks hold them all', () => {
    for (const rankedPerks of [[], [COINS_FOR_HEALTH, PERK_WAVE_REQUIREMENT, 24], EVERY_PERK]) {
      const runs = simulatePerkAutoPickRuns({ plan: { ...OPEN, rankedPerks }, untilWave: 4000, seeds: 50 })
      const picked = runs.perks.reduce((sum, tally) => sum + tally.meanQuantity, 0)
      expect(runs.picks.rankedPerRun + runs.picks.firstOptionPerRun).toBeCloseTo(picked, 9)
      const unranked = runs.perks.filter(tally => tally.rank === null).reduce((sum, tally) => sum + tally.meanQuantity, 0)
      expect(runs.picks.firstOptionPerRun).toBeCloseTo(unranked, 9)
      expect(runs.picks.perRun.median).toBeGreaterThan(0)
    }
  })

  it('list the ranked perks in their order, taken or not, then the rest by share', () => {
    const plan = { ...OPEN, closedPerks: [3], rankedPerks: [COINS_FOR_HEALTH, 3, PERK_WAVE_REQUIREMENT] }
    const runs = simulatePerkAutoPickRuns({ plan, untilWave: 3000, seeds: 60 })
    expect(runs.perks.slice(0, 3).map(tally => [tally.perk, tally.rank])).toEqual([[COINS_FOR_HEALTH, 1], [3, 2], [PERK_WAVE_REQUIREMENT, 3]])
    /* Perk 3 is closed: ranked, and never taken. */
    expect(runs.perks[1]).toEqual({ perk: 3, rank: 2, runShare: 0, meanQuantity: 0, firstWave: null })
    const rest = runs.perks.slice(3)
    expect(rest.every(tally => tally.rank === null && tally.runShare > 0)).toBe(true)
    expect(rest.map(tally => tally.runShare)).toEqual([...rest.map(tally => tally.runShare)].sort((a, b) => b - a))
  })

  it('take a perk in more runs, and sooner, once it is ranked', () => {
    /* Ranked, it is taken from any of the four options; unranked, only as the first of them. */
    const share = (rankedPerks: number[]) =>
      simulatePerkAutoPickRuns({ plan: { ...OPEN, rankedPerks }, untilWave: 1000, seeds: 2000 }).perks.find(tally => tally.perk === COINS_FOR_HEALTH)
    const ranked = share([COINS_FOR_HEALTH])!
    const unranked = share([])!
    expect(ranked.runShare).toBeGreaterThan(unranked.runShare * 2.5)
    expect(ranked.firstWave!.median).toBeLessThanOrEqual(unranked.firstWave!.median)
  })

  it('never take a closed perk or the perk of a weapon not owned', () => {
    const plan = { ...OPEN, closedPerks: [MAX_HEALTH, COINS_FOR_HEALTH], ultimateWeaponPerks: [24] }
    const taken = simulatePerkAutoPickRuns({ plan, untilWave: 30_000, seeds: 40 }).perks.map(tally => tally.perk)
    for (const perk of [MAX_HEALTH, COINS_FOR_HEALTH, ...WEAPON_PERKS.filter(index => index !== 24)]) expect(taken).not.toContain(perk)
    expect(taken).toContain(24)
  })

  it('roll each kind as often as the wiki says: 20% weapons, 12% trade-offs, 68% standard', () => {
    /* One option and one perk a run, so a run's perk is the kind that was rolled. */
    const runs = simulatePerkAutoPickRuns({ plan: { ...OPEN, options: 1 }, untilWave: 200, seeds: PERK_AUTO_PICK_MAX_SEEDS })
    const share = (from: number, to: number) => runs.perks.filter(tally => tally.perk >= from && tally.perk <= to).reduce((sum, tally) => sum + tally.runShare, 0)
    expect(share(20, 29)).toBeCloseTo(0.2, 1)
    expect(share(40, 49)).toBeCloseTo(0.12, 1)
    expect(share(0, 19)).toBeCloseTo(0.68, 1)
  })

  it('play 200 runs unless told, never fewer than one or more than the cap', () => {
    const seeds = (given?: number) => simulatePerkAutoPickRuns({ plan: only(MAX_HEALTH), untilWave: 200, seeds: given }).seeds
    expect(seeds()).toBe(PERK_AUTO_PICK_DEFAULT_SEEDS)
    expect(seeds(0)).toBe(1)
    expect(seeds(7.9)).toBe(7)
    expect(seeds(PERK_AUTO_PICK_MAX_SEEDS + 1)).toBe(PERK_AUTO_PICK_MAX_SEEDS)
  })
})

describe('the survival effects of the perks held at a wave', () => {
  it('are the wiki\'s x1.20 Max Health a pick, with the Standard Perks Bonus on top', () => {
    const plan = only(MAX_HEALTH, { standardPerksBonusLabLevel: 10 })
    const { effects } = simulatePerkAutoPickRuns({ plan, untilWave: 1000, seeds: 10, effectsAtWaves: [400, 100, 1000, 400] })
    expect(effects.map(entry => entry.wave)).toEqual([100, 400, 1000])
    expect(effects[0].perksHeld.median).toBe(0)
    expect(effects[0].effects.maxHealth).toEqual({ p10: 1, median: 1, p90: 1 })
    expect(effects[1].perksHeld.median).toBe(2)
    expect(effects[1].effects.maxHealth.median).toBeCloseTo((1 + 0.2 * 2) * 1.1, 9)
    expect(effects[2].perksHeld.median).toBe(5)
    expect(effects[2].effects.maxHealth.median).toBeCloseTo((1 + 0.2 * 5) * 1.1, 9)
    expect(effects[2].effects.enemyDamage.median).toBe(1)
  })

  it('carry a trade-off\'s price: x1.80 coins costs 70% of Max Health', () => {
    const { effects } = simulatePerkAutoPickRuns({ plan: only(COINS_FOR_HEALTH), untilWave: 200, seeds: 10, effectsAtWaves: [200] })
    expect(effects[0].effects.maxHealth.median).toBeCloseTo(0.3, 6)
  })

  it('are left out when no wave is asked for', () => {
    expect(simulatePerkAutoPickRuns({ plan: OPEN, untilWave: 1000, seeds: 10 }).effects).toEqual([])
  })
})
