/**
 * A set of perk choices played out from plain values: from a save, from given fields, or a save
 * with some of it replaced.
 *
 * The save here is made up. What the plan must be is the game's rule, not this code's: only as many
 * perks are ranked as the Auto Pick Ranking lab has levels (game data v30.0.2), a first perk counts
 * per First Perk Choice level, and an offer has 2 options plus the Perk Option Quantity lab.
 */
import { describe, expect, it } from 'vitest'

import { findLabResearchBySlug } from '../../src/data/labs/research'
import { PERK_CHOICES_EFFECT_WAVE_LIMIT, simulatePerkChoices } from '../../src/save/perks'
import type { PerkChoicesSimulationInput } from '../../src/save/perks'

const ORDER = [41, 10, 24, 3, 0, 9, 42, 1, 2, 4, 5]
const LABS = { unlock_perks: 1, auto_pick_perks: 1, auto_pick_ranking: 3, first_perk_choice: 1, perk_option_quantity: 2, waves_required: 8, standard_perks_bonus: 14, improve_trade_off_perks: 7 }
/* By save slot the weapons' perks are 25, 20, 22, 26, 23, 24, 21, 27, 28, 29: Chrono Field (26), Poison Swamp (21), Black Hole (27) and The Dome (29) are not owned here. */
const WEAPONS = [true, true, true, false, true, true, false, false, true, false]

function saveWith(labs: Record<string, number> = LABS, more: Record<string, unknown> = {}): Record<string, unknown> {
  const researchLevel = Array.from({ length: 260 }, () => 0)
  for (const [slug, level] of Object.entries(labs)) researchLevel[findLabResearchBySlug(slug)!.index] = level
  return {
    researchLevel,
    ultimateWeaponUnlocked: WEAPONS,
    autoPickPerk: true,
    autoPickOrder: ORDER,
    bannedPerksIndex: [45, 47, -1, -1],
    firstPerkIndices: [10, 0, -1],
    perkPresets: [
      { presetName: 'Farming', firstPerkIndices: [10, -1, -1], bannedPerkIndices: [45, 47], autoPickOrder: ORDER },
      { presetName: 'Push', firstPerkIndices: [0, -1, -1], bannedPerkIndices: [41, 46], autoPickOrder: [0, 14, 2, 10] },
    ],
    currentPerkPreset: 0,
    ...more,
  }
}
const play = (input: Partial<PerkChoicesSimulationInput>) => simulatePerkChoices({ untilWave: 3000, seeds: 40, ...input })

describe('perk choices read from a save', () => {
  it('play the plan the labs allow: three ranked, one first perk, four options, the weapons owned', () => {
    const answer = play({ save: saveWith() })
    expect(answer.plan).toEqual({
      options: 4, firstPerks: [10], closedPerks: [45, 47], rankedPerks: [41, 10, 24], ultimateWeaponPerks: [25, 20, 22, 23, 24, 28],
      wavesRequiredLabLevel: 8, standardPerksBonusLabLevel: 14, improveTradeOffLabLevel: 7,
    })
    expect(answer).toMatchObject({ autoPickOn: true, preset: null, warnings: [], seeds: 40, baseSeed: 1, untilWave: 3000 })
    expect(answer.perks.slice(0, 3).map(tally => [tally.perk, tally.name, tally.rank])).toEqual([
      [41, 'x1.80 Coins, but Tower Max Health -70%', 1], [10, 'Perk Wave Requirement -20.00%', 2], [24, 'Golden Tower Bonus x1.5', 3],
    ])
    /* The first perk is ranked second, so only a x1.80 Coins beside it on the first offer keeps it from wave 192. */
    expect(answer.perks[1]).toMatchObject({ runShare: 1, firstWave: { p10: 192, median: 192 } })
  })

  it('rank more perks as Auto Pick Ranking gains levels', () => {
    expect(play({ save: saveWith({ ...LABS, auto_pick_ranking: 0 }) }).plan.rankedPerks).toEqual([])
    expect(play({ save: saveWith({ ...LABS, auto_pick_ranking: 7 }) }).plan.rankedPerks).toEqual([41, 10, 24, 3, 0, 9, 42])
    expect(play({ save: saveWith({ ...LABS, first_perk_choice: 2 }) }).plan.firstPerks).toEqual([10, 0])
    expect(play({ save: saveWith({ ...LABS, perk_option_quantity: 0 }) }).plan.options).toBe(2)
  })

  it('say so when the save has Auto Pick Perks off, and play it switched on', () => {
    for (const off of [saveWith(LABS, { autoPickPerk: false }), saveWith({ ...LABS, auto_pick_perks: 0 })]) {
      const answer = play({ save: off })
      expect(answer.autoPickOn).toBe(false)
      expect(answer.warnings.join(' ')).toMatch(/Auto Pick Perks is off/)
      expect(answer.plan.rankedPerks).toEqual([41, 10, 24])
      expect(answer.picks.perRun.median).toBeGreaterThan(0)
    }
  })

  it('close Unlock a Random Ultimate Weapon once every weapon is owned', () => {
    const answer = play({ save: saveWith(LABS, { ultimateWeaponUnlocked: WEAPONS.map(() => true) }) })
    expect(answer.plan.closedPerks).toEqual([45, 47, 11])
    expect(answer.perks.map(tally => tally.perk)).not.toContain(11)
  })

  it('read another Perk Preset when asked, and refuse one the save does not hold', () => {
    const answer = play({ save: saveWith(), preset: 1 })
    expect(answer.preset).toEqual({ index: 1, name: 'Push' })
    expect(answer.plan).toMatchObject({ firstPerks: [0], closedPerks: [41, 46], rankedPerks: [0, 14, 2] })
    expect(() => play({ save: saveWith(), preset: 2 })).toThrow(/preset is 2, and the save holds 2: 0 "Farming", 1 "Push"/)
    expect(() => play({ save: saveWith(LABS, { perkPresets: undefined }), preset: 0 })).toThrow(/holds no Perk Presets/)
    expect(() => play({ preset: 0 })).toThrow(/no save was given/)
  })
})

