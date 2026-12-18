import { describe, expect, it } from 'vitest'
import tier13 from '../../fixtures/mechanics/wave-info-panel-t13-readings.fixtures.json'
import tier14a from '../../fixtures/mechanics/wave-info-panel-t14-readings-2026-12-04T06-40-41.fixtures.json'
import tier14b from '../../fixtures/mechanics/wave-info-panel-t14-readings-2026-12-04T08-11-27.fixtures.json'
import tier14 from '../../fixtures/mechanics/wave-info-panel-t14-readings.fixtures.json'
import tier1 from '../../fixtures/mechanics/wave-info-panel-t1-readings.fixtures.json'
import { bossWaveIntervalForTier } from '../../src/data/enemies/data'
import { eliteSpawnChanceAtWave, isBossSpawnWave } from '../../src/mechanics/enemies/elite-spawn-chance'
import type { EnemyWaveEnemyType } from '../../src/mechanics/enemies/types'
import {
  enemySpawnRateCap,
  waveInfoEnemyMass,
  waveInfoEnemySpeed,
  waveInfoSpawnChances,
} from '../../src/mechanics/waves/info-panel-stats'
import { isWaveInfoMeasuredTier, WAVE_INFO_MEASURED_MAX_TIER } from '../../src/mechanics/waves/info-panel-measured'
import { newWaveProtectorChanceV29 } from '../../src/mechanics/waves/new-wave-spawn-type-chances'
import { computeWaveBaseDamage, computeWaveBaseHealthRaw } from '../../src/mechanics/waves/reference/base-scaling-legacy'

/**
 * The game's own Wave Info panel, read at every wave of one Tier 13 battle (waves 1 to 121) and
 * three Tier 14 battles (waves 1 to 27 and 1 to 36, twice), against what the SDK returns for the
 * same tier and wave. Build 1301, no enemy labs, no Wave Accelerator mastery.
 *
 * Tier 14 is the first tier with battle conditions: More Bosses level 1 brings a boss every 9 waves
 * (wiki "Tiers", Tier Battle Conditions). None of its conditions acts on the panel's speed, mass,
 * chances or spawn rate.
 *
 * Every test pins what held at every reading. Do not make one pass by loosening it: the fixture is
 * the game's output.
 */

const SUFFIX: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12, q: 1e15 }

/** "21.35B" → the mantissa in hundredths (2135) and the unit (1e9). */
function parsePanelNumber(text: string): { hundredths: number, unit: number } {
  const match = /^(\d+)\.(\d{2})([KMBTq]?)$/.exec(text)
  if (!match) throw new Error(`unreadable panel number: ${text}`)
  const unit = match[3] ? SUFFIX[match[3]] : 1
  if (!unit) throw new Error(`unknown suffix in: ${text}`)
  return { hundredths: Number(match[1]) * 100 + Number(match[2]), unit }
}

/** The panel cuts to two decimals; it does not round. */
function asPanelHundredths(value: number, unit: number): number {
  return Math.floor(value / (unit / 100))
}

/** A speed as the panel writes it: single precision shown to seven digits, rounded to two decimals. */
function asPanelSpeed(value: number): number {
  return Math.round(Number((Number(value.toPrecision(7)) * 100).toPrecision(9))) / 100
}

const SPEED_COLUMNS = [
  ['Basic', 'basicSpeed'],
  ['Fast', 'fastSpeed'],
  ['Tank', 'tankSpeed'],
  ['Ranged', 'rangedSpeed'],
  ['Protector', 'protectorSpeed'],
  ['Boss', 'bossSpeed'],
  ['Vampire', 'vampireSpeed'],
  ['Scatter', 'scatterSpeed'],
  ['Ray', 'raySpeed'],
  ['Saboteur', 'saboteurSpeed'],
  ['Commander', 'commanderSpeed'],
  ['Overcharge', 'overchargeSpeed'],
] as const

const BATTLES = [
  { name: 'Tier 13', fixture: tier13, readings: 118, missing: [87, 88, 89] },
  { name: 'Tier 14 (06:40)', fixture: tier14a, readings: 27, missing: [] },
  { name: 'Tier 14 (07:46)', fixture: tier14, readings: 36, missing: [] },
  { name: 'Tier 14 (08:11)', fixture: tier14b, readings: 36, missing: [] },
] as const

type Reading = (typeof tier13.readings)[number]

