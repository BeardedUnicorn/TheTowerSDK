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
import t7a from '../../fixtures/mechanics/enemy-counts-t7-2026-12-05T12-13-20.fixtures.json'
import t7b from '../../fixtures/mechanics/enemy-counts-t7-2026-12-05T23-51-07.fixtures.json'
import t7c from '../../fixtures/mechanics/enemy-counts-t7-2026-12-06T03-43-18.fixtures.json'
import { enemyBalanceSpawnMultiplier } from '../../src/mechanics/cards/effect-lookup'
import { killsPerWaveFromSpawnContext } from '../../src/mechanics/waves/spawn-yield'
import { expectedEnemiesPerWaveFromAccount } from '../../src/mechanics/waves/resolve-wave-spawn-yield'
import {
  expectedOrdinaryEnemiesPerWave,
  ORDINARY_ENEMIES_PER_SPAWN_RATE,
  TOURNAMENT_ORDINARY_ENEMIES_PER_SPAWN_RATE,
} from '../../src/mechanics/waves/ordinary-enemies-per-wave'

/**
 * Ordinary enemies a played wave brought, from the STATS tab at every wave's end, against the SDK's
 * expected ordinary enemies per wave for the same tier and wave.
 *
 * Every battle here but Tier 10 and Tier 7 was played without Enemy Balance, and none with Wave
 * Accelerator mastery, at build 1301. Each band of 250 waves with 20 played waves or more must hold the SDK's mean for the
 * same waves inside the 95% interval of the measured mean. The counts are enemies destroyed; all
 * these battles were ended by the player or lost well after the tower stopped keeping up.
 */

const ORDINARY = ['Basic', 'Fast', 'Tank', 'Ranged', 'Protector'] as const
const BAND = 250

interface CountRow {
  wave: number
  wavesSkippedBefore: number
  spawnRate: number | null
  gain: { byType: Record<string, number> } | null
}

/** Each played wave (the one before it counted, nothing skipped between) and its ordinary gain. */
function playedWaves(fixture: { waves: unknown }): { wave: number, ordinary: number }[] {
  return (fixture.waves as CountRow[])
    .filter(row => row.gain && row.wavesSkippedBefore === 0 && row.spawnRate != null)
    .map(row => ({ wave: row.wave, ordinary: ORDINARY.reduce((sum, type) => sum + row.gain!.byType[type]!, 0) }))
}

function interval(values: readonly number[]): { mean: number, low: number, high: number } {
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1))
  const half = 1.96 * sd / Math.sqrt(values.length)
  return { mean, low: mean - half, high: mean + half }
}

function bands(rows: readonly { wave: number, ordinary: number }[]) {
  const out = new Map<number, { wave: number, ordinary: number }[]>()
  for (const row of rows) {
    const band = Math.floor(row.wave / BAND) * BAND
    out.set(band, [...out.get(band) ?? [], row])
  }
  return [...out].filter(([, list]) => list.length >= 20)
}

const CAMPAIGN = [
  { name: 'Tier 5', fixture: t5, tier: 5, bands: 10 },
  { name: 'Tier 13', fixture: t13, tier: 13, bands: 1 },
  { name: 'Tier 14 (07:46)', fixture: t14, tier: 14, bands: 1 },
  { name: 'Tier 14 (06:40)', fixture: t14a, tier: 14, bands: 1 },
  { name: 'Tier 14 (08:11)', fixture: t14b, tier: 14, bands: 1 },
] as const

