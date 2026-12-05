import { describe, expect, it } from 'vitest'
import fixture from '../../fixtures/mechanics/wave-info-panel-tournament-t5-readings.fixtures.json'
import campaign from '../../fixtures/mechanics/wave-info-panel-t5-readings.fixtures.json'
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
 * The game's own Wave Info panel in a Tier 5+ tournament (the Gold league), read at every tenth
 * wave from 90 to 650 (the title went ten waves at a time), against what the SDK returns.
 *
 * Health and attack follow the tournament scaling exactly. Speed, mass, the spawn rate and the
 * Protector chance do not: the panel functions take no tournament input and return the campaign
 * tier's. Those gaps are pinned as they are, so a change to the model that closes or moves one
 * shows here. Do not loosen a check to make it pass — the fixture is the game's output.
 */

const TIER = fixture.provenance.tier
const READINGS = fixture.readings
const CAMPAIGN = new Map(campaign.readings.map(r => [r.wave, r]))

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

/** The spawn rate the panel showed, by the first reading it showed it at. Each holds until the next. */
const SPAWN_RATES: ReadonlyArray<readonly [fromWave: number, spawnRate: number]> = [
  [90, 23], [100, 25], [150, 28], [200, 31], [240, 32], [250, 34], [290, 35], [300, 37], [350, 38], [400, 40], [420, 41], [510, 42], [600, 44],
]

function spawnRateAt(wave: number): number {
  let rate = SPAWN_RATES[0]![1]
  for (const [from, value] of SPAWN_RATES) if (from <= wave) rate = value
  return rate
}

describe('Wave Info panel, Tier 5+ tournament — the fixture itself', () => {
  it('holds a reading every ten waves or so, in order, with ordinary chances that sum to 100', () => {
    expect(TIER).toBe(5)
    expect(fixture.provenance.tournament).toBe(true)
    expect(READINGS.length).toBe(54)
    expect(READINGS[0]!.wave).toBe(90)
    expect(READINGS.at(-1)!.wave).toBe(650)
    for (let i = 0; i < READINGS.length; i += 1) {
      const r = READINGS[i]!
      if (i > 0) expect(r.wave, `reading ${i}`).toBeGreaterThan(READINGS[i - 1]!.wave)
      expect(r.wave % 10, `wave ${r.wave}`).toBe(0)
      const c = r.chance
      expect(c.Basic + c.Fast + c.Tank + c.Ranged + c.Protector, `wave ${r.wave}`).toBe(100)
    }
  })

  it('shows the spawn rates listed, each from the wave listed', () => {
    for (const r of READINGS) expect(r.spawnRate, `wave ${r.wave}`).toBe(spawnRateAt(r.wave))
  })

  it('carries the heat it was read with, and the More Bosses overheat', () => {
    expect(fixture.heat.length).toBeGreaterThan(0)
    expect(fixture.heat[0]!.conditions.map(c => c.name)).toEqual(['Knockback Resistance', "Tank's Ultimate"])
  })
})