describe('a what-if over a save', () => {
  it('replaces the bans, the order and the first perks, cut by the save\'s own lab levels', () => {
    const answer = play({ save: saveWith(), bannedPerks: [40], rankedPerks: [0, 14, 2, 10, 3], firstPerks: [3, 0, 14] })
    expect(answer.plan).toMatchObject({ closedPerks: [40], rankedPerks: [0, 14, 2], firstPerks: [3] })
    expect(answer.warnings).toEqual([
      'rankedPerks lists 5 perks and Auto Pick Ranking is level 3: only the first 3 are ranked',
      'firstPerks lists 3 choices and First Perk Choice is level 1: only the first 1 are used',
    ])
  })

  it('takes a lab level in place of the save\'s', () => {
    const answer = play({
      save: saveWith(), autoPickRankingLevel: 5, firstPerkChoiceLevel: 2, options: 3,
      wavesRequiredLabLevel: 0, standardPerksBonusLabLevel: 0, improveTradeOffLabLevel: 0, ultimateWeaponPerks: [24],
    })
    expect(answer.plan).toEqual({
      options: 3, firstPerks: [10, 0], closedPerks: [45, 47], rankedPerks: [41, 10, 24, 3, 0], ultimateWeaponPerks: [24],
      wavesRequiredLabLevel: 0, standardPerksBonusLabLevel: 0, improveTradeOffLabLevel: 0,
    })
    /* With no Waves Required lab the first perk is at the wiki's wave 200. */
    expect(answer.perks[1].firstWave).toMatchObject({ p10: 200, median: 200 })
  })

  it('moves what the runs pick: a perk banned is a perk never taken', () => {
    const before = play({ save: saveWith() })
    const after = play({ save: saveWith(), bannedPerks: [45, 47, 0, 2] })
    expect(before.perks.map(tally => tally.perk)).toContain(0)
    expect(after.perks.map(tally => tally.perk)).not.toContain(0)
    expect(after.perks.map(tally => tally.perk)).not.toContain(2)
  })

  it('closes a perk the account is never offered, on top of the bans', () => {
    const answer = play({ save: saveWith({ ...LABS, auto_pick_ranking: 6 }), unavailablePerks: [9, 45] })
    expect(answer.plan.closedPerks).toEqual([45, 47, 9])
    expect(answer.perks.find(tally => tally.perk === 9)).toMatchObject({ rank: 6, runShare: 0, firstWave: null })
    expect(answer.warnings).toEqual(['ranked 6, perk 9 (Defense Percent +4.00%) is listed as unavailable, so it is never offered'])
  })

  it('names a ranked perk or a first perk that can never be offered, and why', () => {
    const answer = play({ save: saveWith(), bannedPerks: [10], rankedPerks: [26, 10, 33], firstPerks: [10] })
    expect(answer.warnings).toEqual([
      'ranked 1, perk 26 (Chrono Field Duration +5s) belongs to a weapon the account does not have, so it is never offered',
      'ranked 2, perk 10 (Perk Wave Requirement -20.00%) is banned, so it is never offered',
      'ranked 3, perk 33 (not in the perk catalog) is not a perk the game has, so it is never offered',
      'first perk choice 1, perk 10 (Perk Wave Requirement -20.00%) is banned: that offer is rolled like any other',
    ])
    expect(answer.picks.rankedPerRun).toBe(0)
  })
})

