/**
 * What a battle adds to an account's Workshop stats: the boosts its Dissonant runs earned, its perks
 * and its assist modules. The runs, choices and levels here are made up.
 */
import { describe, expect, it } from 'vitest'
import planningFixture from '../../fixtures/save/planning-t7.snapshots.json'
import { PERK_INDEX_BY_ULTIMATE_WEAPON, buildSurvivalState, dissonanceWavesFromRuns, readSurvivalAccount, readSurvivalRunFacts, survivalDissonantBoost, survivalPerkPlan } from '../../src/save/survival'
import type { SurvivalAccountReading } from '../../src/save/survival'
import { readModulesFromSaveRoot } from '../../src/save/modules'

const snapshot = planningFixture.snapshots.at(-1) as unknown as { meta: unknown, runs: unknown, readers: Record<string, unknown> }
const modules = snapshot.readers.readModulesFromSaveRoot as { equipped: Record<string, unknown>[] }
const reading = readSurvivalAccount({
  ...snapshot,
  readers: { ...snapshot.readers, readModulesFromSaveRoot: { equipped: modules.equipped.map(m => ({ ...m, level: 105, rarityLabel: 'Legendary +' })) } },
}) as SurvivalAccountReading

describe('the boosts of Dissonant runs', () => {
  const run = (dissonanceType: number, tier: number, wave: number) => ({ dissonanceType, tier, wave })
  const runs = [run(1, 7, 3676), run(1, 7, 1200), run(2, 6, 1719), run(3, 7, 2889), run(0, 7, 4842)]

  it('keep the best wave of each tier, from the runs without Attack and without Defense only', () => {
    const waves = dissonanceWavesFromRuns(runs)
    expect(waves.attack).toEqual([0, 0, 0, 0, 0, 0, 0, 3676])
    expect(waves.defense).toEqual([0, 0, 0, 0, 0, 0, 1719])
  })

  it('multiply health and damage by the wiki\'s x4.001 at wave 4243, on that tier', () => {
    const boosted = { ...reading, dissonanceWaves: dissonanceWavesFromRuns([run(1, 7, 4243), run(2, 7, 4243)]) }
    expect(survivalDissonantBoost(boosted, 7, 'defense')).toBeCloseTo(4.001, 2)
    const plain = { ...reading, dissonanceWaves: { attack: [], defense: [] } }
    const health = (from: SurvivalAccountReading, tier: number) => buildSurvivalState(from, tier).state.bonuses.healthMultiplier
    expect(health(boosted, 7) / health(plain, 7)).toBeCloseTo(4.001, 2)
    /* Another tier gets the echo only: 0.5% of the bonus. */
    expect(health(boosted, 9) / health(plain, 9)).toBeCloseTo(1 + 3.001 * 0.005, 4)
  })

  it('leave a Dissonant run out of what farming runs measure', () => {
    const farming = { battleDate: '2026-12-01T10:00:00.000Z', tier: 7, wave: 2000, realTime: 10_000, damageTaken: 1e12, killedBy: 0, totalEnemies: 1e5, totalBasic: 1e5 }
    expect(readSurvivalRunFacts(farming)).not.toBeNull()
    expect(readSurvivalRunFacts({ ...farming, dissonanceType: 2 })).toBeNull()
  })
})

describe('the perk plan of an AFK run', () => {
  const choices = { autoPickPerk: true, autoPickOrder: [41, 10, 24, 3, 0], bannedIndices: [45], firstPerkIndices: [10, null, null] }
  const labs = { unlock_perks: 1, auto_pick_perks: 1, auto_pick_ranking: 3, first_perk_choice: 1, perk_option_quantity: 2, waves_required: 8 }

  it('ranks as many perks as Auto Pick Ranking has levels', () => {
    expect(survivalPerkPlan(choices, labs, [true, false, true])).toMatchObject({
      options: 4, firstPerks: [10], rankedPerks: [41, 10, 24], closedPerks: [45], ultimateWeaponPerks: [25, 22], wavesRequiredLabLevel: 8,
    })
    expect(survivalPerkPlan(choices, { ...labs, auto_pick_ranking: 0 }, [])?.rankedPerks).toEqual([])
  })

  it('closes the random weapon perk once every weapon is owned', () => {
    expect(survivalPerkPlan(choices, labs, PERK_INDEX_BY_ULTIMATE_WEAPON.map(() => true))?.closedPerks).toEqual([45, 11])
  })

  it('is null without auto-pick, and the state says it has no perks', () => {
    expect(survivalPerkPlan({ ...choices, autoPickPerk: false }, labs, [])).toBeNull()
    expect(survivalPerkPlan(choices, { ...labs, auto_pick_perks: 0 }, [])).toBeNull()
    expect(survivalPerkPlan(null, labs, [])).toBeNull()
    const built = buildSurvivalState({ ...reading, perkPlan: null }, 7)
    expect(built.state.perks).toBeUndefined()
    expect(built.warnings.join(' ')).toMatch(/no perks/)
  })
})

describe('assist slots', () => {
  it('are read with both efficiency levels', () => {
    const slot = { type: 0, unlocked: true, level: 100, mainEffectEfficiencyLevel: 12, substatEfficiencyLevel: 33, uniqueEffectEfficiencyLevel: 0, equippedModule: { infoIndex: 9, currentRarity: 15, level: 100 } }
    const assist = readModulesFromSaveRoot({ moduleEquipped: [], assistModuleSlots: [slot] })!.equipped[0]
    expect([assist.assistMainEfficiencyLevel, assist.assistSubstatEfficiencyLevel]).toEqual([12, 33])
  })
})
