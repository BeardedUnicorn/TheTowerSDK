/**
 * Which weapons Ultimate Crit's mastery is worth something on.
 *
 * Game data v30.0.2 (`facts/v30.0.2/weapon-damage.json`): the card rolls for five weapons, its mastery
 * raises the chance for Chain Lightning only. The sheet adds it to all of them.
 */
import { describe, expect, it } from 'vitest'
import states from '../../fixtures/mechanics/effective-paths-edamage-states.fixtures.json'
import { computeEffectiveDamage } from '../../src/mechanics/effective-paths/edamage-compute'
import type { EffectiveDamageConfig } from '../../src/mechanics/effective-paths/edamage-config'
import { planEffectiveDamagePath } from '../../src/mechanics/effective-paths/edamage-plan'
import { configFromSheet, levelsFromSheet } from './helpers/effective-paths-damage-sheet'

/* An account with the card, several weapons and no mastery yet. */
const { cells } = states[0]
const sheetConfig = configFromSheet(cells)
const levels = levelsFromSheet(cells)
const config: EffectiveDamageConfig = { ...sheetConfig, hideNonUnlockedLabs: false, ultimateCritMasteryOnEveryWeapon: undefined }
const maxed = { ...levels, lab: { ...levels.lab, ultimateCritMastery: 9 } }

const mastered = (from: EffectiveDamageConfig): EffectiveDamageConfig => ({
  ...from, cards: { ...from.cards, 'Ultimate Crit Mastery': { ...from.cards['Ultimate Crit Mastery'], active: true } },
})
const lock = (from: EffectiveDamageConfig, keep: (weapon: string) => boolean): EffectiveDamageConfig => ({
  ...from,
  ultimateWeapons: Object.fromEntries(Object.entries(from.ultimateWeapons)
    .map(([name, row]) => [name, { ...row, unlocked: row.unlocked && keep(name) }])) as EffectiveDamageConfig['ultimateWeapons'],
})
const gain = (from: EffectiveDamageConfig) =>
  computeEffectiveDamage(mastered(from), maxed).effectiveDamage / computeEffectiveDamage(from, maxed).effectiveDamage - 1
const asSheet = (from: EffectiveDamageConfig) => ({ ...from, ultimateCritMasteryOnEveryWeapon: true })

describe('Ultimate Crit\'s mastery', () => {
  it('starts from an account it can matter to', () => {
    expect(config.cards['Ultimate Crit'].active).toBe(true)
    expect(config.cards['Ultimate Crit Mastery'].active).toBe(false)
    expect(config.ultimateWeapons['Chain Lightning'].unlocked).toBe(true)
  })

  it('is worth less than the sheet says on a mixed build', () => {
    expect(gain(config)).toBeGreaterThan(0)
    expect(gain(config)).toBeLessThan(gain(asSheet(config)))
  })

  it('is worth nothing without Chain Lightning, where the sheet still gives it a gain', () => {
    const without = lock(config, name => name !== 'Chain Lightning')
    expect(gain(without)).toBe(0)
    expect(gain(asSheet(without))).toBeGreaterThan(0)
  })

  it('changes nothing until it is bought: the card reaches every weapon either way', () => {
    expect(computeEffectiveDamage(config, levels).effectiveDamage).toBe(computeEffectiveDamage(asSheet(config), levels).effectiveDamage)
  })

  it('has its lab offered only with Chain Lightning', () => {
    const excluded = (from: EffectiveDamageConfig) => planEffectiveDamagePath({ config: from, levels, variant: 'lab-time', steps: 1 })
      .excluded.map(entry => entry.sheetName)
    const without = mastered(lock(config, name => name !== 'Chain Lightning'))
    expect(excluded(mastered(config))).not.toContain('Ultimate Crit Mastery')
    expect(excluded(without)).toContain('Ultimate Crit Mastery')
    expect(excluded(asSheet(without))).not.toContain('Ultimate Crit Mastery')
  })
})