describe('perk choices given outright', () => {
  const GIVEN = { bannedPerks: [45, 47], rankedPerks: [41, 10, 24, 3, 0, 9, 42], firstPerks: [10], options: 4, ultimateWeaponPerks: [20, 22, 23, 24, 25, 28], wavesRequiredLabLevel: 8, standardPerksBonusLabLevel: 14, improveTradeOffLabLevel: 7 }

  it('count the whole order and every first perk when no level is given', () => {
    const answer = play(GIVEN)
    expect(answer.plan).toEqual({
      options: 4, firstPerks: [10], closedPerks: [45, 47], rankedPerks: [41, 10, 24, 3, 0, 9, 42], ultimateWeaponPerks: [25, 20, 22, 23, 24, 28],
      wavesRequiredLabLevel: 8, standardPerksBonusLabLevel: 14, improveTradeOffLabLevel: 7,
    })
    expect(answer).toMatchObject({ autoPickOn: null, preset: null, warnings: [] })
    expect(play({ ...GIVEN, autoPickRankingLevel: 2 }).plan.rankedPerks).toEqual([41, 10])
    expect(play({ ...GIVEN, firstPerks: [10, 0, 3, 14] }).plan.firstPerks).toEqual([10, 0, 3])
  })

  it('answer the same for the same seed, and differently for another', () => {
    const input = { ...GIVEN, effectsAtWaves: [1000, 3000] }
    expect(play(input)).toEqual(play(input))
    expect(play({ ...input, baseSeed: 7 })).not.toEqual(play(input))
  })

  it('say what was read as an account without it', () => {
    const answer = play({ rankedPerks: [10], wavesRequiredLabLevel: 8 })
    expect(answer.plan).toMatchObject({ options: 2, ultimateWeaponPerks: [], closedPerks: [], firstPerks: [], standardPerksBonusLabLevel: 0 })
    expect(answer.warnings).toEqual([
      'no save was given, so these were read as an account without them: options (2), ultimateWeaponPerks (no weapon owned), standardPerksBonusLabLevel (0), improveTradeOffLabLevel (0)',
    ])
  })

  it('give the survival effects at the waves asked, none past the last wave played and six at most', () => {
    const answer = play({ ...GIVEN, effectsAtWaves: [3000, 500, 9000] })
    expect(answer.effects.map(entry => entry.wave)).toEqual([500, 3000])
    expect(answer.warnings).toEqual(['effectsAtWaves past untilWave (3000) were left out: 9000'])
    expect(answer.effects[1].perksHeld.median).toBeGreaterThan(answer.effects[0].perksHeld.median)
    /* x1.80 Coins is ranked first and costs 70% of Max Health; five x1.20 Max Health are ranked too. */
    expect(answer.effects[1].effects.maxHealth.median).not.toBe(1)
    const many = play({ ...GIVEN, effectsAtWaves: [100, 200, 300, 400, 500, 600, 700, 800] })
    expect(many.effects).toHaveLength(PERK_CHOICES_EFFECT_WAVE_LIMIT)
    expect(many.warnings).toEqual(['effectsAtWaves gives 8 waves: the first 6 were used'])
  })

  it('play at most 5,000 runs, and say so', () => {
    const answer = simulatePerkChoices({ rankedPerks: [], untilWave: 200, seeds: 6000, options: 2, ultimateWeaponPerks: [], wavesRequiredLabLevel: 0, standardPerksBonusLabLevel: 0, improveTradeOffLabLevel: 0 })
    expect(answer.seeds).toBe(5000)
    expect(answer.warnings).toEqual(['seeds is 6000: 5000 runs were played, the most one call plays'])
  })

  it('refuse a value it cannot play, naming the field', () => {
    expect(() => play({ ...GIVEN, untilWave: -1 })).toThrow(/untilWave must be a wave of 0 or more/)
    expect(() => play({ ...GIVEN, rankedPerks: [41, 1.5] })).toThrow(/rankedPerks\[1\] must be a whole number of 0 or more, and is 1.5/)
    expect(() => play({ ...GIVEN, bannedPerks: 45 as never })).toThrow(/bannedPerks must be a list of perk indices/)
    expect(() => play({ ...GIVEN, firstPerks: ['10'] as never })).toThrow(/firstPerks\[0\] must be a whole number/)
    expect(() => play({ ...GIVEN, ultimateWeaponPerks: [3] })).toThrow(/ultimateWeaponPerks holds 3, which is not an Ultimate Weapon perk/)
    expect(() => play({ ...GIVEN, options: 0 })).toThrow(/options must be a whole number of 1 or more/)
    expect(() => play({ ...GIVEN, seeds: 0 })).toThrow(/seeds must be a whole number of 1 or more/)
    expect(() => play({ ...GIVEN, baseSeed: 1.5 })).toThrow(/baseSeed must be a whole number/)
    expect(() => play({ ...GIVEN, autoPickRankingLevel: -2 })).toThrow(/autoPickRankingLevel must be a whole number of 0 or more/)
    expect(() => play({ ...GIVEN, save: [] as never })).toThrow(/save must be a decoded save/)
  })

  it('fits what calc_run sends whole, with every perk ranked and six effect waves', () => {
    const everyPerk = Array.from({ length: 50 }, (_, index) => index)
    const answer = simulatePerkChoices({
      rankedPerks: everyPerk, options: 4, ultimateWeaponPerks: [20, 21, 22, 23, 24, 25, 26, 27, 28], firstPerks: [10, 0, 3],
      wavesRequiredLabLevel: 8, standardPerksBonusLabLevel: 14, improveTradeOffLabLevel: 7, untilWave: 30_000, seeds: 300,
      effectsAtWaves: [500, 1000, 2000, 5000, 10_000, 30_000],
    })
    expect(answer.perks.length).toBeGreaterThanOrEqual(34)
    expect(JSON.stringify(answer).length).toBeLessThan(12_000)
  })
})

