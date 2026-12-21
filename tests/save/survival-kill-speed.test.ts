/**
 * What the survival model takes from an account beyond its Workshop: the multipliers its labs, cards,
 * modules and relics give, and the kill speed its runs measured.
 *
 * The account is the Tier 7 one of `fixtures/save/planning-t7.snapshots.json`. That fixture keeps its
 * modules' effects and not their levels, so the levels here are made up, as is the runs' damage by
 * source.
 */
import { describe, expect, it } from 'vitest'
import planningFixture from '../../fixtures/save/planning-t7.snapshots.json'
import survivalFixture from '../../fixtures/save/survival-t7.snapshots.json'
import { MODULE_SUBSTAT_SLOT_LEVELS } from '../../src/data'
import { computeWorkshopScreenValue } from '../../src/mechanics/workshop'
import { survivalEnemyBaseAtLevel } from '../../src/mechanics/survival'
import { buildSurvivalState, listSurvivalRunFacts, readSurvivalAccount, readSurvivalRunFacts } from '../../src/save/survival'
import type { SurvivalAccountReading } from '../../src/save/survival'
import { buildWorkshopScreenInputs } from '../../src/save/workshop'
import type { WorkshopScreenReaders } from '../../src/save/workshop'

const bare = readSurvivalAccount(survivalFixture.snapshots.at(-1)) as SurvivalAccountReading
const snapshot = planningFixture.snapshots.at(-1) as unknown as { meta: unknown, runs: unknown, readers: Record<string, unknown> }
const trimmed = snapshot.readers.readModulesFromSaveRoot as { equipped: Record<string, unknown>[] }
const NAMES: Record<string, string> = { Cannon: 'Bounce Blitzer', Armor: 'Negative Mass Projector', Generator: 'Galaxy Compressor', Core: 'Harmony Conductor' }
const readers: Record<string, unknown> = {
  ...snapshot.readers,
  readModulesFromSaveRoot: {
    equipped: trimmed.equipped.map(m => ({ ...m, level: 105, rarityLabel: 'Legendary +', mappedName: NAMES[m.category as string] })),
  },
}
const account = readSurvivalAccount({ ...snapshot, readers }) as SurvivalAccountReading
const screenReaders = {
  workshop: readers.readWorkshopFromSaveRoot,
  cards: readers.readCardsFromSaveRoot,
  labs: readers.readLabsFromSaveRoot,
  modules: readers.readModulesFromSaveRoot,
  relics: readers.readRelicsFromSaveRoot,
} as WorkshopScreenReaders

