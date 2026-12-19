import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  CARD_TEMPLATES,
  computeModuleStat,
  findLabResearchByIndex,
  findModuleEffect,
  RELIC_GAME_TABLE_BY_INDEX,
  VAULT_V29_POWER,
  WORKSHOP_DATA,
  WORKSHOP_STAT_UNITS,
} from '../../src/data'
import { computeInRunCardValue, computeWorkshopScreenValue, WORKSHOP_SCREEN_FORMULA_BY_STAT } from '../../src/mechanics'
import type { WorkshopScreenInput } from '../../src/mechanics'

/**
 * Every workshop stat, worked out twice: by the SDK, and straight from the steps game data v30.0.2
 * gives (`facts/v30.0.2/stat-formulas.json`) with the game's own lab, card, mastery, vault and module
 * values. Each build draws every input at random, so a term the SDK left out or put in the wrong
 * place shows up as a different number.
 */
interface Term {
  lab?: number, relic?: string, vault?: number, enhancement?: string, card?: number, cardMastery?: number
  substat?: number, unique?: number, equipped?: number, dissonance?: string, moduleMainStat?: string
  perk?: number, perkDown?: number
  times?: number, battleOnly?: boolean, plusOne?: boolean, atSelectedLevel?: boolean, ofGainFromLevels?: boolean, rangeOf?: string
}
type Step = Partial<Record<'multiply' | 'add' | 'subtract', Term[]>>
interface Stat { index: number, name: string, steps: Step[], min?: number, max?: number, softCap?: { from: number, to: number, share: number } }
interface Facts { gameVersion: string, build: number, enhancementPerLevel: number, attack: Stat[], defense: Stat[], utility: Stat[], ultimateWeapons: { weapon: string, stat: string, steps: Step[] }[] }

