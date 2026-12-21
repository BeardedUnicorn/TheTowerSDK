import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { bonusDamageFromImpetus, cutDamagePerMeter, DAMAGE_PER_METER_CUTS } from '../../src/mechanics/combat/impetus'
import { SMITE_MAX_HITS_PER_ENEMY } from '../../src/mechanics/combat/damage-redux-layers'
import { poisonSwampTickDamage } from '../../src/mechanics/combat/poison-swamp'
import {
  averageCritMultiplier,
  deathWaveHit,
  echoedHitCount,
  enemyMarksMultiplier,
  flameBotBurn,
  GUARDIAN_ATTACK_BOSS_FACTOR,
  guardianAttackDamage,
  missileStackMultiplier,
  ORBITAL_AUGMENT_SHARE,
  ORBITAL_AUGMENT_SHARE_BOSS_AND_FLEET,
  POISON_TICK_GROWTH,
  scatterAmpMultiplier,
  SINGULARITY_HARNESS_DAMAGE_MULTIPLIER,
  SWAMP_REND_LEVEL_BY_ENEMY,
  swampRendMultiplier,
  TACTICAL_BARRAGE_STACK_MULTIPLIER,
  WEAPON_HIT_BONUSES,
  weaponHitDamage,
} from '../../src/mechanics/combat/weapon-hits'

/*
 * What one hit of each weapon does, against game data v30.0.2 (facts/v30.0.2/weapon-damage.json).
 */
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/weapon-damage.json', import.meta.url), 'utf8')) as {
  gameVersion: string
  hits: Record<string, string[]>
  poisonPerTick: number
  tacticalBarrageFactor: number
  singularityHarnessFactor: number
  swampRendFromLevel: Record<string, number | null>
  shares: {
    orbitalAugment: { share: number, exceptions: Record<string, number> }
    guardianAttack: { of: string, bossFactor: number }
  }
  smiteHitsPerEnemy: number
  damagePerMeter: { from: number, times: number }[]
}
/* The factors the SDK takes as one argument for every weapon, or as `repeatMultiplier`. */
const BONUS_BY_FACTOR: Record<string, string> = {
  core: 'core', stat: 'weaponMultiplier', rend: 'rendArmor', damagePerMeter: 'damagePerMeter',
  ultimateCrit: 'ultimateCrit', areaOfEffect: 'areaOfEffect',
}

describe('a weapon hit, as game data v30.0.2 has it', () => {
  it('uses the same bonuses for each weapon as the game', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(Object.keys(WEAPON_HIT_BONUSES).sort()).toEqual(Object.keys(facts.hits).sort())
    for (const [weapon, factors] of Object.entries(facts.hits)) {
      const due = factors.flatMap(factor => BONUS_BY_FACTOR[factor] ?? []).sort()
      expect([...WEAPON_HIT_BONUSES[weapon as keyof typeof WEAPON_HIT_BONUSES]].sort(), weapon).toEqual(due)
    }
  })

  it('has the game\'s constants', () => {
    expect(POISON_TICK_GROWTH).toBe(facts.poisonPerTick)
    expect(TACTICAL_BARRAGE_STACK_MULTIPLIER).toBe(facts.tacticalBarrageFactor)
    expect(SINGULARITY_HARNESS_DAMAGE_MULTIPLIER).toBe(facts.singularityHarnessFactor)
    expect(SMITE_MAX_HITS_PER_ENEMY).toBe(facts.smiteHitsPerEnemy)
    expect(SWAMP_REND_LEVEL_BY_ENEMY).toEqual(facts.swampRendFromLevel)
    expect(DAMAGE_PER_METER_CUTS).toEqual(facts.damagePerMeter)
    expect(ORBITAL_AUGMENT_SHARE).toBe(facts.shares.orbitalAugment.share)
    expect(new Set(Object.values(facts.shares.orbitalAugment.exceptions))).toEqual(new Set([ORBITAL_AUGMENT_SHARE_BOSS_AND_FLEET]))
    expect(facts.shares.guardianAttack).toEqual({ of: 'healthLost', bossFactor: GUARDIAN_ATTACK_BOSS_FACTOR })
  })

  it('builds the crit average in, one chance for both terms', () => {
    expect(averageCritMultiplier({ critChance: 50, critFactor: 8, superCritChance: 20, superCritMult: 5 })).toBeCloseTo(7.5, 12)
    expect(averageCritMultiplier({ critChance: 100, critFactor: 10, superCritChance: 0, superCritMult: 5 })).toBe(11)
  })

  it('multiplies by the marks, shock counting each stack', () => {
    expect(enemyMarksMultiplier({})).toBe(1)
    expect(enemyMarksMultiplier({ shockStacks: 3, shockMultiplier: 2 })).toBe(4)
    expect(enemyMarksMultiplier({ shockStacks: 1, shockMultiplier: 1.66, spotlightBonus: 10, singularityHarness: true })).toBeCloseTo(33.2, 9)
  })

  it('ignores a bonus the weapon does not use', () => {
    const hit = { damage: 1000, weaponMultiplier: 7, coreMultiplier: 3, critMultiplier: 7.5, rendArmorMultiplier: 4 }
    expect(weaponHitDamage({ weapon: 'flameBot', ...hit })).toBe(52_500) // no Core module, no Rend Armor
    expect(weaponHitDamage({ weapon: 'smartMissile', ...hit })).toBe(157_500)
    expect(weaponHitDamage({ weapon: 'landMine', ...hit })).toBe(210_000)
    expect(weaponHitDamage({ weapon: 'bullet', damage: 1000, rendArmorMultiplier: 0, damagePerMeter: 3 })).toBe(3000)
  })
})

