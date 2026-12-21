import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  DAILY_MISSION_TIER_REWARDS,
  DAILY_MISSION_WEEKLY_REWARDS,
  eventMissionMedals,
  LAB_CATALOG,
  LAB_RESEARCH_BY_INDEX,
  MODULE_SUBSTAT_SLOT_LEVELS,
} from '../../src/data'
import { ENEMY_COIN_DECAY } from '../../src/knowledge'
import {
  assistEfficiency,
  autoPickedPerk,
  computePerkBenefitDown,
  computePerkBenefitUp,
  moduleMainMultiplier,
  perkMaxLevel,
  WHOLE_ASSIST_SUBSTAT_NAMES,
} from '../../src/mechanics'
import { introSprintZeroCoinFraction } from '../../src/mechanics/resource-drops/coin-intro-sprint'

/** Mission rewards, perk picks and values, assist modules, kill coins and lab caps against game data v30.0.2. */
const read = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../../facts/v30.0.2/${name}.json`, import.meta.url), 'utf8')) as T

/* The reward tables write amounts as the wiki does: "25,000", "1.25 Bil". */
const amount = (text: string): number =>
  Number(text.replace(/,/g, '').split(' ')[0]) * ({ Mil: 1e6, Bil: 1e9 }[text.split(' ')[1]] ?? 1)

describe('what missions pay', () => {
  const facts = read<{
    daily: { byHighestTier: { coins: number, shards: number }[] }
    weeklyBoxes: { coinsTimes: number, gems: number, medals: number, stones: number, tokens: number }[]
    eventMedals: number[], eventMedalsBoosted: number[]
  }>('mission-rewards')

  it('is a daily mission\'s coins and shards at every highest tier', () => {
    expect(DAILY_MISSION_TIER_REWARDS.map(row => amount(row.coins))).toEqual(facts.daily.byHighestTier.map(row => row.coins))
    /* Tier 1 has no modules yet, so the table shows no shards where the game holds 1. */
    expect(DAILY_MISSION_TIER_REWARDS.slice(1).map(row => Number(row.shards))).toEqual(facts.daily.byHighestTier.slice(1).map(row => row.shards))
  })

  it('is each weekly box, coins as a multiple of one mission\'s', () => {
    expect(DAILY_MISSION_WEEKLY_REWARDS.map(({ coinsMultiplier, gems, medals, stones, tokens }) =>
      ({ coinsTimes: Number(coinsMultiplier.slice(1)), gems, medals, stones, tokens }))).toEqual(facts.weeklyBoxes)
  })

  it('is the medals of an event mission\'s goals, doubled by the event boost', () => {
    for (const [boosted, medals] of [[false, facts.eventMedals], [true, facts.eventMedalsBoosted]] as const) {
      expect(medals.map((_, goal) => eventMissionMedals(goal + 1, boosted) - eventMissionMedals(goal, boosted))).toEqual(medals)
    }
  })
})

describe('the perk Auto Pick Perks takes', () => {
  const facts = read<{ examples: { offer: number[], ranked: number[], taken: number }[] }>('auto-pick')
  it('is the highest ranked on offer, or the first option', () => {
    expect(facts.examples.length).toBeGreaterThan(5)
    for (const { offer, ranked, taken } of facts.examples) expect(autoPickedPerk(offer, ranked)).toBe(taken)
  })
})

describe('perk values', () => {
  const { perks } = read<{ perks: { index: number, maxLevel: number | null, benefitUpBase: number | null, benefitUpIncrease: number | null, benefitDown: number | null }[] }>('perks')
  it('are the game\'s for every perk', () => {
    expect(perks).toHaveLength(35)
    for (const perk of perks) {
      if (perk.maxLevel !== null) expect(perkMaxLevel(perk.index), `perk ${perk.index}`).toBe(perk.maxLevel)
      const stored = (perk.benefitUpBase ?? 0) + (perk.benefitUpIncrease ?? 0)
      const complement = [42, 43, 45, 48].includes(perk.index)
      expect(computePerkBenefitUp({ index: perk.index, quantity: 1 }), `perk ${perk.index}`).toBeCloseTo(complement ? 1 - stored : stored, 6)
      if (perk.benefitDown !== null) expect(computePerkBenefitDown(perk.index), `perk ${perk.index}`).toBeCloseTo(perk.benefitDown, 6)
    }
  })
})

describe('assist modules', () => {
  const facts = read<{ efficiency: { base: number, perLevel: number }, primaryLabPerLevel: number, wholeNumberClusters: number[], slotLevels: number[] }>('assist-modules')
  const { substats } = read<{ substats: { clusterId: number, cluster: string }[] }>('modules')
  const armor = { category: 'Armor', rarityLabel: 'Mythic +', level: 141, substatEffectIds: [] }

  it('count at 1% plus 1% for each stone level and lab level', () => {
    for (const [stoneLevel, labLevel] of [[0, 0], [9, 0], [69, 0], [0, 30], [69, 30]]) {
      expect(assistEfficiency({ hasAssist: true, stoneLevel, labLevel }))
        .toBeCloseTo(facts.efficiency.base + facts.efficiency.perLevel * (stoneLevel + labLevel), 9)
    }
  })

  it('are a second multiplier, which the primary lab does not raise', () => {
    const bonus = moduleMainMultiplier('armor', armor, undefined, 0) - 1
    expect(moduleMainMultiplier('armor', armor, undefined, 10)).toBeCloseTo(1 + bonus * (1 + 10 * facts.primaryLabPerLevel), 9)
    expect(moduleMainMultiplier('armor', armor, { ...armor, mainEfficiency: 0.4 }, 0)).toBeCloseTo((1 + bonus) * (1 + bonus * 0.4), 9)
    expect(moduleMainMultiplier('armor', undefined, { ...armor, mainEfficiency: 0.4 }, 10)).toBeCloseTo(1 + bonus * 0.4, 9)
  })

  it('round the same substats down, and open their slots at the same levels', () => {
    const names = facts.wholeNumberClusters.map(id => substats.find(row => row.clusterId === id)!.cluster.replace(/_/g, ' '))
    expect([...WHOLE_ASSIST_SUBSTAT_NAMES].sort()).toEqual(names.sort())
    expect(MODULE_SUBSTAT_SLOT_LEVELS.map(level => Math.max(1, level))).toEqual(facts.slotLevels)
  })
})

describe('what a kill pays', () => {
  const facts = read<{ livedWavesFactor: number, introSprintFactor: number }>('kill-coins')
  it('halves after three waves alive, and is nothing during Intro Sprint', () => {
    expect(ENEMY_COIN_DECAY).toBe(facts.livedWavesFactor)
    expect(1 - introSprintZeroCoinFraction(100, 100)).toBe(facts.introSprintFactor)
  })
})

describe('lab caps', () => {
  const { labs } = read<{ labs: { index: number, levelMax: number }[] }>('lab-levels')
  it('are where the SDK\'s ladders end', () => {
    const levelsBySlug = new Map(LAB_CATALOG.map(lab => [lab.slug, lab.levels.at(-1)?.level]))
    const different = labs.flatMap(({ index, levelMax }) => {
      const slug = LAB_RESEARCH_BY_INDEX[index]?.slug
      const levels = slug === undefined ? undefined : levelsBySlug.get(slug)
      return levels === undefined || levels === levelMax ? [] : [`${slug}: ${levels}, not ${levelMax}`]
    })
    expect(different).toEqual([])
    expect(labs.filter(({ index }) => levelsBySlug.has(LAB_RESEARCH_BY_INDEX[index]?.slug ?? '')).length).toBeGreaterThan(150)
  })
})
