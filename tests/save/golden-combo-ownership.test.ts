import { describe, expect, it } from 'vitest'
import { buildEffectiveEconomyInputsFromSave } from '../../src/save/effective-paths/from-save'
import { computeEffectiveEconomy, planEffectiveEconomyPath } from '../../src/mechanics/effective-paths'
import { UW_PLUS_UNLOCK_STONE_COSTS_BY_OWNED } from '../../src/data/ultimate-weapons/unlocks'

/*
 * Golden Combo bought and Golden Combo locked are different accounts, and a save writes plus level 0
 * for both. Wiki, Ultimate Weapon Plus: "The level of the ability once unlocked will be level 0", so
 * level 0 already pays 1.0003 a kill and only the unlock flag tells the two apart.
 */
const SLOTS = 10
const GOLDEN_TOWER = 5
const flags = (on: number[]) => Array.from({ length: SLOTS }, (_, slot) => on.includes(slot))

function save(plusUnlockedSlots: number[], overrides: Record<string, unknown> = {}) {
  return {
    ultimateWeaponsSystemUnlocked: true,
    ultimateWeaponUnlocked: flags([0, 1, 2, 3, 4, 5, 6, 7, 8]),
    ultimateWeaponOn: flags([0, 1, 2, 3, 4, 5, 6, 7, 8]),
    ultimateWeaponPlusUnlocked: flags(plusUnlockedSlots),
    ultimateWeaponPlusOn: flags(plusUnlockedSlots),
    ultimateWeaponPlusLevel: Array.from({ length: SLOTS }, () => 0),
    ultimateWeaponLevel: Array.from({ length: SLOTS * 3 }, () => 5),
    ...overrides,
  }
}

const stonePlan = (root: unknown, steps = 40) => {
  const { config, levels } = buildEffectiveEconomyInputsFromSave(root)
  return planEffectiveEconomyPath({
    config: { ...config, coinsPerKill: { ...config.coinsPerKill, value: 2 } },
    levels,
    variant: 'stone',
    steps,
  })
}

describe('a locked Golden Combo', () => {
  it('is read as level -1, not as an owned level 0', () => {
    const { config, levels, mapped } = buildEffectiveEconomyInputsFromSave(save([]))
    expect(config.weapons.goldenTower.goldenCombo).toBe(-1)
    expect(levels.stone.goldenComboStone).toBe(-1)
    expect(mapped).toContain('GT Golden Combo')
  })

  it('pays nothing, where an owned level 0 pays', () => {
    const multiplier = (root: unknown) => {
      const { config, levels } = buildEffectiveEconomyInputsFromSave(root)
      return computeEffectiveEconomy(config, levels).columns.DC5
    }
    expect(multiplier(save([]))).toBe(1)
    expect(multiplier(save([GOLDEN_TOWER]))).toBeGreaterThan(1)
  })

  it('is priced at the next Ultimate Weapon Plus unlock, by how many are owned', () => {
    for (const owned of [[], [0, 1, 2]]) {
      const first = stonePlan(save(owned)).steps.find(step => step.name === 'GT Golden Combo')
      expect(first, `${owned.length} owned`).toMatchObject({
        level: 0, cost: UW_PLUS_UNLOCK_STONE_COSTS_BY_OWNED[owned.length],
      })
    }
  })

  it('is worth something to unlock, so a path can rank it', () => {
    const first = stonePlan(save([])).steps.find(step => step.name === 'GT Golden Combo')
    expect(first!.gain).toBeGreaterThan(0)
  })

  it('is left out, with the reason, when the save cannot say how many are owned', () => {
    const { config, levels } = buildEffectiveEconomyInputsFromSave(save([]))
    const plan = planEffectiveEconomyPath({
      config: { ...config, ownedUwPlusCount: undefined }, levels, variant: 'stone', steps: 3,
    })
    expect(plan.excluded.find(entry => entry.sheetName === 'GT Golden Combo')?.reason).toMatch(/next UW\+ unlock price/)
  })
})

describe('an owned Golden Combo', () => {
  it('keeps the level the save holds, and is priced as an upgrade', () => {
    const root = save([GOLDEN_TOWER])
    const { config, levels } = buildEffectiveEconomyInputsFromSave(root)
    expect(config.weapons.goldenTower.goldenCombo).toBe(0)
    expect(levels.stone.goldenComboStone).toBe(0)
    expect(config.ownedUwPlusCount).toBe(1)
    expect(stonePlan(root).steps.find(step => step.name === 'GT Golden Combo')?.level).toBe(1)
  })

  it('is not called locked by a save with no plus list', () => {
    const { config } = buildEffectiveEconomyInputsFromSave(save([], { ultimateWeaponPlusUnlocked: undefined }))
    expect(config.weapons.goldenTower.goldenCombo).toBe(0)
    expect(config.ownedUwPlusCount).toBeUndefined()
  })
})

describe('raising Golden Combo along a stone path', () => {
  it('moves the economy at every step, not only the level', () => {
    const plan = stonePlan(save([GOLDEN_TOWER]), 60)
    const steps = plan.steps.filter(step => step.name === 'GT Golden Combo')
    expect(steps.length).toBeGreaterThan(1)
    for (const step of steps) expect(step.gain, `level ${step.level}`).toBeGreaterThan(0)
  })
})
