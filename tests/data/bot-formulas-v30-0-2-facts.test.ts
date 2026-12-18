import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  BOT_BENEFIT_COOLDOWN_LAB_INDICES,
  BOT_BENEFIT_DURATION_LAB_INDICES,
  BOT_BENEFIT_RELIC_RANGE_STAT,
  computeBotGetBenefit,
} from '../../src/mechanics/bots/get-benefit'

/*
 * Bot stat terms against game data v30.0.2 (facts/v30.0.2/bot-formulas.json): which lab, module, vault upgrade
 * and relic field reaches which stat slot, and how it combines.
 */
interface LabEntry { slot: number, from: number, to: number }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/bot-formulas.json', import.meta.url), 'utf8')) as {
  gameVersion: string
  labs: { cooldown: { operation: string, entries: Record<string, LabEntry> }, duration: { operation: string, entries: Record<string, LabEntry> } }
  externalTerms: {
    module: { ids: number[], appliesTo: number[] }
    vaultBotRange: { appliesTo: number[] }
    relicBotRange: { appliesTo: number[] }
    vaultBotCooldownSliders: { labsReadAtSelectedLevel: number[] }
  }
}
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b)

describe('bot stat terms, as game data v30.0.2 has them', () => {
  it('reads facts for the right build', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
  })

  it('reaches the cooldown and duration slots the game does', () => {
    expect(sorted(Object.values(BOT_BENEFIT_COOLDOWN_LAB_INDICES))).toEqual(sorted(Object.values(facts.labs.cooldown.entries).map(e => e.slot)))
    expect(sorted(Object.values(BOT_BENEFIT_DURATION_LAB_INDICES))).toEqual(sorted(Object.values(facts.labs.duration.entries).map(e => e.slot)))
    // With Bot Cooldown Sliders, every cooldown lab is read at the selected level.
    expect(sorted(facts.externalTerms.vaultBotCooldownSliders.labsReadAtSelectedLevel)).toEqual(
      sorted(Object.keys(facts.labs.cooldown.entries).map(Number)))
  })

  it('gives each lab at level 1 the value the game does', () => {
    for (const entry of Object.values(facts.labs.cooldown.entries)) {
      const value = computeBotGetBenefit({
        baseBenefit: entry.from, benefitPerLevel: 0, level: 0, statIndex: entry.slot,
        cooldownLab: { researchBase: 0, researchPerLevel: entry.from - entry.to, selectedLevel: 1 },
      })
      expect(value, `slot ${entry.slot}`).toBeCloseTo(entry.to, 6)
    }
    for (const entry of Object.values(facts.labs.duration.entries)) {
      const value = computeBotGetBenefit({
        baseBenefit: entry.from, benefitPerLevel: 0, level: 0, statIndex: entry.slot, durationLabFlatBonus: entry.to - entry.from,
      })
      expect(value, `slot ${entry.slot}`).toBeCloseTo(entry.to, 6)
    }
  })

  it('adds the module x10, the vault and the relic range to every bot\'s Range, the Bot Bot\'s included', () => {
    expect(facts.externalTerms.module.ids).toEqual([BOT_BENEFIT_RELIC_RANGE_STAT])
    const terms = [
      ['relicRangeBonus', facts.externalTerms.module.appliesTo, 10],
      ['techTreeRangeBonus', facts.externalTerms.vaultBotRange.appliesTo, 1],
      ['relicBotRange', facts.externalTerms.relicBotRange.appliesTo, 1],
    ] as const
    for (const [field, slots, factor] of terms) {
      for (let slot = 0; slot < 20; slot++) {
        const value = computeBotGetBenefit({ baseBenefit: 0, benefitPerLevel: 0, level: 0, statIndex: slot, [field]: 2 })
        expect(value, `${field} slot ${slot}`).toBeCloseTo(slots.includes(slot) ? 2 * factor : 0, 6)
      }
    }
  })
})
