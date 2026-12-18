import { describe, expect, it } from 'vitest'
import {
  DAMAGE_TIER_DIVISOR_TABLE,
  TIER_COIN_MULTIPLIER_TABLE,
  TIER_DIFFICULTY_MULTIPLIER_TABLE,
  WAVE_FORMULA,
} from '../../src/mechanics/waves/reference/base-constants'
import { MAX_CAMPAIGN_TIER } from '../../src/data'
import {
  CAMPAIGN_COIN_REWARD_CURVE,
  CAMPAIGN_TIER_PRESSURE,
  DAMAGE_TIER_ATTENUATION,
  REGRESSION_DAMAGE_PROFILE,
  REGRESSION_HP_PROFILE,
} from '../../src/mechanics/waves/scaling-regression-profile'

describe('wave-scaling-regression-profile coefficients', () => {
  it('matches legacy reference tables byte-for-byte during migration', () => {
    expect([...CAMPAIGN_TIER_PRESSURE].slice(0, TIER_DIFFICULTY_MULTIPLIER_TABLE.length))
      .toEqual([...TIER_DIFFICULTY_MULTIPLIER_TABLE])
    expect([...CAMPAIGN_COIN_REWARD_CURVE].slice(0, TIER_COIN_MULTIPLIER_TABLE.length))
      .toEqual([...TIER_COIN_MULTIPLIER_TABLE])
    expect([...DAMAGE_TIER_ATTENUATION].slice(0, 21))
      .toEqual([...DAMAGE_TIER_DIVISOR_TABLE].slice(0, 21))
    expect(CAMPAIGN_TIER_PRESSURE.length).toBe(MAX_CAMPAIGN_TIER + 1)
    expect(DAMAGE_TIER_ATTENUATION.length).toBe(MAX_CAMPAIGN_TIER + 1)
    expect(CAMPAIGN_COIN_REWARD_CURVE.length).toBe(MAX_CAMPAIGN_TIER + 1)
  })

  it('matches legacy HP and damage regression profiles', () => {
    expect(REGRESSION_HP_PROFILE).toEqual(WAVE_FORMULA.health)
    expect(REGRESSION_DAMAGE_PROFILE).toEqual(WAVE_FORMULA.damage)
  })

  it('takes tier pressure T22–24 from game data v30.0.2, not a ladder from T21', () => {
    expect(CAMPAIGN_TIER_PRESSURE[22]).toBe(5.961e35)
    expect(CAMPAIGN_TIER_PRESSURE[23]).toBe(7.1532e40)
    expect(CAMPAIGN_TIER_PRESSURE[24]).toBe(8.5838e45)
    expect(DAMAGE_TIER_ATTENUATION[22]).toBeCloseTo(DAMAGE_TIER_ATTENUATION[21]! * 5, 6)
    expect(DAMAGE_TIER_ATTENUATION[24]).toBeCloseTo(DAMAGE_TIER_ATTENUATION[21]! * 5 ** 3, 4)
  })
})
