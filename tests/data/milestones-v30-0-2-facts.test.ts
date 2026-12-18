import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { findLabResearchByIndex } from '../../src/data/labs'
import { MILESTONE_REWARD_ROWS, MILESTONE_WAVES } from '../../src/data/milestones/tracks'

/*
 * Milestones against game data v30.0.2 (facts/v30.0.2/milestones.json): the wave breakpoints, every tier's
 * standard and premium reward at every wave, and the lab gates behind the unlock rows.
 *
 * A milestone's research group is what the milestone shows; what opens a lab is the lab's own gate (labGates).
 * The two differ in four places, and MILESTONE_REWARD_ROWS follows the gates: group 27 leaves out Assist Module
 * Substats - Core (gated there anyway), group 28 lists Ranged Enemy Range again (gated at tier 13 wave 80),
 * Inner Land Mine - Chrono Jump is in no group (gated at tier 7 wave 40), and lab 250 is not offered yet.
 */
interface FactReward { wave: number, type: string, value: number }
interface FactTier { tier: number, standard: FactReward[], premium: FactReward[] }
interface FactGate { lab: number, tier: number, wave: number, finished: boolean }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/milestones.json', import.meta.url), 'utf8')) as
  { gameVersion: string, waves: number[], tiers: FactTier[], labGates: FactGate[] }
const relics = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/relics.json', import.meta.url), 'utf8')) as
  { relics: { index: number, benefit: number }[] }

/** The track's name for a lab where it differs from the lab catalog's. */
const TRACK_LAB_NAME: Record<string, string> = { 'Card Presets': 'Presets' }
/** Labs the catalog gates where game data v30.0.2 has an empty slot. */
const CATALOG_GATE_ONLY = new Set([99])
const SUFFIX: Record<string, number> = { '': 1, k: 1e3, m: 1e6, b: 1e9, t: 1e12 }

function amount(text: string): { value: number, unit: string } | null {
  const match = /^([\d.,]+)\s*([kmbt]?)\s+(Coins|Gems|Stones)$/i.exec(text)
  if (!match) return null
  return { value: Number(match[1]!.replace(/,/g, '')) * SUFFIX[match[2]!.toLowerCase()]!, unit: match[3]! }
}

const labName = (index: number) => {
  const name = (findLabResearchByIndex(index) as { displayName?: string } | undefined)?.displayName ?? `lab ${index}`
  return TRACK_LAB_NAME[name] ?? name
}

const rowsAt = (tier: number, track: string, wave: number) =>
  MILESTONE_REWARD_ROWS.filter(row => row.tier === tier && row.track === track && row.wave === wave)

describe('milestones, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, with the same 23 waves and 24 tiers', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect([...MILESTONE_WAVES]).toEqual(facts.waves)
    expect(facts.tiers.map(t => t.tier)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1))
  })

  it('gives every tier the game\'s reward at every wave, on both tracks', () => {
    const gated = new Map<string, string[]>()
    for (const gate of facts.labGates.filter(g => g.finished)) {
      const key = `${gate.tier}/${gate.wave}`
      gated.set(key, [...(gated.get(key) ?? []), labName(gate.lab)])
    }
    const relicBenefit = new Map(relics.relics.map(r => [r.index, r.benefit]))
    const problems: string[] = []
    for (const tier of facts.tiers) {
      for (const track of ['standard', 'premium'] as const) {
        for (const reward of tier[track]) {
          const rows = rowsAt(tier.tier, track, reward.wave)
          const texts = rows.map(row => row.reward)
          const where = `tier ${tier.tier} ${track} wave ${reward.wave}: game ${reward.type} ${reward.value}, track ${JSON.stringify(texts)}`
          const one = rows.length === 1 ? rows[0]! : null
          switch (reward.type) {
            case 'Coins': case 'Gems': case 'Stones': {
              const got = one ? amount(one.reward) : null
              if (!got || got.unit !== reward.type || got.value !== reward.value) problems.push(where)
              break
            }
            case 'Tier':
              if (one?.reward !== `Tier ${reward.value}`) problems.push(where)
              break
            case 'Relic': {
              const percent = /\+([\d.]+)%$/.exec(one?.reward ?? '')
              if (one?.kind !== 'relic' || !percent || Math.abs(Number(percent[1]) - relicBenefit.get(reward.value)! * 100) > 1e-9) problems.push(where)
              break
            }
            case 'TowerSkin':
              if (one?.kind !== 'skin') problems.push(where)
              break
            case 'System': case 'CardUnlock':
              if (one?.kind !== 'unlock') problems.push(where)
              break
            case 'Research': case 'ResearchGroup': {
              const want = [...(gated.get(`${tier.tier}/${reward.wave}`) ?? [])].sort()
              if (rows.some(row => row.kind !== 'unlock') || JSON.stringify([...texts].sort()) !== JSON.stringify(want)) problems.push(`${where}, gated ${JSON.stringify(want)}`)
              break
            }
            default:
              problems.push(where)
          }
        }
      }
    }
    expect(problems).toEqual([])
    // Every track row is accounted for: one per reward, one per gated lab.
    const expected = facts.tiers.reduce((total, tier) => total + ['standard', 'premium'].reduce((sum, track) =>
      sum + tier[track as 'standard'].reduce((n, r) => n + (r.type === 'Research' || r.type === 'ResearchGroup'
        ? (gated.get(`${tier.tier}/${r.wave}`) ?? []).length : 1), 0), 0), 0)
    expect(MILESTONE_REWARD_ROWS).toHaveLength(expected)
  })

  it('gates every lab in the catalog where the game does', () => {
    const gates = new Map(facts.labGates.map(g => [g.lab, g]))
    const problems: string[] = []
    for (let index = 0; index < 300; index += 1) {
      const lab = findLabResearchByIndex(index) as { displayName?: string, tierUnlock?: number, milestoneUnlock?: number } | undefined
      if (!lab?.displayName || CATALOG_GATE_ONLY.has(index)) continue
      const gate = gates.get(index)
      const want = gate ? [gate.tier, facts.waves.indexOf(gate.wave)] : [0, 0]
      if (lab.tierUnlock !== want[0] || lab.milestoneUnlock !== want[1]) {
        problems.push(`${index} ${lab.displayName}: catalog ${lab.tierUnlock}/${lab.milestoneUnlock}, game ${want}`)
      }
    }
    expect(problems).toEqual([])
    expect(gates.has(99)).toBe(false)
  })
})
