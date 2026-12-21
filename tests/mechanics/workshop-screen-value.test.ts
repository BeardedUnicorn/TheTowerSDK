import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { CARD_TEMPLATES, computeLabValueAtLevel, computeModuleStat, findModuleEffect, findToolLabBySlug, WORKSHOP_DATA } from '../../src/data'
import { formatGameNumber } from '../../src/formatting'
import {
  computeWorkshopScreenValue,
  dissonantBoostOfType,
  totalRelicBenefitByStat,
  WORKSHOP_SCREEN_FORMULA_BY_STAT,
} from '../../src/mechanics'
import type { WorkshopScreenInput, WorkshopScreenModule } from '../../src/mechanics'

/*
 * The Workshop screen of 2026-11-24 (facts/v29.2.2/live-ui-check.json), rebuilt by one function
 * from the account's own inputs. Before `computeWorkshopScreenValue`, each of these was composed by
 * hand from five SDK parts; the facts record the formula each one needed.
 *
 * The inputs go in whole, as a save would supply them: all fifteen active cards, all four modules,
 * every relic and both boosts. A formula that read one source too many would fail here as surely
 * as one that read one too few.
 */

interface Facts {
  workshopValues: { stat: string, level: number, shown: string }[]
  workshopScreen: {
    labLevels: Record<string, number>
    labValues: Record<string, number>
    activeCards: { slug: string, name: string, level: number }[]
    cardValues: Record<string, number>
    composed: { stat: string, level: number, shown: string, formula: string }[]
    unconfirmed: { stat: string, level: number, shown: string, fits: string }[]
  }
  modules: { type: string, rarity: string, level: number, effects: { effectId: number }[] }[]
  relics: { unlockedIndices: number[], totals: Record<string, string> }
  dissonance: { tier: number, boostWaves: Record<'attack' | 'defense', number[]> }
}

const facts = JSON.parse(
  readFileSync(new URL('../../facts/v29.2.2/live-ui-check.json', import.meta.url), 'utf8'),
) as Facts
const screen = facts.workshopScreen

/** The last number in an on-screen string, and how many decimals the screen gave it. */
const shownNumber = (shown: string): { value: number, decimals: number } => {
  const all = shown.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/g)!
  const last = all[all.length - 1]
  return { value: Number(last), decimals: last.split('.')[1]?.length ?? 0 }
}

/** Compact numbers (189.91K) are written by `formatGameNumber`; the rest round to the shown decimals. */
const asShown = (value: number, shown: string): string | number =>
  /\d[KMBT]$/.test(shown) ? formatGameNumber(value) : Number(value.toFixed(shownNumber(shown).decimals))

const { tier, boostWaves } = facts.dissonance
const account: Omit<WorkshopScreenInput, 'stat' | 'level'> = {
  labLevels: screen.labLevels,
  // The row shows 69.50 m with the Range lab at 28, which is the slider at 0; Shockwave Size includes its lab.
  selectedLabLevels: { range: 0, shockwave_size: screen.labLevels.shockwave_size },
  relicBenefitByStat: totalRelicBenefitByStat(facts.relics.unlockedIndices),
  cards: screen.activeCards.map(card => ({ slug: card.slug, level: card.level, active: true })),
  modules: facts.modules.map((module): WorkshopScreenModule => ({
    category: module.type,
    rarityLabel: module.rarity,
    level: module.level,
    substatEffectIds: module.effects.map(effect => effect.effectId),
  })),
  dissonantBoost: {
    attack: dissonantBoostOfType('attack', boostWaves.attack[tier], boostWaves.attack, 0),
    defense: dissonantBoostOfType('defense', boostWaves.defense[tier], boostWaves.defense, 0),
  },
}

const table = (stat: string, level: number): number =>
  (WORKSHOP_DATA as unknown as Record<string, Record<string, { value: number }>>)[stat][String(level)].value

