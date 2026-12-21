/**
 * The eDamage inputs of an account, against the upgrade values the game showed for it at wave 1 of a
 * Platinum tournament on 2026-12-19, and later in the run where a level had moved.
 */
import { describe, expect, it } from 'vitest'
import { moduleOpenSubstatSlots } from '../../src/data/modules/substats'
import { computeEffectiveDamage } from '../../src/mechanics/effective-paths/edamage-compute'
import { checkEffectiveDamageInputs } from '../../src/mechanics/effective-paths/edamage-schema'
import { buildEffectiveDamageInputs } from '../../src/save/effective-paths'
import type { DamageAccountReading } from '../../src/save/effective-paths'

const ACCOUNT: DamageAccountReading = {
  workshopLevels: {
    'Damage': 2400, 'Attack Speed': 99, 'Critical Chance': 79, 'Critical Factor': 150, 'Range': 79, 'Damage / Meter': 200,
    'Multishot Chance': 99, 'Multishot Targets': 7, 'Rapid Fire Chance': 85, 'Rapid Fire Duration': 99,
    'Bounce Shot Chance': 85, 'Bounce Shot Targets': 7, 'Super Crit Chance': 40, 'Super Crit Mult': 25,
  },
  enhancementLevels: {},
  labLevels: {
    damage: 40, attack_speed: 52, critical_factor: 37, range: 28, damage_meter: 38, super_crit_chance: 2, super_crit_mult: 3,
    light_speed_shots: 1,
  },
  /* The Range lab is at 28 and its slider at 0, so none of it counts. */
  rangeLabSelected: 0,
  equippedCards: [{ slug: 'range', level: 7 }, { slug: 'dmg', level: 7 }, { slug: 'as', level: 7 }, { slug: 'crit-chance', level: 7 }],
  relicBonuses: { TowerDamage: 0.18, AttackSpeed: 0.04, TowerCritFactor: 0.15, DamagePerMeter: 0.17 },
  modules: [{ category: 'Cannon', role: 'primary', rarityLabel: 'Legendary +', level: 100, effects: [3, 36, 55, 20, 13, 7, 0, 0] }],
}

function columns(account: DamageAccountReading): Record<string, number> {
  const { config, levels } = buildEffectiveDamageInputs(account)
  return computeEffectiveDamage(config, levels).columns as unknown as Record<string, number>
}
const effective = (account: DamageAccountReading) => {
  const { config, levels } = buildEffectiveDamageInputs(account)
  return computeEffectiveDamage(config, levels).effectiveDamage
}

describe('buildEffectiveDamageInputs', () => {
  it('gives every stat the value the game showed', () => {
    const c = columns(ACCOUNT)
    expect(c.DK5).toBeCloseTo(0.91, 4)
    expect(c.DL5).toBeCloseTo(39.31, 2)
    expect(c.DM5).toBeCloseTo(0.082, 4)
    expect(c.DN5).toBeCloseTo(3.92, 2)
    /* x1.1215 a meter, 98.38m, and 10 targets at 49.5%. */
    expect(1 + c.DW5!).toBeCloseTo(1.1215, 4)
    expect(c.DV5).toBeCloseTo(98.38, 1)
    expect(c.DQ5).toBeCloseTo(1 + 0.495 * 9, 6)
    /* The game showed 19.59M; one bonus of 1.6% is not found. */
    expect(c.DJ5! / 19.59e6).toBeGreaterThan(0.98)
    expect(c.DJ5! / 19.59e6).toBeLessThan(1.001)
  })

  it('counts only the substats whose slot the module has opened', () => {
    expect([1, 40, 41, 100, 101, 241].map(moduleOpenSubstatSlots)).toEqual([2, 2, 3, 3, 4, 8])
    const { substats } = buildEffectiveDamageInputs(ACCOUNT).config
    /* Slots 4 to 6 hold Critical Chance and Critical Factor rolls that do nothing at level 100. */
    expect(substats['Attack Speed'].primary).toBe(0.7)
    expect(substats['Critical Factor'].primary).toBe(0)
  })

  it('answers to every lab and upgrade it reads', () => {
    const base = effective(ACCOUNT)
    for (const lab of ['damage', 'attack_speed', 'critical_factor', 'damage_meter', 'super_crit_chance', 'super_crit_mult']) {
      expect(effective({ ...ACCOUNT, labLevels: { ...ACCOUNT.labLevels, [lab]: ACCOUNT.labLevels[lab]! + 10 } })).toBeGreaterThan(base)
    }
    expect(effective({ ...ACCOUNT, workshopLevels: { ...ACCOUNT.workshopLevels, Damage: 2500 } })).toBeGreaterThan(base)
  })

  it('uses the Range lab only as far as its slider is set', () => {
    const range = (rangeLabSelected: number | null) => columns({ ...ACCOUNT, rangeLabSelected }).DV5!
    expect(range(10)).toBeGreaterThan(range(0))
    expect(range(99)).toBe(range(28))
    expect(range(null)).toBe(range(28))
  })

  it('passes the model\'s own input check, for an empty account too', () => {
    const empty: DamageAccountReading = { workshopLevels: {}, enhancementLevels: {}, labLevels: {}, equippedCards: [], relicBonuses: {}, modules: [] }
    for (const account of [ACCOUNT, empty]) {
      const { config, levels, unfilledConfig } = buildEffectiveDamageInputs(account)
      expect(checkEffectiveDamageInputs(config, levels).issues).toEqual([])
      expect(unfilledConfig.length).toBeGreaterThan(0)
    }
  })
})