describe('Wave Info panel, Tier 5+ tournament — what the SDK reproduces', () => {
  it('Basic health is the tournament base at the wave less the health skips, at every reading', () => {
    for (const r of READINGS) {
      const panel = parsePanelNumber(r.basicHealth)
      const sdk = computeWaveBaseHealthRaw({ tier: TIER, wave: r.wave - r.healthSkips, tournament: true })
      expect(asPanelHundredths(sdk, panel.unit) - panel.hundredths, `wave ${r.wave}`).toBe(0)
    }
  })

  it('Basic attack is the tournament base at the wave less the attack skips, at every reading', () => {
    for (const r of READINGS) {
      const panel = parsePanelNumber(r.basicAttack)
      const sdk = computeWaveBaseDamage({ tier: TIER, wave: r.wave - r.attackSkips, tournament: true })
      expect(asPanelHundredths(sdk, panel.unit) - panel.hundredths, `wave ${r.wave}`).toBe(0)
    }
  })

  it('is not the league-testing body: health and attack both differ from it', () => {
    const r = READINGS[0]!
    const health = computeWaveBaseHealthRaw({ tier: TIER, wave: r.wave - r.healthSkips, tournament: true, tournamentLeague: true })
    const attack = computeWaveBaseDamage({ tier: TIER, wave: r.wave - r.attackSkips, tournament: true, tournamentLeague: true })
    expect(asPanelHundredths(health, 1e6)).not.toBe(parsePanelNumber(r.basicHealth).hundredths)
    expect(asPanelHundredths(attack, 1e6)).not.toBe(parsePanelNumber(r.basicAttack).hundredths)
  })

  it('health and attack run above the campaign tier\'s at the same wave', () => {
    let compared = 0
    for (const r of READINGS) {
      const same = CAMPAIGN.get(r.wave)
      if (!same) continue
      compared += 1
      const value = (text: string) => { const p = parsePanelNumber(text); return p.hundredths * p.unit }
      expect(value(r.basicHealth), `wave ${r.wave}`).toBeGreaterThan(value(same.basicHealth))
      expect(value(r.basicAttack), `wave ${r.wave}`).toBeGreaterThan(value(same.basicAttack))
    }
    expect(compared).toBeGreaterThan(40)
  })

  it('Fast, Tank and Ranged chances are the campaign tier\'s', () => {
    for (const r of READINGS) {
      const sdk = waveInfoSpawnChances(TIER, r.wave)
      expect({ Fast: r.chance.Fast, Tank: r.chance.Tank, Ranged: r.chance.Ranged }, `wave ${r.wave}`).toEqual({ Fast: sdk.Fast, Tank: sdk.Tank, Ranged: sdk.Ranged })
    }
  })

  it('elite chance per row is a third of the chart value', () => {
    for (const r of READINGS) {
      expect(Math.floor(eliteSpawnChanceAtWave(TIER, r.wave).singleSpawnPct / 3), `wave ${r.wave}`).toBe(Math.floor(r.eliteEach))
    }
  })

  it('Boss is 100% at every reading, each a boss wave at the tier\'s interval', () => {
    const interval = bossWaveIntervalForTier(TIER)
    for (const r of READINGS) {
      expect(r.boss, `wave ${r.wave}`).toBe(100)
      expect(isBossSpawnWave(r.wave, interval), `wave ${r.wave}`).toBe(true)
    }
  })
})

describe('Wave Info panel, Tier 5+ tournament — where the SDK gives the campaign tier\'s', () => {
  it('Protector is one point above the campaign chance at every reading, and Basic one below', () => {
    for (const r of READINGS) {
      expect(r.chance.Protector - newWaveProtectorChanceV29(TIER, r.wave), `wave ${r.wave}`).toBe(1)
      expect(r.chance.Basic - waveInfoSpawnChances(TIER, r.wave).Basic, `wave ${r.wave}`).toBe(-1)
    }
  })

  it('the spawn rate runs ahead of enemySpawnRateCap: 3 at wave 90, one more at each listed wave, 10 from 510', () => {
    const steps: ReadonlyArray<readonly [fromWave: number, ahead: number]> = [[90, 3], [150, 4], [200, 5], [240, 6], [290, 7], [350, 8], [420, 9], [510, 10]]
    for (const r of READINGS) {
      let ahead = 0
      for (const [from, value] of steps) if (from <= r.wave) ahead = value
      expect(r.spawnRate - enemySpawnRateCap(r.wave, TIER, {}), `wave ${r.wave}`).toBe(ahead)
    }
  })

  it('speed runs above the campaign tier\'s at every reading, by 1.5 times at wave 90 to over 5 from wave 350', () => {
    const columns = [
      ['Basic', 'basicSpeed'],
      ['Fast', 'fastSpeed'],
      ['Tank', 'tankSpeed'],
      ['Ranged', 'rangedSpeed'],
      ['Protector', 'protectorSpeed'],
      ['Boss', 'bossSpeed'],
    ] as const
    for (const [enemyType, column] of columns) {
      for (const r of READINGS) {
        const sdk = asPanelSpeed(waveInfoEnemySpeed({ tier: TIER, wave: r.wave, enemyType }))
        expect(r[column], `${enemyType} at wave ${r.wave}`).toBeGreaterThan(sdk * 1.5)
      }
    }
    const basicRatio = (wave: number) => {
      const r = READINGS.find(x => x.wave === wave)!
      return r.basicSpeed / waveInfoEnemySpeed({ tier: TIER, wave, enemyType: 'Basic' })
    }
    expect(basicRatio(90)).toBeLessThan(1.6)
    expect(basicRatio(350)).toBeGreaterThan(5)
  })

  it('mass grows with the wave, where the campaign tier\'s holds still', () => {
    for (const r of READINGS) {
      for (const [enemyType, panel] of Object.entries(r.mass)) {
        const sdk = waveInfoEnemyMass({ tier: TIER, wave: r.wave, enemyType: enemyType as EnemyWaveEnemyType })
        expect(panel, `${enemyType} at wave ${r.wave}`).toBeGreaterThan(sdk)
      }
    }
    expect(READINGS[0]!.mass.Basic).toBe(1.15)
    expect(READINGS.at(-1)!.mass.Basic).toBe(1.8)
    expect(campaign.mass.Basic).toBe(1.05)
  })
})