/* A Tier 7 run whose damage is split by source; `orbs` is the share the orbs dealt. */
const run = (day: number, wave: number, orbs: number) => ({
  battleDate: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`,
  tier: 7, wave, realTime: 10_000, damageTaken: 1e12, defensePercentBlocked: 4e12, killedBy: 0,
  recoveryPackages: wave / 2, recoveryPackagesRegen: 1e12, totalEnemies: wave * 60, totalBasic: wave * 60,
  orbDamage: orbs * 1e20, projectilesDamage: (1 - orbs) * 1e20,
})

describe('the Workshop screen\'s inputs, from the save readers', () => {
  const inputs = buildWorkshopScreenInputs(screenReaders)

  it('counts a substat only once the module\'s level has opened its slot', () => {
    expect(MODULE_SUBSTAT_SLOT_LEVELS).toHaveLength(8)
    expect(inputs?.modules).toHaveLength(4)
    /* Level 105 has opened four slots; the fixture's modules hold six effects. */
    for (const module of inputs?.modules ?? []) expect(module.substatEffectIds).toHaveLength(4)
  })

  it.each([['Common', 1], ['Epic', 3], ['Legendary', 3], ['Legendary +', 4], ['Mythic +', 5], ['Ancestral', 6], ['Ancestral 5', 8]])(
    'opens no slot past the level cap of a %s module: %i at slot level 300',
    (rarityLabel, open) => {
      const effects = [1, 2, 3, 4, 5, 6, 7, 8]
      const at = (level: number) => buildWorkshopScreenInputs({
        ...screenReaders,
        modules: { equipped: ['primary', 'assist'].map(role => ({ category: 'Cannon', role, rarityLabel, level, effects })) } as never,
      })?.modules.map(module => module.substatEffectIds)
      expect(at(300)).toEqual([effects.slice(0, open), effects.slice(0, open)])
      /* Level 41 opens the third slot whatever the rarity; a Common module never has a second. */
      const early = effects.slice(0, Math.min(open, 2))
      expect(at(40)).toEqual([early, early])
    },
  )

  it('takes a mastery at its lab\'s level, and only once it is bought', () => {
    const mastered = buildWorkshopScreenInputs({
      ...screenReaders,
      cards: { equippedCards: [{ slug: 'hp', name: 'Health', level: 7, masteryUnlocked: true }, { slug: 'dmg', name: 'Damage', level: 7 }] },
      labs: { researches: [{ slug: 'health_mastery', level: 3 }] },
    })
    expect(mastered?.cards).toEqual([{ slug: 'hp', level: 7, active: true, masteryLevel: 3 }, { slug: 'dmg', level: 7, active: true }])
  })

  it('is null without modules, rather than a value with them missing', () => {
    expect(buildWorkshopScreenInputs({ ...screenReaders, modules: null })).toBeNull()
    expect(buildWorkshopScreenInputs({ ...screenReaders, modules: trimmed as never })).toBeNull()
    expect(buildWorkshopScreenInputs({ ...screenReaders, modules: { equipped: [{ category: 'Core' }] } })?.modules).toEqual([])
  })
})

describe('the account\'s stats', () => {
  it('multiply Health by everything the screen does, not the card alone', () => {
    expect(account.stats?.healthMultiplier).toBeGreaterThan(10)
    const inputs = buildWorkshopScreenInputs(screenReaders)
    const level = account.workshopLevels['Health'] ?? 0
    const shown = computeWorkshopScreenValue({ stat: 'Health', level, ...inputs })?.value ?? 0
    const table = computeWorkshopScreenValue({ stat: 'Health', level })?.value ?? 1
    expect(buildSurvivalState(account, 7).state.bonuses.healthMultiplier).toBeCloseTo(shown / table, 9)
  })

  it('fall back to the Health card for a reading without modules, and say so', () => {
    expect(bare.stats).toBeNull()
    const built = buildSurvivalState(bare, 7)
    expect(built.state.bonuses.healthMultiplier).toBe(4)
    expect(built.warnings.join(' ')).toMatch(/Health card only/)
    expect(buildSurvivalState(account, 7).warnings.join(' ')).not.toMatch(/Health card only/)
  })
})

describe('kill speed from the runs', () => {
  const runs = listSurvivalRunFacts([run(1, 2000, 0.9), run(2, 2200, 0.8), run(3, 2100, 0.9)])
  const built = buildSurvivalState(account, 7, { measureFrom: runs })

  it('takes the median run\'s split', () => {
    /* The damage part alone: a rate for the shares would cap how long an enemy lives. */
    expect(built.state.healthShareKillRate).toBeUndefined()
    const each = runs.map(r => (r.damageBySource?.projectiles ?? 0) / (r.damageBySource?.orbs ?? 1) * survivalEnemyBaseAtLevel(7, r.wave).hp)
    expect(built.state.effectiveDamage / [...each].sort((a, b) => a - b)[1]).toBeCloseTo(1, 9)
    expect(built.warnings.join(' ')).not.toMatch(/kill speed/)
  })

  it('measures against the health enemies had, held back by the run\'s level skips', () => {
    const skipped = buildSurvivalState(account, 7, { measureFrom: runs.map(r => ({ ...r, healthLevelSkips: 500 })) })
    const each = runs.map(r => (r.damageBySource?.projectiles ?? 0) / (r.damageBySource?.orbs ?? 1) * survivalEnemyBaseAtLevel(7, r.wave - 500).hp)
    expect(skipped.state.effectiveDamage / [...each].sort((a, b) => a - b)[1]).toBeCloseTo(1, 9)
    expect(skipped.state.effectiveDamage).toBeLessThan(built.state.effectiveDamage / 5)
  })

  it('scales the damage part by how much harder the account hits than it did then', () => {
    const now = account.stats?.damage
    expect(now).toBeDefined()
    if (!now) return
    const then = runs.map(r => ({ ...r, damageStats: { ...now, damage: now.damage / 4 } }))
    const grown = buildSurvivalState(account, 7, { measureFrom: then })
    expect(grown.state.effectiveDamage / built.state.effectiveDamage).toBeCloseTo(4, 9)
  })

  it('keeps plain Damage for a build that kills by damage, or runs that do not split it', () => {
    for (const measureFrom of [listSurvivalRunFacts([run(1, 2000, 0.01)]), runs.map(r => ({ ...r, damageBySource: null }))]) {
      const plain = buildSurvivalState(account, 7, { measureFrom })
      expect(plain.state.healthShareKillRate).toBeUndefined()
      expect(plain.state.effectiveDamage).toBe(account.stats?.damage.damage)
      expect(plain.warnings.join(' ')).toMatch(/kill speed is the Damage value alone/)
    }
  })

  it('takes Smite out of Chain Lightning, whose counter holds both', () => {
    const facts = readSurvivalRunFacts({ ...run(1, 2000, 0.5), chainLightningDamage: 5e19, smiteDamage: 2e19 })
    expect(facts?.damageBySource).toMatchObject({ chainLightning: 3e19, smite: 2e19 })
  })
})