describe('expected ordinary enemies per wave, against the STATS tab', () => {
  it('is the panel\'s spawn rate times the fitted yield', () => {
    expect(ORDINARY_ENEMIES_PER_SPAWN_RATE).toBe(2.65)
    expect(TOURNAMENT_ORDINARY_ENEMIES_PER_SPAWN_RATE).toBe(2.37)
    // Tier 5 wave 1 shows spawn rate 10, wave 1000 shows 37; a Gold tournament shows 45 from 690.
    expect(expectedOrdinaryEnemiesPerWave({ tier: 5, wave: 1 })).toBeCloseTo(26.5, 10)
    expect(expectedOrdinaryEnemiesPerWave({ tier: 5, wave: 1000 })).toBeCloseTo(98.05, 10)
    expect(expectedOrdinaryEnemiesPerWave({ tier: 5, wave: 700, tournament: true, league: 'Gold' })).toBeCloseTo(106.65, 10)
    expect(expectedOrdinaryEnemiesPerWave({ tier: 5, wave: 1000, enemyBalanceMult: enemyBalanceSpawnMultiplier(7) })).toBeCloseTo(98.05 * 1.612, 10)
  })

  it('is what the account resolver and the coin simulation use by default', () => {
    for (const wave of [1, 48, 250, 1000, 2230]) {
      const expected = expectedOrdinaryEnemiesPerWave({ tier: 7, wave })
      expect(expectedEnemiesPerWaveFromAccount({ tier: 7, wave }), `wave ${wave}`).toBe(expected)
      expect(killsPerWaveFromSpawnContext({ tier: 7, wave, enemyBalanceMult: 1, waveAcceleratorMastery: null }), `wave ${wave}`).toBe(expected)
    }
    // The per-tick model is still there for a caller that asks for it.
    expect(expectedEnemiesPerWaveFromAccount({ tier: 7, wave: 1000, randomBasicCallSites: 3 })).toBe(37 * 3)
    expect(killsPerWaveFromSpawnContext({ wave: 1000, enemyBalanceMult: 1, waveAcceleratorMastery: null })).toBe(37 * 3.25)
  })

  for (const { name, fixture, tier, bands: count } of CAMPAIGN) {
    it(`${name}: every band's measured mean holds the SDK's`, () => {
      const measured = bands(playedWaves(fixture))
      expect(measured.length).toBe(count)
      for (const [band, rows] of measured) {
        const range = interval(rows.map(row => row.ordinary))
        const sdk = rows.reduce((sum, row) => sum + expectedEnemiesPerWaveFromAccount({ tier, wave: row.wave }), 0) / rows.length
        expect(sdk, `W${band}+: measured ${range.mean.toFixed(1)} (${range.low.toFixed(1)}-${range.high.toFixed(1)})`).toBeGreaterThanOrEqual(range.low)
        expect(sdk, `W${band}+: measured ${range.mean.toFixed(1)} (${range.low.toFixed(1)}-${range.high.toFixed(1)})`).toBeLessThanOrEqual(range.high)
      }
    })
  }

  it('Gold tournaments past the Intro Sprint: the measured mean holds the SDK\'s', () => {
    const rows = [gold, goldA, goldB].flatMap(playedWaves)
    expect(rows.length).toBeGreaterThanOrEqual(30)
    const range = interval(rows.map(row => row.ordinary))
    const sdk = rows.reduce((sum, row) => sum + expectedEnemiesPerWaveFromAccount({ tier: 5, wave: row.wave, tournament: true, league: 'Gold' }), 0) / rows.length
    expect(sdk).toBeGreaterThanOrEqual(range.low)
    expect(sdk).toBeLessThanOrEqual(range.high)
  })

  it('Tier 10 with Enemy Balance at level 7, waves below 1000: the measured mean holds the SDK\'s', () => {
    // The battle had Enemy Balance at level 7 and Wave Accelerator at level 2, no mastery. Past wave
    // 1000 the tower fell behind: the STATS tab counts enemies destroyed, which then trail those spawned.
    const rows = playedWaves(t10).filter(row => row.wave < 1000)
    expect(rows.length).toBeGreaterThan(600)
    const range = interval(rows.map(row => row.ordinary))
    const sdk = rows.reduce((sum, row) => sum + expectedEnemiesPerWaveFromAccount({ tier: 10, wave: row.wave, enemyBalanceMult: enemyBalanceSpawnMultiplier(7) }), 0) / rows.length
    expect(sdk, `measured ${range.mean.toFixed(1)} (${range.low.toFixed(1)}-${range.high.toFixed(1)})`).toBeGreaterThanOrEqual(range.low)
    expect(sdk, `measured ${range.mean.toFixed(1)} (${range.low.toFixed(1)}-${range.high.toFixed(1)})`).toBeLessThanOrEqual(range.high)
  })

  it('Tier 7 with Enemy Balance at level 7, three battles below wave 2000: the measured mean holds the SDK\'s', () => {
    // Three battles of 2026-12-05 and -06 (Enemy Balance 7, Wave Accelerator 2, no mastery), pooled.
    // Each brought 1.59 to 1.61 times the SDK's no-card figure, a spread wider than each battle's own
    // interval, so the pooled mean is what a single multiplier can be held to. Past wave 2000 the
    // tower falls behind.
    const rows = [t7a, t7b, t7c].flatMap(fixture => playedWaves(fixture).filter(row => row.wave < 2000))
    expect(rows.length).toBeGreaterThan(3000)
    const range = interval(rows.map(row => row.ordinary))
    const sdk = rows.reduce((sum, row) => sum + expectedEnemiesPerWaveFromAccount({ tier: 7, wave: row.wave, enemyBalanceMult: enemyBalanceSpawnMultiplier(7) }), 0) / rows.length
    expect(sdk, `measured ${range.mean.toFixed(1)} (${range.low.toFixed(1)}-${range.high.toFixed(1)})`).toBeGreaterThanOrEqual(range.low)
    expect(sdk, `measured ${range.mean.toFixed(1)} (${range.low.toFixed(1)}-${range.high.toFixed(1)})`).toBeLessThanOrEqual(range.high)
  })
})
