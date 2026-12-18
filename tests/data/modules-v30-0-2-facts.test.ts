import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { MODULE_SUBSTATS_CLUSTER } from '../../src/data/modules/enums.data'
import { MODULE_INFO_CATALOG } from '../../src/data/modules/info.data'
import { findModuleSubstatDefinition } from '../../src/data/modules/substats'
import { MODULE_TEMPLATES } from '../../src/data/modules/templates'
import type { ModuleSubstatCanonicalCategory } from '../../src/data/modules/types'

/*
 * Modules against game data v30.0.2 (facts/v30.0.2/modules.json): every module's id, name, type and drop
 * rarity, every unique effect's values, and every substat value by rarity. The facts keep the game's stored
 * numbers and say how each benefit type displays; DISPLAY below applies that.
 */
type Rarity = 'Common' | 'Rare' | 'Epic' | 'Legendary' | 'Mythic' | 'Ancestral'
interface FactModule {
  id: number
  name: string
  type: string
  rarity: string
  unique: { benefitType: string, values: Record<string, number> } | null
}
interface FactSubstat {
  cluster: string
  clusterId: number
  type: string
  benefitType: string
  values: Partial<Record<Rarity, number>>
}
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/modules.json', import.meta.url), 'utf8')) as
  { gameVersion: string, modules: FactModule[], substats: FactSubstat[] }

const RARITIES: Rarity[] = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Ancestral']
/** Stored value x this = the number the game shows. */
const DISPLAY: Record<string, number> = { Percentage: 100, Meters: 10, Add10: 10 }
const shown = (value: number, benefitType: string) => value * (DISPLAY[benefitType] ?? 1)
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b))

/** Game modules the SDK does not list: Acceleration Augment is defined in game data but not in any SDK catalog. */
const NOT_IN_SDK = ['Acceleration Augment']
/** Unique templates that keep the stored fraction rather than the shown percent. */
const STORED_FRACTION = new Set(['Gilded Sniper'])
/** Clusters with no catalog row: None holds one stray Core value; Spotlight_Quantity has no values. */
const NO_ROW = new Set(['None', 'Spotlight_Quantity'])

const CATEGORY: Record<string, ModuleSubstatCanonicalCategory> = {
  Cannon: 'Cannon', Armor: 'Defense', Generator: 'Generator', Core: 'Core',
}

/** A catalog string's number, in the game's display unit for this benefit type. */
function catalogNumber(text: string, benefitType: string): number {
  const match = /([\d.]+)\s*(%|x|m|s|°)?/.exec(text)
  if (!match) return Number.NaN
  const n = Number(match[1])
  // Two rows print the same quantity in the other unit: Rend Armor Multi as a percent of an AddMult
  // fraction, Land Mine Damage and Wall Health as a multiple of a Percentage100 percent.
  if (match[2] === '%' && benefitType === 'AddMult') return n / 100
  if (match[2] === 'x' && benefitType === 'Percentage100') return n * 100
  return n
}

describe('modules, as game data v30.0.2 has them', () => {
  it('reads facts for the right build', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(facts.modules).toHaveLength(53)
  })

  it('lists every SDK module under the game id, name and type', () => {
    const byId = new Map(facts.modules.map(m => [m.id, m]))
    for (const row of MODULE_INFO_CATALOG) {
      if (row.infoIndex === 0) continue
      expect(byId.get(row.infoIndex), row.name ?? '').toMatchObject({ name: row.name, type: row.category })
    }
    const listed = new Set(MODULE_INFO_CATALOG.map(row => row.infoIndex))
    expect(facts.modules.filter(m => !listed.has(m.id)).map(m => m.name)).toEqual(NOT_IN_SDK)
  })

  it('gives every template the game type, drop rarity and unique values', () => {
    const byName = new Map(facts.modules.map(m => [m.name, m]))
    expect(MODULE_TEMPLATES.length).toBe(facts.modules.length - NOT_IN_SDK.length)
    for (const template of MODULE_TEMPLATES) {
      const game = byName.get(template.name)
      expect(game, template.name).toBeDefined()
      expect(template.type, template.name).toBe(game!.type)
      expect(template.minRarity, template.name).toBe(game!.rarity)
      expect(Boolean(template.unique), template.name).toBe(game!.unique !== null)
      if (!game!.unique) continue
      const { benefitType, values } = game!.unique
      const want = Object.entries(values).map(([rarity, value]) => ({
        rarity,
        value: STORED_FRACTION.has(template.name) ? value : shown(value, benefitType),
      }))
      expect(template.rarityBonuses?.length, template.name).toBe(want.length)
      template.rarityBonuses!.forEach((bonus, i) => {
        expect(bonus.rarity, template.name).toBe(want[i]!.rarity)
        expect(close(bonus.value, want[i]!.value), `${template.name} ${bonus.rarity}: ${bonus.value} vs ${want[i]!.value}`).toBe(true)
      })
    }
  })

  it('gives every substat the game values at the rarities it rolls, and none at the others', () => {
    const labels = new Map<number, { label: string, category: string }>(
      MODULE_SUBSTATS_CLUSTER.map(row => [row.clusterValue, { label: row.label, category: row.category }]),
    )
    const problems: string[] = []
    for (const substat of facts.substats) {
      if (NO_ROW.has(substat.cluster)) continue
      const cluster = labels.get(substat.clusterId)
      expect(cluster, substat.cluster).toBeDefined()
      expect(cluster!.category, substat.cluster).toBe(substat.type)
      const definition = findModuleSubstatDefinition(CATEGORY[substat.type]!, cluster!.label)
      if (!definition) {
        problems.push(`${substat.cluster}: no catalog row "${cluster!.label}"`)
        continue
      }
      for (const rarity of RARITIES) {
        const text = definition.valuesByRarity[rarity] ?? ''
        const value = substat.values[rarity]
        if (value === undefined) {
          if (text) problems.push(`${cluster!.label} ${rarity}: catalog "${text}", game none`)
          continue
        }
        const want = shown(value, substat.benefitType)
        const got = catalogNumber(text, substat.benefitType)
        if (!close(got, want)) problems.push(`${cluster!.label} ${rarity}: catalog "${text}", game ${want}`)
        if (substat.benefitType === 'SubtractTime' && !text.startsWith('-')) problems.push(`${cluster!.label} ${rarity}: "${text}" is not a reduction`)
      }
    }
    expect(problems).toEqual([])
  })
})
