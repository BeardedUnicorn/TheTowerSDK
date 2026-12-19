/**
 * The Death Wave health bonus grows with tagged kills up to the lab's cap, and effective health and
 * the eHP planner take it at a point in a battle rather than at the cap from the first wave.
 *
 * Pinned against the game, build 1301: the Health upgrade's info pop-up "Bonus from Death Wave"
 * against STATS "Killed With Effect Active / Death Wave" at the same moment.
 */
import { describe, expect, it } from 'vitest'
import { ZERO_EFFECTIVE_HEALTH_LEVELS, zeroEffectiveHealthConfig } from '../../../src/mechanics/effective-paths/ehp-model'
import { planEffectiveHealthPath } from '../../../src/mechanics/effective-paths/ehp-plan'
import { effectiveHealth } from '../../../src/mechanics/effective-paths/hp'
import type { EffectiveHealthConfig, EffectiveHealthInput } from '../../../src/mechanics/effective-paths/types'
import {
  deathWaveHealthBonusPerTaggedKill,
  deathWaveHealthCap,
  deathWaveHealthMultiplier,
} from '../../../src/mechanics/survival'

/*
 * One Tier 7 battle at Death Wave Health lab level 18. STATS shows the count in thousands to two
 * places, so it is good to ten kills.
 */
const TIER_7_LAB_18 = [
  { wave: 61, taggedKills: 1520, shown: 1.98 },
  { wave: 218, taggedKills: 4830, shown: 4.02 },
  { wave: 1081, taggedKills: 7130, shown: 5.42 },
  { wave: 2103, taggedKills: 13550, shown: 9.42 },
]

/* Two Gold tournaments at the same lab level: the lowest and highest readings. */
const GOLD_LAB_18 = [
  { taggedKills: 31, shown: 1.16 },
  { taggedKills: 227, shown: 2.12 },
]

const TIER_7_RATE = deathWaveHealthBonusPerTaggedKill(7) as number

describe('the Death Wave health bonus', () => {
  it.each(TIER_7_LAB_18)('reads x$shown at Tier 7 wave $wave, $taggedKills tagged kills', ({ taggedKills, shown }) => {
    const bonus = deathWaveHealthMultiplier({ labLevel: 18, taggedKills, bonusPerTaggedKill: TIER_7_RATE })
    /* Within 2%: the two Tier 7 battles measured ran about 0.062% and 0.064% a kill. */
    expect(Math.abs(bonus.multiplier / shown - 1)).toBeLessThan(0.02)
    expect(bonus.atCap).toBe(false)
  })

  it.each(GOLD_LAB_18)('reads x$shown in a Gold tournament after $taggedKills tagged kills', ({ taggedKills, shown }) => {
    const rate = deathWaveHealthBonusPerTaggedKill('Gold') as number
    const bonus = deathWaveHealthMultiplier({ labLevel: 18, taggedKills, bonusPerTaggedKill: rate })
    expect(Math.abs(bonus.multiplier / shown - 1)).toBeLessThan(0.01)
  })

  it('starts a battle at x1, not at the cap', () => {
    const bonus = deathWaveHealthMultiplier({ labLevel: 18, taggedKills: 0, bonusPerTaggedKill: TIER_7_RATE })
    expect(bonus.multiplier).toBe(1)
    expect(bonus.cap).toBe(9.5)
  })

  it('stops at the lab cap, which the wiki lists as 525% at level 1, 950% at 18 and 1250% at 30', () => {
    expect(deathWaveHealthCap(1)).toBeCloseTo(5.25, 12)
    expect(deathWaveHealthCap(18)).toBeCloseTo(9.5, 12)
    expect(deathWaveHealthCap(30)).toBeCloseTo(12.5, 12)

    const past = deathWaveHealthMultiplier({ labLevel: 18, taggedKills: 20_000, bonusPerTaggedKill: TIER_7_RATE })
    expect(past.multiplier).toBe(9.5)
    expect(past.atCap).toBe(true)
  })

  it('reaches the x9.5 cap on Tier 7 after the last reading, past 13,550 tagged kills', () => {
    const { taggedKillsToCap } = deathWaveHealthMultiplier({ labLevel: 18, taggedKills: 0, bonusPerTaggedKill: TIER_7_RATE })
    expect(taggedKillsToCap).toBeGreaterThan(13_550)
    expect(taggedKillsToCap).toBeLessThan(14_000)
  })

  it('takes Infinity tagged kills as the cap whatever the rate, as the Effective Paths sheet does', () => {
    expect(deathWaveHealthMultiplier({ labLevel: 18, taggedKills: Infinity, bonusPerTaggedKill: 0 }).multiplier).toBe(9.5)
  })

  it('knows the per-kill rate only where a battle measured it', () => {
    expect(deathWaveHealthBonusPerTaggedKill(7)).toBe(0.000626)
    expect(deathWaveHealthBonusPerTaggedKill('Gold')).toBe(0.005)
    /* Not the lab text's 0.05%, and not Tier 7's rate stood in for a neighbour. */
    expect(deathWaveHealthBonusPerTaggedKill(6)).toBeNull()
    expect(deathWaveHealthBonusPerTaggedKill(8)).toBeNull()
    expect(deathWaveHealthBonusPerTaggedKill('Platinum')).toBeNull()
  })

  it('gives both measured rates from the share of waves skipped', () => {
    /* Wave Skip at level 6 skipped 20.0 to 20.5% of Tier 7's waves; an Intro Sprint skips nine in ten. */
    expect(deathWaveHealthBonusPerTaggedKill(7, { waveSkipShare: 0.2 })).toBeCloseTo(0.000626, 5)
    expect(deathWaveHealthBonusPerTaggedKill('Gold', { waveSkipShare: 0.9 })).toBeCloseTo(0.005, 10)
    expect(deathWaveHealthBonusPerTaggedKill(8, { waveSkipShare: 0 })).toBe(0.0005)
    /* All waves skipped has no rate: the measured one is used, or none. */
    expect(deathWaveHealthBonusPerTaggedKill(8, { waveSkipShare: 1 })).toBeNull()
  })
})