describe('hits that grow, as game data v30.0.2 has them', () => {
  it('adds Scatter Amp once for each earlier hit', () => {
    expect([0, 1, 2, 3, 4].map(n => scatterAmpMultiplier(n, 1.25))).toEqual([1, 2.25, 3.5, 4.75, 6])
  })

  it('stacks missiles by the lab value, and not at all without it', () => {
    expect([0, 1, 2, 3].map(n => missileStackMultiplier(n, 2.5))).toEqual([1, 2.5, 5, 7.5])
    expect([0, 1, 2, 3].map(n => missileStackMultiplier(n, 2.5, true))).toEqual([1, 5, 10, 15])
    expect([0, 1, 5].map(n => missileStackMultiplier(n, 1))).toEqual([1, 1, 1])
    expect([1, 2, 3].map(n => missileStackMultiplier(n, 1, true))).toEqual([2, 4, 6])
  })

  it('grows the poison ticks: 100, 150, 300, 450, 600', () => {
    expect([0, 1, 2, 3, 4].map(tick => poisonSwampTickDamage({ hitDamage: 100, tick }))).toEqual([100, 150, 300, 450, 600])
    const swampRend = swampRendMultiplier({ labShare: 0.3, rendArmorMult: 2, enemyRendArmor: 4 })
    expect(swampRend).toBeCloseTo(3.4, 12)
    expect(poisonSwampTickDamage({ hitDamage: 57, tick: 0, swampRend })).toBeCloseTo(193.8, 9)
    expect(swampRendMultiplier({ labShare: 0.3, rendArmorMult: 2, enemyRendArmor: 0 })).toBeCloseTo(1.6, 12)
  })

  it('burns by the square of the stacks, up to ten', () => {
    expect(flameBotBurn(5)).toEqual({ hitMultiplier: 5, everySeconds: 0.2, perSecond: 25 })
    expect(flameBotBurn(40).hitMultiplier).toBe(10)
  })

  it('counts Echoing Shot in full for a bullet and by a third for a missile', () => {
    expect([0, 2, 5, 9.5].map(b => echoedHitCount('bullet', b))).toEqual([1, 2, 5, 10])
    expect([0, 2, 5, 6, 9.5].map(b => echoedHitCount('smartMissile', b))).toEqual([1, 1, 1, 2, 3])
  })
})

describe('hits on a share of health, as game data v30.0.2 has them', () => {
  it('pays for a marked enemy with less of the Death Wave pool', () => {
    expect(deathWaveHit({ pool: 1000, enemyHealth: 6000, marks: 2, amplifier: 5 })).toEqual({ damage: 6000, poolLeft: 400 })
    expect(deathWaveHit({ pool: 1000, enemyHealth: 60_000, marks: 2, amplifier: 5 })).toEqual({ damage: 10_000, poolLeft: 0 })
  })

  it('takes the Guardian\'s share of the health lost, half on a boss', () => {
    expect(guardianAttackDamage({ enemyHealth: 8000, enemyMaxHealth: 10_000, share: 0.25 })).toBe(500)
    expect(guardianAttackDamage({ enemyHealth: 8000, enemyMaxHealth: 10_000, share: 0.25, isBoss: true })).toBe(250)
    expect(guardianAttackDamage({ enemyHealth: 10_000, enemyMaxHealth: 10_000, share: 0.25 })).toBe(0)
  })

  it('cuts a large Damage / Meter', () => {
    expect(cutDamagePerMeter(49_999)).toBe(49_999)
    for (const { from, times } of facts.damagePerMeter) expect(cutDamagePerMeter(from)).toBeCloseTo(from * times, 3)
    expect(bonusDamageFromImpetus({ impetus: 1e6, distanceMeters: 20 })).toBeCloseTo(200_001 * 0.97, 6)
  })
})
