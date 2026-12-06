import { describe, expect, it } from 'vitest'
import t10 from '../../fixtures/mechanics/enemy-counts-t10.fixtures.json'
import t13 from '../../fixtures/mechanics/enemy-counts-t13.fixtures.json'
import t14 from '../../fixtures/mechanics/enemy-counts-t14.fixtures.json'
import t14a from '../../fixtures/mechanics/enemy-counts-t14-2026-12-04T06-40-41.fixtures.json'
import t14b from '../../fixtures/mechanics/enemy-counts-t14-2026-12-04T08-11-27.fixtures.json'
import t5 from '../../fixtures/mechanics/enemy-counts-t5.fixtures.json'
import gold from '../../fixtures/mechanics/enemy-counts-t5-tournament.fixtures.json'
import goldA from '../../fixtures/mechanics/enemy-counts-t5-tournament-2026-12-05T02-07-35.fixtures.json'
import goldB from '../../fixtures/mechanics/enemy-counts-t5-tournament-2026-12-05T02-39-55.fixtures.json'
import goldC from '../../fixtures/mechanics/enemy-counts-t5-tournament-2026-12-05T03-57-11.fixtures.json'
import t7a from '../../fixtures/mechanics/enemy-counts-t7-2026-12-05T12-13-20.fixtures.json'
import t7b from '../../fixtures/mechanics/enemy-counts-t7-2026-12-05T23-51-07.fixtures.json'
import t7c from '../../fixtures/mechanics/enemy-counts-t7-2026-12-06T03-43-18.fixtures.json'

/**
 * The STATS tab's running count of each enemy type as each wave ended, read by TowerCollect over
 * whole battles. Tests elsewhere measure the SDK's enemies-per-wave models against these; this file
 * only holds each fixture to what a running count must be, so a fixture damaged in a regeneration
 * cannot pass for evidence.
 *
 * The type rows carry the game's own names (`Vampires`, `Rays`, `Scatters`), not the SDK's.
 */

interface CountRow {
  wave: number
  wavesSkippedBefore: number
  wavesUnseenBefore: number
  total: number
  byType: Record<string, number>
  gain: { total: number, byType: Record<string, number> } | null
}

const TYPES = ['Basic', 'Fast', 'Tank', 'Ranged', 'Boss', 'Protector', 'Vampires', 'Rays', 'Scatters', 'Saboteur', 'Commander', 'Overcharge']

const FIXTURES = [
  { name: 't5', fixture: t5, tier: 5, tournament: false, rows: 1859 },
  { name: 't7 12-13', fixture: t7a, tier: 7, tournament: false, rows: 2192 },
  { name: 't7 23-51', fixture: t7b, tier: 7, tournament: false, rows: 1570 },
  { name: 't7 03-43', fixture: t7c, tier: 7, tournament: false, rows: 2251 },
  { name: 't10', fixture: t10, tier: 10, tournament: false, rows: 1310 },
  { name: 't13', fixture: t13, tier: 13, tournament: false, rows: 117 },
  { name: 't14', fixture: t14, tier: 14, tournament: false, rows: 35 },
  { name: 't14 06-40', fixture: t14a, tier: 14, tournament: false, rows: 26 },
  { name: 't14 08-11', fixture: t14b, tier: 14, tournament: false, rows: 35 },
  { name: 'gold', fixture: gold, tier: 5, tournament: true, rows: 86 },
  { name: 'gold 02-07', fixture: goldA, tier: 5, tournament: true, rows: 16 },
  { name: 'gold 02-39', fixture: goldB, tier: 5, tournament: true, rows: 64 },
  { name: 'gold 03-57', fixture: goldC, tier: 5, tournament: true, rows: 42 },
] as const

describe('enemy-counts fixtures (STATS tab, read by TowerCollect)', () => {
  for (const { name, fixture, tier, tournament, rows } of FIXTURES) {
    const waves = fixture.waves as unknown as CountRow[]

    it(`${name}: is the battle its provenance names, with every row it was written with`, () => {
      expect(fixture.provenance.tier).toBe(tier)
      expect(fixture.provenance.tournament).toBe(tournament)
      expect(fixture.provenance.source).toMatch(/STATS tab/)
      expect(waves).toHaveLength(rows)
    })

    it(`${name}: waves rise, and no count falls within the battle`, () => {
      for (let i = 1; i < waves.length; i += 1) {
        const before = waves[i - 1]!
        const row = waves[i]!
        expect(row.wave, `wave after ${before.wave}`).toBeGreaterThan(before.wave)
        expect(row.total, `Total Enemies at wave ${row.wave}`).toBeGreaterThanOrEqual(before.total)
        for (const type of TYPES) expect(row.byType[type]!, `${type} at wave ${row.wave}`).toBeGreaterThanOrEqual(before.byType[type]!)
      }
    })

    it(`${name}: the twelve type rows never come to more than Total Enemies`, () => {
      for (const row of waves) {
        expect(Object.keys(row.byType).sort()).toEqual([...TYPES].sort())
        const typed = TYPES.reduce((sum, type) => sum + row.byType[type]!, 0)
        expect(typed, `wave ${row.wave}`).toBeLessThanOrEqual(row.total)
      }
    })

    it(`${name}: a gain is the change from the row before, and is given only when that row is the wave before`, () => {
      let gains = 0
      for (let i = 0; i < waves.length; i += 1) {
        const row = waves[i]!
        if (!row.gain) continue
        gains += 1
        const before = waves[i - 1]!
        expect(row.wave - before.wave - 1, `wave ${row.wave}`).toBe(row.wavesSkippedBefore)
        expect(row.wavesUnseenBefore, `wave ${row.wave}`).toBe(0)
        expect(row.gain.total).toBe(row.total - before.total)
        for (const type of TYPES) expect(row.gain.byType[type], `${type} at wave ${row.wave}`).toBe(row.byType[type]! - before.byType[type]!)
      }
      expect(gains).toBeGreaterThan(0)
    })
  }
})