const read = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../../facts/v30.0.2/${name}.json`, import.meta.url), 'utf8')) as T
const facts = read<Facts>('stat-formulas')
const labs = new Map(read<{ labs: { index: number, levels: { level: number, benefit: number }[] }[] }>('lab-ladders').labs.map(lab => [lab.index, lab.levels]))
const cards = new Map(read<{ cards: { index: number, levelValues: number[] }[] }>('cards').cards.map(card => [card.index, card.levelValues]))
const masteries = new Map(read<{ masteries: { cardIndex: number, values: number[] }[] }>('card-masteries').masteries.map(row => [row.cardIndex, row.values]))
const modules = read<{ modules: { id: number, name: string, unique: { values: Record<string, number> } | null }[], substats: { clusterId: number, values: Record<string, number> }[] }>('modules')

/** The SDK's name for a stat where it is not the game's. */
const SDK_STAT: Record<string, string> = { 'Attack Range': 'Range', 'Defense %': 'Defense Percent', 'Thorn Damage': 'Thorns' }
const SDK_CARD: Record<number, string> = {
  0: 'dmg', 1: 'as', 2: 'hp', 3: 'regen', 4: 'range', 5: 'cash', 10: 'crit-chance', 12: 'def', 13: 'fort', 15: 'freeups', 23: 'rpc',
}
/** `Critical Factor +` on the game's screen is `Critical Factor` in the SDK. */
const sdkEnhancement = (name: string): string => name.replace(/ \+$/, '').replace('Damage/meter', 'Damage / Meter')
const stats = [...facts.attack, ...facts.defense, ...facts.utility]
const sdkStat = (stat: Stat): string => SDK_STAT[stat.name] ?? stat.name
const tableOf = (stat: string) => (WORKSHOP_DATA as unknown as Record<string, Record<string, { value: number }>>)[stat]
const termsOf = (kind: keyof Term) => [...new Set(stats.flatMap(stat => stat.steps.flatMap(step => Object.values(step).flat())).flatMap(term => term[kind] ?? []))]

/** A small seeded generator, so a failure can be run again. */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

/** One random build, as the SDK takes it and as the facts' terms read it. */
function drawBuild(seed: number) {
  const next = random(seed)
  const pick = (max: number) => Math.floor(next() * (max + 1))
  const chance = (share: number) => next() < share

  const labLevel = new Map(termsOf('lab').map(index => [index as number, pick(labs.get(index as number)!.length)]))
  const slug = (index: number) => findLabResearchByIndex(index)!.slug
  const labValue = (index: number): number => {
    const level = labLevel.get(index)!
    const ladder = labs.get(index)!
    // Level 0 is one step below level 1 on these labs, all of which rise evenly.
    return level > 0 ? ladder[level - 1].benefit : 2 * ladder[0].benefit - ladder[1].benefit
  }
  const relics = Object.fromEntries(termsOf('relic').map(stat => [stat as string, stat === 'WallRebuild' ? 5 * pick(3) : pick(20) / 100]))
  const vaultLevel = new Map(termsOf('vault').map(id => [id as number, pick(VAULT_V29_POWER.upgrades.find(row => row.vaultId === id)!.levelValues.length)]))
  const enhancement = new Map(termsOf('enhancement').map(name => [name as string, pick(60)]))
  const cardLevel = new Map(termsOf('card').map(index => [index as number, chance(0.7) ? 1 + pick(6) : 0]))
  const masteryLevel = new Map(termsOf('cardMastery').map(index => [index as number, chance(0.7) ? pick(9) : undefined]))

  // One effect of each kind, spread over a Cannon, an Armor and a Generator module.
  const effects = new Map<number, number>()
  for (let id = 1; id < 400; id += 1) {
    const effect = findModuleEffect(id)
    if (effect && !effects.has(effect.clusterIndex) && chance(0.5)) effects.set(effect.clusterIndex, id)
  }
  const cannon = ['Being Annihilator', 'Astral Deliverance', 'Acceleration Augment'][pick(2)]
  const dissonantBoost = { attack: 1 + pick(50) / 100, defense: 1 + pick(50) / 100 }
  const towerRangeMetres = 60 + pick(60)

  const input: Omit<WorkshopScreenInput, 'stat' | 'level'> = {
    labLevels: Object.fromEntries([...labLevel].map(([index, level]) => [slug(index), level])),
    selectedLabLevels: Object.fromEntries([3, 17].map(index => [slug(index), labLevel.get(index)!])),
    relicBenefitByStat: relics,
    cards: [...new Set([...cardLevel.keys(), ...masteryLevel.keys()])].map(index => ({
      slug: SDK_CARD[index], level: cardLevel.get(index) || 1, active: (cardLevel.get(index) ?? 0) > 0, masteryLevel: masteryLevel.get(index),
    })),
    modules: ['Cannon', 'Armor', 'Generator'].map(category => ({
      category, rarityLabel: 'Mythic', level: 120, substatEffectIds: [...effects.values()], name: category === 'Cannon' ? cannon : undefined,
    })),
    dissonantBoost,
    enhancementLevels: Object.fromEntries([...enhancement].map(([name, level]) => [sdkEnhancement(name), level])),
    vaultLevels: Object.fromEntries([...vaultLevel].map(([id, level]) => {
      const row = VAULT_V29_POWER.upgrades.find(upgrade => upgrade.vaultId === id)!
      return [`v29:power:${row.category}:${row.name}`, level]
    })),
    towerRangeMetres,
  }

  const value = (term: Term, multiplies: boolean, gain: number): number | null => {
    const times = term.times ?? 1
    const total = (share: number) => multiplies ? 1 + share * times : share * times
    if (term.battleOnly) return null
    if (term.lab !== undefined) return labValue(term.lab) * times
    if (term.relic !== undefined) return total(relics[term.relic])
    if (term.vault !== undefined) {
      const row = VAULT_V29_POWER.upgrades.find(upgrade => upgrade.vaultId === term.vault)!
      const level = vaultLevel.get(term.vault)!
      const stored = level > 0 ? row.levelValues[level - 1] : 0
      return total((row.unit === 'percent' ? stored / 100 : stored) * (term.ofGainFromLevels ? gain : 1))
    }
    if (term.enhancement !== undefined) return 1 + facts.enhancementPerLevel * enhancement.get(term.enhancement)! * times
    if (term.card !== undefined) {
      const level = cardLevel.get(term.card)!
      return level > 0 ? cards.get(term.card)![level - 1] * times : null
    }
    if (term.cardMastery !== undefined) {
      const level = masteryLevel.get(term.cardMastery)
      const active = (cardLevel.get(term.cardMastery) ?? 0) > 0
      return active && level !== undefined ? masteries.get(term.cardMastery)![level] * times + (term.plusOne ? 1 : 0) : null
    }
    if (term.substat !== undefined) {
      const effect = findModuleEffect(effects.get(term.substat) ?? 0)
      const stored = effect ? modules.substats.find(row => row.clusterId === term.substat)!.values[effect.rarityName] : 0
      return total(stored)
    }
    if (term.equipped !== undefined) {
      const name = modules.modules.find(row => row.id === term.equipped)!.name
      return cannon === name ? times * (term.rangeOf ? towerRangeMetres / 10 : 1) : null
    }
    if (term.unique !== undefined) {
      const row = modules.modules.find(entry => entry.id === term.unique)!
      return cannon === row.name ? row.unique!.values.Mythic * times : null
    }
    if (term.dissonance !== undefined) return term.dissonance === 'DamageBoost' ? dissonantBoost.attack : dissonantBoost.defense
    if (term.moduleMainStat !== undefined) {
      return computeModuleStat({ type: term.moduleMainStat.toLowerCase() as 'cannon' | 'armor', rarityLabel: 'Mythic', level: 120 })
    }
    throw new Error(`unknown term ${JSON.stringify(term)}`)
  }

  const game = (stat: Stat, level: number): number => {
    const name = sdkStat(stat)
    const start = tableOf(name)[String(level)].value
    let result = start
    for (const step of stat.steps) {
      for (const term of step.multiply ?? []) result *= value(term, true, 0) ?? 1
      for (const term of step.add ?? []) result += value(term, false, start - tableOf(name)['0'].value) ?? 0
      for (const term of step.subtract ?? []) result -= value(term, false, 0) ?? 0
    }
    const cap = stat.softCap
    if (cap && result >= cap.from) result *= 1 - cap.share * (Math.min(result, cap.to) - cap.from) / (cap.to - cap.from)
    result = Math.min(stat.max ?? Infinity, Math.max(stat.min ?? -Infinity, result))
    const unit = WORKSHOP_STAT_UNITS[name as keyof typeof WORKSHOP_STAT_UNITS]
    return (result / unit.tableDivisor + unit.offset) * (unit.unit === 'fraction' ? 100 : 1)
  }
  return { input, game }
}

describe('the workshop stats of game data v30.0.2', () => {
  it('reads facts for the right build, with every upgrade', () => {
    expect([facts.gameVersion, facts.build]).toEqual(['v30.0.2', 1330])
    expect(stats.map(sdkStat).sort()).toEqual(Object.keys(WORKSHOP_SCREEN_FORMULA_BY_STAT).sort())
    expect(stats).toHaveLength(48)
  })

  it('names relics and cards the SDK knows', () => {
    const known = new Set([...RELIC_GAME_TABLE_BY_INDEX.values()].map(row => row.stat))
    expect(termsOf('relic').filter(stat => !known.has(stat as never))).toEqual([])
    expect([...termsOf('card'), ...termsOf('cardMastery')].filter(index => !CARD_TEMPLATES.some(card => card.id === SDK_CARD[index as number]))).toEqual([])
  })

  it.each(stats.map(stat => [sdkStat(stat), stat] as const))('%s is put together as the game does it', (name, stat) => {
    const top = Math.max(...Object.keys(tableOf(name)).map(Number))
    for (let seed = 1; seed <= 60; seed += 1) {
      const { input, game } = drawBuild(seed)
      for (const level of [0, Math.floor(top / 2), top]) {
        const sdk = computeWorkshopScreenValue({ ...input, stat: name, level })!
        const due = game(stat, level)
        expect(Math.abs(sdk.value - due), `${name} L${level}, build ${seed}: SDK ${sdk.value}, game ${due}`)
          .toBeLessThanOrEqual(Math.max(1e-4, Math.abs(due) * 2e-6))
        expect(sdk.unread).toEqual([])
      }
    }
  })

  it('is the same on an in-run card', () => {
    const { input } = drawBuild(7)
    for (const stat of Object.keys(WORKSHOP_SCREEN_FORMULA_BY_STAT)) {
      expect(computeInRunCardValue({ ...input, stat, level: 1 })!.value).toBe(computeWorkshopScreenValue({ ...input, stat, level: 1 })!.value)
    }
  })
})