describe('effective health with the Death Wave health bonus', () => {
  const base: EffectiveHealthInput = {
    workshopValue: 100,
    labLevel: 0,
    hasHealthCard: false,
    cardValue: 1,
    hasCardMastery: false,
    masteryLevel: 0,
    workshopEnhancementLevel: 0,
    hasPerk: false,
    perkBonusLabLevel: 0,
    hasCoinTradeOffPerk: false,
    hasRegenTradeOffPerk: false,
    relicPct: 0,
    vaultPct: 0,
    hasDeathWaveHealth: true,
    deathWaveHealthLevel: 18,
    dissonance: 1,
  }

  it('is x1 without a tagged-kill count, not the lab cap from wave 1', () => {
    expect(effectiveHealth(base)).toBe(100)
    /* A count with no rate grows nothing. */
    expect(effectiveHealth({ ...base, deathWaveTaggedKills: 7130 })).toBe(100)
  })

  it('grows with tagged kills, as the game showed at Tier 7 wave 1081', () => {
    const health = effectiveHealth({ ...base, deathWaveTaggedKills: 7130, deathWaveBonusPerTaggedKill: TIER_7_RATE })
    expect(Math.abs(health / 542 - 1)).toBeLessThan(0.02)
  })

  it('takes the cap only when asked to, as the sheet does', () => {
    expect(effectiveHealth({ ...base, deathWaveTaggedKills: Infinity })).toBeCloseTo(950, 9)
    expect(effectiveHealth({ ...base, hasDeathWaveHealth: false, deathWaveTaggedKills: Infinity })).toBe(100)
  })
})

describe('the eHP planner and the Death Wave Health lab', () => {
  const zero = zeroEffectiveHealthConfig()
  const account = (deathWave: EffectiveHealthConfig['deathWave']): EffectiveHealthConfig => ({
    ...zero,
    health: { ...zero.health, workshopValue: 250_000 },
    deathWave,
  })
  const plan = (deathWave: EffectiveHealthConfig['deathWave']) => planEffectiveHealthPath({
    config: account(deathWave), levels: ZERO_EFFECTIVE_HEALTH_LEVELS, variant: 'lab-time', steps: 20,
  })
  const deathWaveExclusion = (result: ReturnType<typeof plan>) =>
    result.excluded.find(entry => entry.id === 'deathWaveHealth')

  it('explains, rather than offers, a lab level while the bonus is below its cap', () => {
    const noKills = plan({ hasHealth: true })
    expect(deathWaveExclusion(noKills)?.reason).toMatch(/x1\.00 of its x5\.00 cap/)
    expect(noKills.steps.some(step => step.id === 'deathWaveHealth')).toBe(false)

    const someKills = plan({ hasHealth: true, taggedKills: 5000, bonusPerTaggedKill: TIER_7_RATE })
    expect(deathWaveExclusion(someKills)?.reason).toMatch(/x4\.13 of its x5\.00 cap/)
  })

  it('offers it once the bonus has reached its cap', () => {
    expect(deathWaveExclusion(plan({ hasHealth: true, taggedKills: Infinity }))).toBeUndefined()
    expect(deathWaveExclusion(plan({ hasHealth: true, taggedKills: 20_000, bonusPerTaggedKill: TIER_7_RATE }))).toBeUndefined()
  })
})