describe('the weapon Unlock a Random Ultimate Weapon gives', () => {
  const RANDOM_WEAPON = 11
  const INPUT = { rankedPerks: [RANDOM_WEAPON, 29, 21], options: 4, ultimateWeaponPerks: [20, 22, 23, 24, 25, 26, 27, 28], untilWave: 8000, seeds: 200, baseSeed: 7 }
  const shareOf = (answer: ReturnType<typeof simulatePerkChoices>, perk: number) => answer.perks.find(row => row.perk === perk)!.runShare

  it('stays out of the pool unless asked for, and the ranking says its perk is never offered', () => {
    const left = simulatePerkChoices(INPUT)
    expect(simulatePerkChoices({ ...INPUT, grantRandomWeapon: false })).toEqual(left)
    expect(left.plan).not.toHaveProperty('randomWeaponPool')
    expect(left.warnings.filter(warning => /belongs to a weapon the account does not have/.test(warning))).toHaveLength(2)
    expect([shareOf(left, 29), shareOf(left, 21)]).toEqual([0, 0])
  })

  it('opens the perk of one of the weapons not owned when asked for, and says the odds are assumed', () => {
    const asked = simulatePerkChoices({ ...INPUT, grantRandomWeapon: true })
    expect(asked.plan.randomWeaponPool).toEqual([21, 29])
    expect(asked.warnings).toContainEqual(expect.stringMatching(/2 weapons not owned at equal odds, which is an assumption/))
    expect(asked.warnings.some(warning => /belongs to a weapon/.test(warning))).toBe(false)
    // A run is given one of the two, so their shares cannot pass the share that took perk 11.
    expect(shareOf(asked, 29)).toBeGreaterThan(0.2)
    expect(shareOf(asked, 21)).toBeGreaterThan(0.2)
    expect(shareOf(asked, 29) + shareOf(asked, 21)).toBeLessThanOrEqual(shareOf(asked, RANDOM_WEAPON))
  })

  it('has nothing to give where perk 11 is banned or every weapon is owned', () => {
    expect(simulatePerkChoices({ ...INPUT, grantRandomWeapon: true, bannedPerks: [RANDOM_WEAPON] }).plan).not.toHaveProperty('randomWeaponPool')
    expect(simulatePerkChoices({ ...INPUT, grantRandomWeapon: true, ultimateWeaponPerks: [20, 21, 22, 23, 24, 25, 26, 27, 28, 29] }).plan).not.toHaveProperty('randomWeaponPool')
    expect(() => simulatePerkChoices({ ...INPUT, grantRandomWeapon: 'yes' } as never)).toThrow(/grantRandomWeapon must be true or false/)
  })
})
