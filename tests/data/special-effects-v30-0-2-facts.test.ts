import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  damageAfterDomeAndBastion,
  damageUnderCap,
  DAMAGE_CAP_OFF_SETTING,
  DOME_MIN_HIT_MULTIPLIER,
  nukeKills,
  NUKE_RADIATION_WAVE_COUNT,
  theDomeHitMultiplier,
  theDomeStacksAfterHit,
} from '../../src/mechanics'
import { buildResourceDropsCoinMultipliers } from '../../src/mechanics/resource-drops/coin-multipliers'
import { baseCoinInput } from '../mechanics/resource-drops-coin-simulation.test'

/** The Dome's stacks, the damage cap, the Nuke and Gilded Sniper against game data v30.0.2. */
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/special-effects.json', import.meta.url), 'utf8')) as {
  theDome: { minMultiplier: number }, damageCap: { off: number }, gildedSniper: { counts: string[], notCounts: string[] }, nuke: { radiationWaves: number }
}

describe('The Dome', () => {
  it('compounds its amplification with every stack, down to the least it leaves', () => {
    expect(theDomeHitMultiplier(25, 1, 0)).toBeCloseTo(0.75, 12)
    expect(theDomeHitMultiplier(45, 6, 3)).toBeCloseTo(0.55 * 0.94 ** 3, 12)
    expect(DOME_MIN_HIT_MULTIPLIER).toBe(facts.theDome.minMultiplier)
    expect(theDomeHitMultiplier(45, 6, 2000)).toBe(facts.theDome.minMultiplier)
    const block = 100 * (1 - theDomeHitMultiplier(45, 6, 3))
    expect(damageAfterDomeAndBastion(1000, { domeBlockPercent: block }).damage).toBeCloseTo(1000 * 0.55 * 0.94 ** 3, 9)
  })

  it('loses its stacks to a hit, but for what Preservation keeps', () => {
    expect([theDomeStacksAfterHit(12), theDomeStacksAfterHit(12, 5), theDomeStacksAfterHit(3, 5)]).toEqual([0, 5, 3])
  })
})

describe('the Damage Cap Slider', () => {
  it('holds damage to the wave\'s base health, a power of ten a step, and not at its last', () => {
    expect(DAMAGE_CAP_OFF_SETTING).toBe(facts.damageCap.off)
    expect(damageUnderCap(1e15, 1e12, facts.damageCap.off)).toBe(1e15)
    expect(damageUnderCap(1e15, 1e12, facts.damageCap.off - 1)).toBeCloseTo(1e11, 0)
    expect(damageUnderCap(50, 1e12, facts.damageCap.off - 1)).toBe(50)
    expect(damageUnderCap(1e15, 1e12, 0)).toBe(1)
  })
})

describe('the Nuke', () => {
  it('kills its share of what is on screen, rounded down', () => {
    expect([nukeKills(10, 25), nukeKills(3, 65), nukeKills(41, 100), nukeKills(0, 100)]).toEqual([2, 1, 41, 0])
    expect(NUKE_RADIATION_WAVE_COUNT).toBe(facts.nuke.radiationWaves)
  })
})

describe('Gilded Sniper', () => {
  const base = { ...baseCoinInput({}), useGoldenBotCoinBonus: true, goldenBotBonusLevel: 10, goldenBotCoverageFraction: 0.5 }
  it('gives Golden Bot\'s bonus to kills outside its range, by its chance', () => {
    expect(facts.gildedSniper.counts).toContain('goldenBot')
    const bonus = (gildedSniperChance?: number) => buildResourceDropsCoinMultipliers({ ...base, gildedSniperChance }).goldenBotMult - 1
    expect(bonus()).toBeGreaterThan(0)
    expect(bonus(0.4) / bonus()).toBeCloseTo((0.5 + 0.5 * 0.4) / 0.5, 9)
    expect(bonus(1) / bonus()).toBeCloseTo(2, 9)
  })
})
