/**
 * The eDamage inputs of an account, against the upgrade values the game showed for it at wave 1 of a
 * Platinum tournament on 2026-12-19, and later in the run where a level had moved.
 */
import { describe, expect, it } from 'vitest'
import { moduleOpenSubstatSlots } from '../../src/data/modules/substats'
import { computeEffectiveDamage } from '../../src/mechanics/effective-paths/edamage-compute'
import { checkEffectiveDamageInputs } from '../../src/mechanics/effective-paths/edamage-schema'
import { computeWorkshopScreenValue } from '../../src/mechanics/workshop/screen-value'
import { buildEffectiveDamageInputs } from '../../src/save/effective-paths'
import type { DamageAccountReading, DamageModuleReading } from '../../src/save/effective-paths'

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
    expect([1, 40, 41, 100, 101, 241].map(level => moduleOpenSubstatSlots(level))).toEqual([2, 2, 3, 3, 4, 8])
    /* A rarity holds its slot to its cap: Epic to level 60, Common to its first substat. */
    expect(['Ancestral 5', 'Epic', 'Common', null].map(rarity => moduleOpenSubstatSlots(300, rarity))).toEqual([8, 3, 1, 8])
    const { substats } = buildEffectiveDamageInputs(ACCOUNT).config
    /* Slots 4 to 6 hold Critical Chance and Critical Factor rolls that do nothing at level 100. */
    expect(substats['Attack Speed'].primary).toBe(0.7)
    expect(substats['Critical Factor'].primary).toBe(0)
  })

  it('counts an assist Cannon at its slot\'s efficiencies, and leaves one without them out', () => {
    const assist = { ...ACCOUNT.modules[0]!, role: 'assist' }
    const withAssist = (levels: object, labLevels = {}) => effective({
      ...ACCOUNT, labLevels: { ...ACCOUNT.labLevels, ...labLevels }, modules: [...ACCOUNT.modules, { ...assist, ...levels }],
    })
    expect(withAssist({})).toBe(effective(ACCOUNT))
    /* An unlocked slot starts at 1% of the module's main effect. */
    const main = (level: number) => columns({ ...ACCOUNT, modules: [...ACCOUNT.modules, { ...assist, effects: [], assistMainEfficiencyLevel: level, assistSubstatEfficiencyLevel: 0 }] }).DF5!
    const primary = columns(ACCOUNT).DF5!
    expect(main(0) / primary).toBeCloseTo(1 + (primary - 1) * 0.01, 9)
    expect(main(69) / primary).toBeCloseTo(1 + (primary - 1) * 0.7, 9)
    const both = { assistMainEfficiencyLevel: 20, assistSubstatEfficiencyLevel: 20 }
    expect(withAssist(both, { assist_module_bonus_cannon: 10 })).toBeGreaterThan(withAssist(both))
    expect(withAssist(both, { assist_module_substats_cannon: 10 })).toBeGreaterThan(withAssist(both))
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

describe('an assist Cannon module', () => {
  /* Made up: no account read so far has one. Efficiencies are 1% + stones + lab, 26% and 44%. */
  const ASSIST: DamageModuleReading = {
    category: 'Cannon', role: 'assist', rarityLabel: 'Ancestral', level: 101, effects: [18, 58, 71, 39],
    assistMainEfficiencyLevel: 20, assistSubstatEfficiencyLevel: 33,
  }
  const LABS = { ...ACCOUNT.labLevels, assist_module_bonus_cannon: 5, assist_module_substats_cannon: 10 }
  const withAssist = (over: Partial<DamageModuleReading> = {}, labLevels: Record<string, number> = LABS): DamageAccountReading =>
    ({ ...ACCOUNT, labLevels, modules: [...ACCOUNT.modules, { ...ASSIST, ...over }] })

  it('gives every stat the value the Workshop formula gives', () => {
    const account = { ...withAssist(), relicBonuses: {} }
    const shown = (stat: string) => computeWorkshopScreenValue({
      stat, level: account.workshopLevels[stat]!, labLevels: account.labLevels, selectedLabLevels: { range: 0 },
      cards: account.equippedCards.map(card => ({ ...card, active: true })),
      modules: account.modules.map(module => ({
        category: module.category, role: module.role, rarityLabel: module.rarityLabel, level: module.level,
        substatEffectIds: module.effects.slice(0, moduleOpenSubstatSlots(module.level, module.rarityLabel)),
        ...(module.role === 'assist' ? { mainEfficiency: 0.26, substatEfficiency: 0.44 } : {}),
      })),
    })!.value
    const c = columns(account)
    expect(c.DJ5! / shown('Damage')).toBeCloseTo(1, 6)
    expect(c.DK5! * 100).toBeCloseTo(shown('Critical Chance'), 6)
    expect(c.DL5).toBeCloseTo(shown('Critical Factor'), 6)
    expect(c.DN5).toBeCloseTo(shown('Super Crit Mult'), 6)
    /* The screen's 11.76 targets are 11 shots. */
    expect(shown('Multishot Targets')).toBeCloseTo(11.76, 6)
    expect(c.DQ5).toBeCloseTo(1 + shown('Multishot Chance') / 100 * 10, 6)
  })

  it('rounds the Bounce Shot targets it adds down, as the game does', () => {
    /* +4 targets alone: 24% of them is none, 25% is one. */
    const at = (stones: number) => effective(withAssist({ effects: [58], assistSubstatEfficiencyLevel: stones }, ACCOUNT.labLevels))
    expect(at(23)).toBe(at(0))
    expect(at(24)).toBeGreaterThan(at(23))
  })

  it('counts a slot only up to what the module\'s rarity allows', () => {
    expect(effective(withAssist({ rarityLabel: 'Epic', level: 300 }))).toBe(effective(withAssist({ rarityLabel: 'Epic', level: 60 })))
    const main = (level: number) => effective({ ...ACCOUNT, modules: [{ ...ACCOUNT.modules[0]!, level }] })
    expect(main(300)).toBe(main(120))
    expect(main(120)).toBeGreaterThan(main(100))
  })

  it('counts the first substat of a Common module alone', () => {
    const common = (effects: number[]) => effective(withAssist({ rarityLabel: 'Common', level: 20, effects }))
    expect(common([13, 7])).toBe(common([13]))
    expect(common([13])).toBeGreaterThan(common([]))
  })

  it('passes the model\'s own input check', () => {
    const { config, levels } = buildEffectiveDamageInputs(withAssist())
    expect(checkEffectiveDamageInputs(config, levels).issues).toEqual([])
  })
})
