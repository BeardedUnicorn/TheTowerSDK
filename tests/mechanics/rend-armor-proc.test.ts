import { describe, expect, it } from 'vitest'
import { maxRendArmourMultiplier, rendArmorProcCoefficients } from '../../src/mechanics'

const base = { hasRend: true, workshopChanceFraction: .3, workshopAdditionalMultiplierPerProc: .3,
  chanceSubstatFraction: 0, additionalMultiplierSubstat: 0, enhancementLevel: 300 }

describe('Rend Armor per projectile hit, as game data v30.0.2 works it out', () => {
  it('takes half the enhancement for the chance and all of it for the step and the cap', () => {
    const result = rendArmorProcCoefficients(base)
    expect(result.chancePerProjectileHit).toBe(.75)
    expect(result.additionalMultiplierPerProc).toBeCloseTo(1.2, 14)
    expect([result.chanceEnhancementMultiplier, result.enhancementMultiplier]).toEqual([2.5, 4])
    expect(maxRendArmourMultiplier({ hasRend: true, labLevel: 30, substat: 0, enhancementLevel: 300 })).toBe(62)
  })
  it('matches the independent approximate36% owner example at enhancement1.39', () => {
    expect(rendArmorProcCoefficients({ ...base, enhancementLevel: 39 }).chancePerProjectileHit).toBeCloseTo(.3585, 14)
  })
  it('adds substats and the vault after the enhancement, and grants no locked effect', () => {
    const result = rendArmorProcCoefficients({ ...base, enhancementLevel: 100, chanceSubstatFraction: .08,
      chanceVaultFraction: .05, additionalMultiplierSubstat: .05, multiplierRelicPct: .1, multiplierVaultPct: .25 })
    expect(result.chancePerProjectileHit).toBeCloseTo(.3 * 1.5 + .13, 14)
    expect(result.additionalMultiplierPerProc).toBeCloseTo((.3 * 2 + .05) * 1.1 * 1.25, 14)
    expect(rendArmorProcCoefficients({ ...base, hasRend: false }).chancePerProjectileHit).toBe(0)
  })
  it('stops the chance at 100%', () => {
    expect(rendArmorProcCoefficients({ ...base, enhancementLevel: 600 }).chancePerProjectileHit).toBe(1)
  })
  it('rejects invalid and overflowing inputs', () => {
    for (const value of [-1, NaN, Infinity]) expect(() => rendArmorProcCoefficients({ ...base,
      workshopChanceFraction: value })).toThrow('FINITE_NONNEGATIVE')
    expect(() => rendArmorProcCoefficients({ ...base, enhancementLevel: .5 })).toThrow('INTEGER_ENHANCEMENT')
    expect(() => rendArmorProcCoefficients({ ...base, workshopAdditionalMultiplierPerProc: Number.MAX_VALUE })).toThrow('OVERFLOW')
  })
})
