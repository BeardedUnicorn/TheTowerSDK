import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { findLabResearchByIndex } from '../../src/data/labs/research'
import { findLabUnlock, isLabUnlockedAt, isLabUnlockedByTierPersonalBests, LAB_UNLOCKS } from '../../src/data/labs/unlocks'

/*
 * LAB_UNLOCKS against game data v30.0.2 (facts/v30.0.2/milestones.json `labGates`).
 *
 * Every lab the game gates on a milestone carries exactly that gate, under the game's name. The other
 * entries are labs with no milestone gate of their own, listed at the milestone of what makes them
 * appear; each is named below with the reason. Nothing else is in the table.
 */
interface FactGate { lab: number, tier: number, wave: number, finished: boolean }
interface FactReward { wave: number, type: string, value: number }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/milestones.json', import.meta.url), 'utf8')) as {
  gameVersion: string
  systems: Record<string, string>
  tiers: { tier: number, standard: FactReward[] }[]
  labGates: FactGate[]
}

/** Labs that appear once the parent lab reaches level 1. The game gives them no milestone of their own. */
const AFTER_PARENT: Record<number, number> = {
  52: 51, // Missiles Radius after Missiles Explosion
  55: 54, // Chrono Field Reduction % after Chrono Field Damage Reduction
  58: 57, // Swamp Stun Chance after Swamp Stun
  59: 57, // Swamp Stun Time after Swamp Stun
  63: 62, // Shock Chance after Chain Lightning Shock
  64: 62, // Shock Multiplier after Chain Lightning Shock
  81: 80, // Waves Required after Unlock Perks
  83: 80, // Standard Perks Bonus after Unlock Perks
  92: 91, // Missile Barrage Quantity after Missile Barrage
}
/** Card mastery labs appear once that card's mastery is bought; the Card Mastery system opens at its milestone. */
const CARD_MASTERY_LABS = [...Array.from({ length: 30 }, (_, i) => 160 + i), 200, 251]
/** In the catalog with a gate, but an empty slot in the game (Black Hole ignore Protector). */
const WITHDRAWN = 99

const name = (index: number) => findLabResearchByIndex(index)?.displayName ?? `lab ${index}`
const gates = new Map(facts.labGates.map(gate => [gate.lab, { tier: gate.tier, wave: gate.wave }]))

function cardMasteryMilestone(): { tier: number, wave: number } | undefined {
  const system = Object.entries(facts.systems).find(([, label]) => label === 'Card Mastery')?.[0]
  for (const tier of facts.tiers) {
    const reward = tier.standard.find(r => r.type === 'System' && String(r.value) === system)
    if (reward) return { tier: tier.tier, wave: reward.wave }
  }
  return undefined
}

describe('lab unlocks, as game data v30.0.2 has them', () => {
  it('reads facts for the right build', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
  })

  it('gives every gated lab the game\'s tier and wave, under the game\'s name', () => {
    const problems: string[] = []
    for (const gate of facts.labGates) {
      const lab = findLabResearchByIndex(gate.lab)?.displayName
      if (!lab) continue // a slot the catalog does not name yet (250)
      const ours = LAB_UNLOCKS[lab]
      if (JSON.stringify(ours) !== JSON.stringify({ tier: gate.tier, wave: gate.wave })) {
        problems.push(`${gate.lab} ${lab}: game T${gate.tier} W${gate.wave}, ours ${JSON.stringify(ours)}`)
      }
    }
    expect(problems).toEqual([])
  })

  it('lists a lab the game does not gate only at the milestone of what makes it appear', () => {
    const mastery = cardMasteryMilestone()
    expect(mastery).toEqual({ tier: 16, wave: 100 })
    const byName = new Map(Array.from({ length: 300 }, (_, i) => [findLabResearchByIndex(i)?.displayName, i] as const))
    const problems: string[] = []
    for (const [lab, ours] of Object.entries(LAB_UNLOCKS)) {
      const index = byName.get(lab)
      if (index == null) {
        problems.push(`${lab}: not a catalog lab name`)
        continue
      }
      if (gates.has(index)) continue // held by the test above
      const parent = AFTER_PARENT[index]
      const want = parent != null ? gates.get(parent) : CARD_MASTERY_LABS.includes(index) ? mastery : undefined
      if (!want || JSON.stringify(ours) !== JSON.stringify(want)) {
        problems.push(`${index} ${lab}: ours ${JSON.stringify(ours)}, no game gate${want ? `, expected ${JSON.stringify(want)}` : ''}`)
      }
    }
    expect(problems).toEqual([])
    // Each pinned lab really has no gate of its own, and is listed.
    for (const index of [...Object.keys(AFTER_PARENT).map(Number), ...CARD_MASTERY_LABS]) {
      expect(gates.has(index), name(index)).toBe(false)
      expect(LAB_UNLOCKS[name(index)], name(index)).toBeDefined()
    }
  })

  it('leaves out the withdrawn lab 99', () => {
    expect(gates.has(WITHDRAWN)).toBe(false)
    expect(LAB_UNLOCKS[name(WITHDRAWN)]).toBeUndefined()
    expect(isLabUnlockedAt(name(WITHDRAWN), 1, 0)).toBe(true)
  })

  it('gates Inner Land Mine - Chrono Jump on its milestone like the other ultimate weapon labs', () => {
    expect(LAB_UNLOCKS['Inner Land Mine - Chrono Jump']).toEqual({ tier: 7, wave: 40 })
    expect(isLabUnlockedAt('Inner Land Mine - Chrono Jump', 7, 39)).toBe(false)
    expect(isLabUnlockedAt('Inner Land Mine - Chrono Jump', 7, 40)).toBe(true)
  })

  it('accepts the Effective Paths sheet\'s spellings', () => {
    const sheet: [string, string][] = [
      ['Presets', 'Card Presets'],
      ['Super Crit Multi', 'Super Crit Mult'],
      ['Orb Boss Hit', 'Orbs Boss Hit'],
      ['Missile Despawn Time', 'Missiles Despawn Time'],
      ['Missile Radius', 'Missiles Radius'],
      ['Black Hole Disable Ranged Enemies', 'Black Hole disable Ranged Enemies'],
      ['Swamp Rend', 'Swamp Rend - Basic Enemies'],
      ['Gold Bot - Cooldown', 'Golden Bot - Cooldown'],
      ['Amp Bot - Cooldown', 'Amplify Bot - Cooldown'],
      ['Gold Bot - Duration', 'Golden Bot - Duration'],
      ['Amp Bot - Duration', 'Amplify Bot - Duration'],
      ['Module Shards Cost', 'Module Shard Cost'],
      ['Recovery Package Chance Mastery', 'Recovery Package Mastery'],
    ]
    for (const [spelling, lab] of sheet) {
      expect(LAB_UNLOCKS[lab], lab).toBeDefined()
      expect(findLabUnlock(spelling), spelling).toBe(LAB_UNLOCKS[lab])
    }
    expect(isLabUnlockedByTierPersonalBests('Super Crit Multi', { 5: 199 })).toBe(false)
    expect(isLabUnlockedByTierPersonalBests('Super Crit Multi', { 5: 200 })).toBe(true)
  })
})
