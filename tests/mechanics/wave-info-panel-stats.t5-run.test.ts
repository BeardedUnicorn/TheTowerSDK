import { describe, expect, it } from 'vitest'
import fixture from '../../fixtures/mechanics/wave-info-panel-t5-readings.fixtures.json'
import { bossWaveIntervalForTier } from '../../src/data/enemies/data'
import { eliteSpawnChanceAtWave, isBossSpawnWave } from '../../src/mechanics/enemies/elite-spawn-chance'
import type { EnemyWaveEnemyType } from '../../src/mechanics/enemies/types'
import {
  enemySpawnRateCap,
  waveInfoEnemyMass,
  waveInfoEnemySpeed,
  waveInfoSpawnChances,
} from '../../src/mechanics/waves/info-panel-stats'
import { newWaveProtectorChanceV29 } from '../../src/mechanics/waves/new-wave-spawn-type-chances'
import { computeWaveBaseDamage, computeWaveBaseHealthRaw } from '../../src/mechanics/waves/reference/base-scaling-legacy'

/**
 * The game's own Wave Info panel, read at every wave the game showed of one Tier 5 battle from
 * wave 1 to 2361 (two capture runs), against what the SDK returns for the same tier and wave.
 * The companion of the Tier 8 run file, at a tier the measured panel tables cover and that had
 * no long run.
 *
 * Every test pins something that holds at every reading; a failure is a regression. Do not make
 * one pass by loosening it — the fixture is the game's output. The waves the SDK does not
 * reproduce are listed by name, so a change to the model that moves them shows.
 */

const TIER = fixture.provenance.tier
const READINGS = fixture.readings
const MASTERY = fixture.account.waveAcceleratorMastery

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

describe('Wave Info panel, Tier 5 run — the fixture itself', () => {
  it('holds one reading per wave read, in order, with ordinary chances that sum to 100', () => {
    expect(TIER).toBe(5)
    expect(READINGS.length).toBe(1862)
    expect(READINGS[0]!.wave).toBe(1)
    expect(READINGS.at(-1)!.wave).toBe(2361)
    for (let i = 0; i < READINGS.length; i += 1) {
      const r = READINGS[i]!
      if (i > 0) expect(r.wave, `reading ${i}`).toBeGreaterThan(READINGS[i - 1]!.wave)
      const c = r.chance
      expect(c.Basic + c.Fast + c.Tank + c.Ranged + c.Protector, `wave ${r.wave}`).toBe(100)
    }
  })

  it('lists as missing only waves with no reading, in order and inside the battle', () => {
    // Waves the game skipped (its Wave Skip card) are neither read nor missing.
    const read = new Set(READINGS.map(r => r.wave))
    const missing = fixture.missingWaves
    expect(missing.length).toBe(66)
    expect([...missing].sort((a, b) => a - b)).toEqual(missing)
    for (const wave of missing) {
      expect(read.has(wave), `wave ${wave}`).toBe(false)
      expect(wave).toBeGreaterThan(1)
      expect(wave).toBeLessThan(2361)
    }
  })

  it('shows no trade-off perk: Boss health is 20 times Basic and Boss speed is the Protector\'s', () => {
    for (const r of READINGS) {
      const basic = parsePanelNumber(r.basicHealth)
      const boss = parsePanelNumber(r.bossHealth)
      const ratio = (boss.hundredths * boss.unit) / (basic.hundredths * basic.unit)
      expect(Math.abs(ratio / 20 - 1), `wave ${r.wave}`).toBeLessThan(0.01)
      expect(r.bossSpeed, `wave ${r.wave}`).toBe(r.protectorSpeed)
    }
  })
})

