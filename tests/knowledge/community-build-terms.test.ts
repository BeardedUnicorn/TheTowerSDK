import { describe, expect, it } from 'vitest'

import { knowledgeFor } from '../../src/knowledge'
import { ACRONYM_EXPANSIONS } from '../../src/knowledge/compartments/naming'
import { WORKSHOP_RANGE_MAX_METRES } from '../../src/knowledge/compartments/tower'
import { workshopStatValue } from '../../src/mechanics/effective-paths/workshop-values'

/**
 * The build names from the player guides, served from the closed set, and the three claims those
 * guides make about tower stats.
 */
describe('community build names expand from the closed set', () => {
  const meaning = (term: string): string[] => (ACRONYM_EXPANSIONS[term] ?? []).map(entry => entry.meaning)

  it('carries one reading for each, under its lowercase key', () => {
    expect(meaning('krash')).toEqual(['Kill Reduction and Sync Hoarding'])
    expect(meaning('sws')).toEqual(['Shockwave Size'])
    expect(meaning('jfms')).toEqual(['Max every stat'])
    expect(meaning('devo')[0]).toMatch(/Krash/)
    expect(meaning('goat')[0]).toMatch(/Orbital Augment/)
    expect(meaning('windmill')[0]).toMatch(/gOAt/)
  })

  it('leaves SLIME out: its expansion was never read', () => {
    expect(ACRONYM_EXPANSIONS.slime).toBeUndefined()
  })

  it('points every named entity at a node the graph has', () => {
    for (const term of ['sws', 'krash', 'devo', 'goat', 'windmill', 'jfms']) {
      for (const entry of ACRONYM_EXPANSIONS[term]) {
        if (entry.entityId) expect(knowledgeFor(entry.entityId), `${term} -> ${entry.entityId}`).not.toBeNull()
      }
    }
  })
})

describe('what the guides say about range, orbs and the wall', () => {
  it('puts workshop Range at 69.5 m, as the wiki says and the table holds', () => {
    expect(WORKSHOP_RANGE_MAX_METRES).toBe(69.5)
    expect(workshopStatValue('Range', 79)?.value).toBeCloseTo(69.5, 4)
    expect(workshopStatValue('Range', 80)).toBeNull()
  })

  it('records the 60 m workshop orb minimum, from the wiki and no further', () => {
    const claim = knowledgeFor('orb')?.assertions?.find(entry => entry.predicate === 'workshopOrbMinimumDistanceMetres')
    expect(claim?.value).toBe(60)
    expect(claim?.verification).toBe('unverified')
  })

  it('keeps the wall halving thorns as an unverified claim, not a rule', () => {
    const traps = knowledgeFor('wall')?.traps ?? []
    expect(traps.some(trap => trap.startsWith('UNVERIFIED') && /halves/i.test(trap))).toBe(true)
  })
})