it('Tiers 13 and 14 are measured tiers, and game data v30.0.2 carries the tables to Tier 24', () => {
  expect(WAVE_INFO_MEASURED_MAX_TIER).toBe(24)
  expect(isWaveInfoMeasuredTier(13)).toBe(true)
  expect(isWaveInfoMeasuredTier(14)).toBe(true)
  expect(isWaveInfoMeasuredTier(15)).toBe(true)
})

for (const { name, fixture, readings, missing } of BATTLES) {
  const TIER = fixture.provenance.tier
  const READINGS = fixture.readings as readonly Reading[]
  const MASTERY = fixture.account.waveAcceleratorMastery

  describe(`Wave Info panel, ${name} run — the fixture itself`, () => {
    it('holds the readings it was written with, and ordinary chances that sum to 100', () => {
      expect(READINGS.length).toBe(readings)
      expect(fixture.missingWaves).toEqual(missing)
      for (const r of READINGS) {
        const c = r.chance
        expect(c.Basic + c.Fast + c.Tank + c.Ranged + c.Protector, `wave ${r.wave}`).toBe(100)
      }
    })

    it('has the same mass in every row as Tier 1', () => {
      expect({ ...fixture.mass, note: '' }).toEqual({ ...tier1.mass, note: '' })
    })
  })

  describe(`Wave Info panel, ${name} run — what the SDK reproduces`, () => {
    it('ordinary spawn chances match the panel', () => {
      for (const r of READINGS) {
        const sdk = waveInfoSpawnChances(TIER, r.wave)
        expect({ Basic: sdk.Basic, Fast: sdk.Fast, Tank: sdk.Tank, Ranged: sdk.Ranged }, `wave ${r.wave}`).toEqual({
          Basic: r.chance.Basic,
          Fast: r.chance.Fast,
          Tank: r.chance.Tank,
          Ranged: r.chance.Ranged,
        })
      }
    })

    it('Protector chance follows the wave-initialization formula', () => {
      for (const r of READINGS) {
        expect(newWaveProtectorChanceV29(TIER, r.wave), `wave ${r.wave}`).toBe(r.chance.Protector)
      }
    })

    it('spawn rate matches the panel', () => {
      for (const r of READINGS) {
        expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
      }
    })

    it('the speed of all twelve rows matches the panel', () => {
      for (const [enemyType, column] of SPEED_COLUMNS) {
        const differing: string[] = []
        for (const r of READINGS) {
          const sdk = asPanelSpeed(waveInfoEnemySpeed({ tier: TIER, wave: r.wave, enemyType }))
          if (sdk !== r[column]) differing.push(`${r.wave}: ${sdk} for ${r[column]}`)
        }
        expect(differing, enemyType).toEqual([])
      }
    })

    it('mass matches the panel', () => {
      const wave = READINGS[0]!.wave
      for (const [enemyType, panel] of Object.entries(fixture.mass)) {
        if (typeof panel !== 'number') continue
        const sdk = waveInfoEnemyMass({ tier: TIER, wave, enemyType: enemyType as EnemyWaveEnemyType })
        expect(Math.abs(sdk - panel), enemyType).toBeLessThan(0.01)
      }
    })

    it('Basic health is the base at the wave less the health skips', () => {
      for (const r of READINGS) {
        const panel = parsePanelNumber(r.basicHealth)
        const sdk = computeWaveBaseHealthRaw({ tier: TIER, wave: r.wave - r.healthSkips })
        expect(asPanelHundredths(sdk, panel.unit), `wave ${r.wave}`).toBe(panel.hundredths)
      }
    })

    it('Basic attack is the base at the wave less the attack skips', () => {
      for (const r of READINGS) {
        const panel = parsePanelNumber(r.basicAttack)
        const sdk = computeWaveBaseDamage({ tier: TIER, wave: r.wave - r.attackSkips })
        expect(asPanelHundredths(sdk, panel.unit), `wave ${r.wave}`).toBe(panel.hundredths)
      }
    })

    it('elite chance per row is a third of the chart value', () => {
      for (const r of READINGS) {
        const total = eliteSpawnChanceAtWave(TIER, r.wave).singleSpawnPct
        expect(Math.floor(total / 3), `wave ${r.wave}`).toBe(Math.floor(r.eliteEach))
      }
    })

    it('Boss chance is 100 on a boss wave and 0 otherwise', () => {
      const interval = bossWaveIntervalForTier(TIER)
      expect(interval).toBe(TIER === 14 ? 9 : 10)
      expect(READINGS.some(r => r.boss === 100)).toBe(true)
      for (const r of READINGS) {
        expect(isBossSpawnWave(r.wave, interval) ? 100 : 0, `wave ${r.wave}`).toBe(r.boss)
      }
    })
  })
}
