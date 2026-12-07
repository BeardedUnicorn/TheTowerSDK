import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Every fixture TowerCollect handed to `fixtures/mechanics` with its `sdk-handoff` command, as its
 * manifest (`towercollect-fixtures.manifest.json`) lists them. The tests that measure the SDK
 * against these files import them by name; this one holds every listed file to what a reading of
 * the game must be, so a battle handed off a second time, or a kind no model reads yet, cannot sit
 * here damaged. It reads the manifest, so a new handoff needs no change here.
 *
 * Each value in these files is the game's text as TowerCollect read it. Nothing here interprets
 * one: what a row means is for the test that models it.
 *
 * A handed-off file is trimmed (`trimmed`): it keeps of its rows only the fields the manifest's
 * `keep` names for its kind, and none where it names none. A test that needs a field of a kind
 * adds it to `keep`, and the next handoff (`pnpm sdk-handoff --apply --update` in TowerCollect)
 * writes it. Every check below holds a field only where the file has it.
 */

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/mechanics')
const MANIFEST = path.join(FIXTURES, 'towercollect-fixtures.manifest.json')

interface Battle {
  key: string
  tag: string | null
  tier: number
  tournament: boolean
  waves: [number, number]
  files: Record<string, string>
}

/** The array of rows each kind holds, and whether two rows may share a wave. */
const KINDS: Record<string, { rows: string, sameWave: boolean }> = {
  'wave-info-panel': { rows: 'readings', sameWave: false },
  'enemy-counts': { rows: 'waves', sameWave: false },
  'tower-stats': { rows: 'snapshots', sameWave: true },
  'coin-bonuses': { rows: 'reads', sameWave: true },
  'upgrade-info': { rows: 'reads', sameWave: true },
  'stats-sweeps': { rows: 'sweeps', sameWave: false },
  'survival-rows': { rows: 'waves', sameWave: false },
  'round-stats': { rows: 'reports', sameWave: true },
  'perk-reads': { rows: 'reads', sameWave: true },
  'game-clock': { rows: 'reads', sameWave: true },
}

/** The kinds only TowerCollect writes: a file of one of these must be in the manifest. */
const HANDOFF_ONLY = Object.keys(KINDS).filter(kind => kind !== 'wave-info-panel' && kind !== 'enemy-counts')

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a fixture is JSON of many shapes
type Json = Record<string, any>

const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) as { battles: Battle[] } : null
const read = (file: string) => JSON.parse(readFileSync(path.join(FIXTURES, file), 'utf8')) as Json

/** Every value of a section map is the game's text (true where the file kept none). */
function allText(sections: Json | undefined): boolean {
  if (sections == null) return true
  return Object.values(sections).every(value => typeof value === 'string' || (value && typeof value === 'object' && allText(value as Json)))
}

const CHECKS: Record<string, (fixture: Json) => void> = {
  'tower-stats': (fixture) => {
    for (const snapshot of (fixture.snapshots ?? []) as Json[]) {
      for (const stat of Object.values((snapshot.stats ?? {}) as Json)) {
        if ('value' in stat) expect(typeof stat.value).toBe('string')
        // null where TowerCollect could not tell the level.
        if ('level' in stat) expect(stat.level === null || Number.isInteger(stat.level)).toBe(true)
      }
    }
  },
  'coin-bonuses': (fixture) => {
    for (const read of (fixture.reads ?? []) as Json[]) {
      const shown = read.multiplier ?? read.total
      if (shown !== undefined) expect(shown).toMatch(/^x[\d.]+$/)
    }
  },
  'upgrade-info': (fixture) => {
    for (const read of (fixture.reads ?? []) as Json[]) {
      if ('stat' in read) expect(typeof read.stat).toBe('string')
      if (read.level != null && read.maxLevel != null) expect(read.level).toBeLessThanOrEqual(read.maxLevel)
    }
  },
  'stats-sweeps': (fixture) => {
    for (const sweep of (fixture.sweeps ?? []) as Json[]) expect(allText(sweep.sections)).toBe(true)
  },
  'survival-rows': (fixture) => {
    for (const wave of (fixture.waves ?? []) as Json[]) expect(allText(wave.rows)).toBe(true)
  },
  'round-stats': (fixture) => {
    for (const report of (fixture.reports ?? []) as Json[]) expect(allText(report.sections)).toBe(true)
  },
  'game-clock': (fixture) => {
    const reads = (fixture.reads ?? []) as Json[]
    // The battle's clocks only run forward.
    for (let i = 1; i < reads.length; i++) {
      if (reads[i]!.gameplayTime === undefined || reads[i]!.realTime === undefined) continue
      expect(reads[i]!.gameplayTime).toBeGreaterThanOrEqual(reads[i - 1]!.gameplayTime)
      expect(reads[i]!.realTime).toBeGreaterThanOrEqual(reads[i - 1]!.realTime)
    }
  },
}

describe.skipIf(!manifest)('towercollect fixtures (the handoff manifest)', () => {
  const battles = manifest?.battles ?? []

  it('names each battle once, and each file once', () => {
    expect(new Set(battles.map(b => b.key)).size).toBe(battles.length)
    const files = battles.flatMap(b => Object.values(b.files))
    expect(new Set(files).size).toBe(files.length)
  })

  it('lists every file of a kind only TowerCollect writes', () => {
    const listed = new Set(battles.flatMap(b => Object.values(b.files)))
    const unlisted = readdirSync(FIXTURES).filter(file => HANDOFF_ONLY.some(kind => file.startsWith(`${kind}-t`)) && !listed.has(file))
    expect(unlisted).toEqual([])
  })

  for (const battle of battles) {
    for (const [kind, file] of Object.entries(battle.files)) {
      it(`${battle.key}: ${file} is the battle the manifest names, in wave order`, () => {
        expect(KINDS[kind], `unknown kind ${kind}`).toBeDefined()
        expect(existsSync(path.join(FIXTURES, file))).toBe(true)
        const fixture = read(file)
        expect(fixture.provenance.tier).toBe(battle.tier)
        expect(fixture.provenance.tournament).toBe(battle.tournament)
        expect(fixture.provenance.source).toMatch(/TowerCollect/)

        const trimmed = fixture.trimmed as { rows: number, waves: [number, number] | null, kept: string[] } | undefined
        const rows = (fixture[KINDS[kind]!.rows] ?? []) as Json[]
        if (trimmed) {
          // A summary of a battle that had rows; the rows themselves only where keep names a field.
          expect(trimmed.rows).toBeGreaterThan(0)
          expect(rows).toHaveLength(trimmed.kept.length ? trimmed.rows : 0)
          if (trimmed.waves) expect(trimmed.waves[0]).toBeLessThanOrEqual(trimmed.waves[1])
        } else {
          expect(rows.length).toBeGreaterThan(0)
        }
        const waves = rows.map(row => row.wave).filter(wave => wave != null) as number[]
        for (const wave of waves) expect(Number.isInteger(wave) && wave >= 1).toBe(true)
        for (let i = 1; i < waves.length; i++) {
          if (KINDS[kind]!.sameWave) expect(waves[i]).toBeGreaterThanOrEqual(waves[i - 1]!)
          else expect(waves[i]).toBeGreaterThan(waves[i - 1]!)
        }
        CHECKS[kind]?.(fixture)
      })
    }
  }
})