describe('the inputs, as the facts record them', () => {
  it.each(Object.entries(screen.labLevels))('lab %s at level %i gives the recorded value', (slug, level) => {
    expect(computeLabValueAtLevel(findToolLabBySlug(slug)!, level)).toBeCloseTo(screen.labValues[slug], 9)
  })

  it.each(Object.entries(screen.cardValues))('card %s gives %d at its level', (slug, value) => {
    const level = screen.activeCards.find(card => card.slug === slug)!.level
    expect(CARD_TEMPLATES.find(template => template.id === slug)!.levelValues[level - 1]).toBe(value)
  })

  it('totals the relics the way the Relics screen does', () => {
    const totals = account.relicBenefitByStat!
    for (const [stat, shown] of Object.entries(facts.relics.totals)) {
      expect((totals[stat] ?? 0) * 100).toBeCloseTo(shownNumber(shown).value, 9)
    }
    // A relic listed twice is still one relic.
    expect(totalRelicBenefitByStat([...facts.relics.unlockedIndices, facts.relics.unlockedIndices[0]])).toEqual(totals)
  })
})

describe('the Workshop screen on 2026-11-24', () => {
  it.each(screen.composed)('$stat level $level shows $shown', ({ stat, level, shown }) => {
    const result = computeWorkshopScreenValue({ ...account, stat, level })!
    expect(result).not.toBeNull()
    expect(result.basis).toBe('composed')
    expect(result.unread).toEqual([])
    expect(asShown(result.value, shown)).toBe(/\d[KMBT]$/.test(shown) ? shown : shownNumber(shown).value)
  })

  it.each(facts.workshopValues)('$stat level $level shows the table value $shown', ({ stat, level, shown }) => {
    const result = computeWorkshopScreenValue({ ...account, stat, level })!
    expect(result.value).toBeCloseTo(table(stat, level), 9)
    expect(result.unread).toEqual([])
    expect(result.value).toBeCloseTo(shownNumber(shown).value, 2)
  })

  it('has a formula for all 48 upgrades, the seven it did not settle included', () => {
    const settled = new Set([...screen.composed, ...facts.workshopValues].map(row => row.stat))
    expect(Object.keys(WORKSHOP_SCREEN_FORMULA_BY_STAT).sort()).toEqual(Object.keys(WORKSHOP_DATA).sort())
    expect(Object.keys(WORKSHOP_SCREEN_FORMULA_BY_STAT).filter(stat => !settled.has(stat)).sort()).toEqual([
      'Defense Absolute', 'Health Regen', 'Knockback Force', 'Rend Armor Chance', 'Rend Armor Mult', 'Wall Health', 'Wall Rebuild',
    ])
  })
})

describe('Knockback Force, which the screen could not settle', () => {
  it('is the table times its relic, with no dissonant boost', () => {
    // The facts record that this reading fit only with the attack boost on a defense stat: the table
    // then said 6.08 at level 40. Game data v30.0.2 gives 6.1312 and no boost: 6.1312 x 1.02 is 6.25.
    const [reading] = screen.unconfirmed
    expect(reading.stat).toBe('Knockback Force')
    const result = computeWorkshopScreenValue({ ...account, stat: reading.stat, level: reading.level })!
    expect(result.value.toFixed(2)).toBe(reading.shown)
    expect(result.formula).not.toMatch(/dissonant/)
  })
})

describe('inputs left out', () => {
  it('are neutral, so a bare level gives the table value through its formula', () => {
    expect(computeWorkshopScreenValue({ stat: 'Damage', level: 805 })!.value).toBe(table('Damage', 805))
    expect(computeWorkshopScreenValue({ stat: 'Range', level: 79 })!.value).toBeCloseTo(table('Range', 79) * 10, 9)
    expect(computeWorkshopScreenValue({ stat: 'Defense Percent', level: 99 })!.value).toBe(table('Defense Percent', 99))
  })

  it('include an inactive card', () => {
    const cards = account.cards!.map(card => ({ ...card, active: card.slug !== 'hp' }))
    const withCard = computeWorkshopScreenValue({ ...account, stat: 'Health', level: 1142 })!.value
    expect(computeWorkshopScreenValue({ ...account, cards, stat: 'Health', level: 1142 })!.value).toBeCloseTo(withCard / 4, 3)
  })

  it('return null for an upgrade the workshop does not have or a level the table does not have', () => {
    expect(computeWorkshopScreenValue({ stat: 'Damage', level: 1e6 })).toBeNull()
    expect(computeWorkshopScreenValue({ stat: 'toString', level: 0 })).toBeNull()
  })
})

