import { describe, expect, it } from 'vitest'
import { WEAPON_HIT_BONUSES } from '../../../src/mechanics/combat/weapon-hits'
import {
  incomingDamageForWave,
  SURVIVAL_DEFAULT_CALIBRATION,
  SURVIVAL_HEALTH_SHARE_SOURCES,
  SURVIVAL_WEAPON_BY_DAMAGE_SOURCE,
  survivalDamageRatio,
  survivalHealthShareOfDamage,
  survivalKillSpeed,
  survivalRatioAtWave,
} from '../../../src/mechanics/survival'
import type { SurvivalDamageStats } from '../../../src/mechanics/survival'
import { survivalTestState } from '../../helpers/survival-state'

const STATS: SurvivalDamageStats = { damage: 1000, critChance: 50, critFactor: 10, superCritChance: 0, superCritMult: 1, coreMultiplier: 2 }

describe('which damage follows the tower\'s Damage', () => {
  it('sorts every weapon the game data has a hit for, and none twice', () => {
    expect(Object.values(SURVIVAL_WEAPON_BY_DAMAGE_SOURCE).sort()).toEqual(Object.keys(WEAPON_HIT_BONUSES).sort())
    for (const source of SURVIVAL_HEALTH_SHARE_SOURCES) expect(SURVIVAL_WEAPON_BY_DAMAGE_SOURCE[source]).toBeUndefined()
  })

  it('reads the share off a run\'s sources', () => {
    expect(survivalHealthShareOfDamage({ orbs: 80, thorns: 10, projectiles: 10 })).toBeCloseTo(0.9, 12)
    expect(survivalHealthShareOfDamage({ projectiles: 5 })).toBe(0)
    expect(survivalHealthShareOfDamage({})).toBeNull()
  })
})

describe('survivalDamageRatio', () => {
  it('is 1 when nothing changed or nothing was dealt', () => {
    expect(survivalDamageRatio(STATS, STATS, { projectiles: 3, chainLightning: 1 })).toBe(1)
    expect(survivalDamageRatio({ ...STATS, damage: 5000 }, STATS, { orbs: 100 })).toBe(1)
  })

  it('counts a Core module for weapons and not for bullets, each by what it dealt', () => {
    const now = { ...STATS, coreMultiplier: 4 }
    expect(survivalDamageRatio(now, STATS, { projectiles: 1 })).toBe(1)
    expect(survivalDamageRatio(now, STATS, { chainLightning: 1 })).toBe(2)
    expect(survivalDamageRatio(now, STATS, { projectiles: 3, chainLightning: 1 })).toBeCloseTo(1.25, 12)
  })

  it('rolls a bullet\'s crit and builds a weapon\'s in', () => {
    const now = { ...STATS, critChance: 100 }
    /* A bullet goes from 1 + 0.5 x 9 to 10; a weapon from 1 + 0.5 x 10 to 11. */
    expect(survivalDamageRatio(now, STATS, { projectiles: 1 })).toBeCloseTo(10 / 5.5, 12)
    expect(survivalDamageRatio(now, STATS, { smartMissiles: 1 })).toBeCloseTo(11 / 6, 12)
  })
})

describe('survivalKillSpeed', () => {
  it('puts the damage part at the enemy health where both kill equally fast', () => {
    expect(survivalKillSpeed({ healthShare: 0.8, enemyHealth: 4e6 })?.effectiveDamage).toBeCloseTo(1e6, 3)
    expect(survivalKillSpeed({ healthShare: 0.8, enemyHealth: 4e6, damageRatio: 3 })?.effectiveDamage).toBeCloseTo(3e6, 3)
    expect(survivalKillSpeed({ healthShare: 1, enemyHealth: 99 })?.effectiveDamage).toBeCloseTo(1, 12)
  })

  it('has no answer for a build that kills by damage', () => {
    expect(survivalKillSpeed({ healthShare: 0.05, enemyHealth: 1e6 })).toBeNull()
    expect(survivalKillSpeed({ healthShare: 0.9, enemyHealth: 0 })).toBeNull()
  })
})

describe('how long enemies outlive an orb build', () => {
  const orbs = survivalTestState({ effectiveDamage: 1000, healthShareKillRate: 1 })

  it('stops growing with their health, where a damage build\'s keeps growing', () => {
    const plain = survivalTestState({ effectiveDamage: 1000 })
    expect(survivalRatioAtWave(plain, 3000)).toBeGreaterThan(100 * survivalRatioAtWave(plain, 1000))
    expect(survivalRatioAtWave(orbs, 3000)).toBeLessThanOrEqual(1)
    expect(survivalRatioAtWave(orbs, 3000)).toBeGreaterThan(survivalRatioAtWave(orbs, 10))
  })

  it('is unchanged for a state without the term', () => {
    const plain = survivalTestState()
    expect(survivalRatioAtWave({ ...plain, healthShareKillRate: 0 }, 500)).toBe(survivalRatioAtWave(plain, 500))
  })

  it('still lets more damage lower what reaches the tower', () => {
    const calibration = { ...SURVIVAL_DEFAULT_CALIBRATION, referenceRatio: 1 }
    const stronger = { ...orbs, effectiveDamage: 1e12 }
    expect(incomingDamageForWave(stronger, 800, calibration).total).toBeLessThan(incomingDamageForWave(orbs, 800, calibration).total)
  })
})