describe('Wave Info panel, Tier 5 run — what the SDK reproduces', () => {
  it('ordinary spawn chances and the Protector chance match the panel at every reading', () => {
    for (const r of READINGS) {
      const sdk = waveInfoSpawnChances(TIER, r.wave)
      expect({ Basic: sdk.Basic, Fast: sdk.Fast, Tank: sdk.Tank, Ranged: sdk.Ranged }, `wave ${r.wave}`).toEqual({
        Basic: r.chance.Basic,
        Fast: r.chance.Fast,
        Tank: r.chance.Tank,
        Ranged: r.chance.Ranged,
      })
      expect(newWaveProtectorChanceV29(TIER, r.wave), `wave ${r.wave}`).toBe(r.chance.Protector)
    }
  })

  it('spawn rate matches the panel at every reading, across its states', () => {
    for (const r of READINGS) {
      expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
    }
    expect(new Set(READINGS.map(r => r.spawnRate)).size).toBeGreaterThan(15)
  })

  it('Basic health is the base at the wave less the health skips', () => {
    // Five readings sit one hundredth off the SDK where its value lands on a boundary: two above
    // (53.05M shown as 53.04M), three below (294.17B shown as 294.18B).
    const oneAbove: number[] = []
    const oneBelow: number[] = []
    for (const r of READINGS) {
      const panel = parsePanelNumber(r.basicHealth)
      const sdk = computeWaveBaseHealthRaw({ tier: TIER, wave: r.wave - r.healthSkips })
      const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
      if (difference === 1) oneAbove.push(r.wave)
      else if (difference === -1) oneBelow.push(r.wave)
      else expect(difference, `wave ${r.wave}`).toBe(0)
    }
    expect(oneAbove).toEqual([281, 490])
    expect(oneBelow).toEqual([1070, 2014, 2082])
  })

  it('Basic attack is the base at the wave less the attack skips, from a thousand up', () => {
    // Below 1,000 the panel writes the attack to the hundredth ("270.21") and the SDK's base is a
    // whole number (270): the hundredths are missing, nothing more.
    // From there a few readings sit one hundredth off the SDK, where its value lands on a boundary.
    const wholeOnly: number[] = []
    const oneAbove: number[] = []
    const oneBelow: number[] = []
    for (const r of READINGS) {
      const panel = parsePanelNumber(r.basicAttack)
      const sdk = computeWaveBaseDamage({ tier: TIER, wave: r.wave - r.attackSkips })
      const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
      if (panel.unit === 1 && Math.floor(panel.hundredths / 100) === sdk && difference < 0) wholeOnly.push(r.wave)
      else if (difference === 1) oneAbove.push(r.wave)
      else if (difference === -1) oneBelow.push(r.wave)
      else expect(difference, `wave ${r.wave}`).toBe(0)
    }
    expect(wholeOnly).toEqual([1, 2, 3, 4, 5, 6, 7, 9])
    expect({ oneAbove, oneBelow }).toEqual({ oneAbove: [970, 1305], oneBelow: [166, 1524] })
  })

  it('elite chance per row is a third of the chart value', () => {
    const totals = new Set<number>()
    for (const r of READINGS) {
      const total = eliteSpawnChanceAtWave(TIER, r.wave).singleSpawnPct
      totals.add(total)
      expect(Math.floor(total / 3), `wave ${r.wave}`).toBe(Math.floor(r.eliteEach))
    }
    expect(totals.size).toBeGreaterThan(2)
  })

  it('Boss chance is 100 on a boss wave and 0 otherwise', () => {
    const interval = bossWaveIntervalForTier(TIER)
    expect(READINGS.filter(r => r.boss === 100).length).toBeGreaterThan(150)
    for (const r of READINGS) {
      expect(isBossSpawnWave(r.wave, interval) ? 100 : 0, `wave ${r.wave}`).toBe(r.boss)
    }
  })

  it('speed of Basic, Fast, Tank, Ranged, Protector and Boss matches the panel at every reading', () => {
    const columns = [
      ['Basic', 'basicSpeed'],
      ['Fast', 'fastSpeed'],
      ['Tank', 'tankSpeed'],
      ['Ranged', 'rangedSpeed'],
      ['Protector', 'protectorSpeed'],
      ['Boss', 'bossSpeed'],
    ] as const
    for (const [enemyType, column] of columns) {
      const differing: number[] = []
      for (const r of READINGS) {
        if (asPanelSpeed(waveInfoEnemySpeed({ tier: TIER, wave: r.wave, enemyType })) !== r[column]) differing.push(r.wave)
      }
      expect(differing, enemyType).toEqual([])
    }
  })

  it('mass matches the panel', () => {
    const wave = READINGS[0]!.wave
    let compared = 0
    for (const [enemyType, panel] of Object.entries(fixture.mass)) {
      if (typeof panel !== 'number') continue
      compared += 1
      const sdk = waveInfoEnemyMass({ tier: TIER, wave, enemyType: enemyType as EnemyWaveEnemyType })
      expect(Math.abs(sdk - panel), enemyType).toBeLessThan(0.01)
    }
    expect(compared).toBe(12)
  })
})