describe('module categories', () => {
  // computeModuleStat silently gives x1.000 for `Cannon`; the save reader returns `Cannon`.
  it('read the same in either case', () => {
    const lower = account.modules!.map(module => ({ ...module, category: module.category.toLowerCase() }))
    const damage = computeWorkshopScreenValue({ ...account, stat: 'Damage', level: 805 })!.value
    expect(computeWorkshopScreenValue({ ...account, modules: lower, stat: 'Damage', level: 805 })!.value).toBe(damage)
    expect(damage / computeWorkshopScreenValue({ ...account, modules: [], stat: 'Damage', level: 805 })!.value).toBeCloseTo(1.7, 9)
  })
})

describe('sources the recorded account did not have', () => {
  const cannon = account.modules!.find(module => module.category === 'Cannon')!
  const value = (stat: string, level: number, change: Partial<typeof account> = {}) =>
    computeWorkshopScreenValue({ ...account, ...change, stat, level })!.value

  it('are read, module effects, relics and the Damage card alike', () => {
    // Effect 32 is an Epic +5% Multishot Chance; 9 an Epic +4% Critical Chance.
    const modules = account.modules!.map(module => module === cannon
      ? { ...module, substatEffectIds: [...module.substatEffectIds, 32, 9] }
      : module)
    expect(value('Multishot Chance', 99, { modules })).toBeCloseTo(table('Multishot Chance', 99) + 5, 9)
    expect(value('Critical Chance', 79, {
      modules, relicBenefitByStat: { ...account.relicBenefitByStat, CriticalChance: 0.02 },
    })).toBeCloseTo(91 + 4 + 2, 9)
    const cards = [...account.cards!, { slug: 'dmg', level: 7, active: true }]
    expect(value('Damage', 805, { cards }) / value('Damage', 805)).toBeCloseTo(4, 9)
  })

  it('take enhancements, the vault and masteries as a save names them', () => {
    expect(value('Damage', 805, { enhancementLevels: { WSP_DAMAGE: 50 } }) / value('Damage', 805)).toBeCloseTo(1.5, 9)
    expect(value('Damage', 805, { vaultLevels: { 'v29:power:Attack:Damage': 5 } }) / value('Damage', 805)).toBeCloseTo(1.25, 9)
    const mastered = (active: boolean) => [{ slug: 'dmg', level: 7, active, masteryLevel: 0 }]
    expect(value('Damage', 805, { cards: mastered(true) }) / value('Damage', 805)).toBeCloseTo(4 * 1.4, 9)
    // A mastery counts only while its card is equipped.
    expect(value('Damage', 805, { cards: mastered(false) })).toBe(value('Damage', 805))
  })

  it('name an assist module of a kind the formula reads, which is not added', () => {
    const damage = computeWorkshopScreenValue({
      ...account, modules: [...account.modules!, { ...cannon, role: 'assist' }], stat: 'Damage', level: 805,
    })!
    expect(damage.unread).toEqual(['assist Cannon module'])
    expect(damage.value).toBe(value('Damage', 805))
  })

  it('multiply by an assist module\'s own bonus, at its efficiency', () => {
    const assist = { ...cannon, substatEffectIds: [], role: 'assist', mainEfficiency: 0.3, substatEfficiency: 0.3 }
    const bonus = computeModuleStat({ type: 'cannon', rarityLabel: cannon.rarityLabel, level: cannon.level }) - 1
    const damage = computeWorkshopScreenValue({ ...account, modules: [...account.modules!, assist], stat: 'Damage', level: 805 })!
    expect(damage.unread).toEqual([])
    expect(damage.value / value('Damage', 805)).toBeCloseTo(1 + bonus * 0.3, 9)
  })

  it('add an assist module\'s substats at their efficiency, whole numbers rounded down', () => {
    /* The wiki's example for a quantity of 3: 33% gives nothing, 34% gives one. */
    const threeTargets = Array.from({ length: 600 }, (_, id) => id).find((id) => {
      const effect = findModuleEffect(id)
      return effect?.label === 'Bounce Shot Targets' && effect.benefitValue === 3
    })!
    const targets = (substatEfficiency: number) => value('Bounce Shot Targets', 3, {
      modules: [{ ...cannon, substatEffectIds: [threeTargets], role: 'assist', mainEfficiency: 0.01, substatEfficiency }],
    })
    const alone = value('Bounce Shot Targets', 3, { modules: [] })
    expect(targets(0.33)).toBe(alone)
    expect(targets(0.34)).toBe(alone + 1)
  })

  it('multiply the main module\'s bonus by its Primary Module Bonus lab', () => {
    const bonus = computeModuleStat({ type: 'cannon', rarityLabel: cannon.rarityLabel, level: cannon.level }) - 1
    const labs = { ...account.labLevels, primary_module_bonus_cannon: 10 }
    const plain = value('Damage', 805, { labLevels: { ...account.labLevels, primary_module_bonus_cannon: 0 } })
    expect(value('Damage', 805, { labLevels: labs }) / plain).toBeCloseTo((1 + bonus * 1.1) / (1 + bonus), 9)
  })

  it('name a lab slider that was not given, and take the researched level', () => {
    const range = computeWorkshopScreenValue({ ...account, selectedLabLevels: undefined, stat: 'Range', level: 79 })!
    // 108.42 m before the soft cap that starts at 80 m.
    expect(range.value).toBeCloseTo(108.42 * (1 - 0.16 * (10.842 - 8) / 14), 4)
    expect(range.unread).toEqual(['range lab slider: taken at the researched level 28'])
  })

  it('need the tower\'s range for Astral Deliverance', () => {
    const modules = [{ ...cannon, name: 'Astral Deliverance', substatEffectIds: [] }]
    const without = computeWorkshopScreenValue({ modules, stat: 'Bounce Shot Range', level: 52 })!
    expect(without.unread).toHaveLength(1)
    const given = computeWorkshopScreenValue({ modules, towerRangeMetres: 70, stat: 'Bounce Shot Range', level: 52 })!
    expect(given.unread).toEqual([])
    expect(given.value - without.value).toBeCloseTo(2.1, 9)
  })
})

/*
 * Wiki "Modules": levels belong to the slot, and the equipped module uses the slot's level up to the
 * maximum of its rarity ("Level Capped by Rarity"). The caps are that page's Max Level row.
 */
describe('a slot levelled past the cap of its module\'s rarity', () => {
  const caps = [['Rare', 30], ['Epic', 60], ['Legendary +', 120], ['Ancestral', 200], ['Ancestral 2', 240]] as const
  const health = (...modules: Partial<WorkshopScreenModule>[]) => computeWorkshopScreenValue({
    stat: 'Health', level: 3700, modules: modules.map(module => ({ category: 'Armor', role: 'primary', rarityLabel: 'Epic', level: 1, substatEffectIds: [], ...module })),
  })!.value

  it.each(caps)('gives a primary %s module no more than level %i does', (rarityLabel, cap) => {
    expect(health({ rarityLabel, level: cap })).toBeGreaterThan(health({ rarityLabel, level: cap - 1 }))
    expect(health({ rarityLabel, level: cap + 1 })).toBe(health({ rarityLabel, level: cap }))
    expect(health({ rarityLabel, level: 300 })).toBe(health({ rarityLabel, level: cap }))
  })

  it.each(caps)('gives an assist %s module no more than level %i does, whatever the primary', (rarityLabel, cap) => {
    const primary = { rarityLabel: 'Ancestral 5', level: 300 }
    const assisted = (level: number) => health(primary, { role: 'assist', rarityLabel, level, mainEfficiency: 0.5, substatEfficiency: 0.5 })
    expect(assisted(cap)).toBeGreaterThan(assisted(cap - 1))
    expect(assisted(cap + 1)).toBe(assisted(cap))
    expect(assisted(300)).toBe(assisted(cap))
  })

  it('keeps every level of an Ancestral 5 module', () => {
    expect(health({ rarityLabel: 'Ancestral 5', level: 300 })).toBeGreaterThan(health({ rarityLabel: 'Ancestral 5', level: 299 }))
  })
})
