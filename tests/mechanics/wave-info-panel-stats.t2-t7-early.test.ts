import { describe, expect, it } from 'vitest'
import fixture from '../../fixtures/mechanics/wave-info-panel-t2-t7-early-readings.fixtures.json'
import tier1 from '../../fixtures/mechanics/wave-info-panel-t1-readings.fixtures.json'
import tier8 from '../../fixtures/mechanics/wave-info-panel-t8-readings.fixtures.json'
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
 * The game's own Wave Info panel over the first waves of a run on each of Tiers 2 to 7, against what
 * the SDK returns and against the Tier 1 and Tier 8 readings at the same wave. These short runs
 * settle two things the longer tier files left open: no tier below 9 carries a speed weight, and
 * every tier from 2 up shares one chance table (Tier 1 alone has Ranged arriving later).
 *
 * Every test pins something that holds at every reading; a failure is a regression. The SDK's speed,
 * mass, spawn chances and spawn rate were changed to follow these readings, so the checks that once
 * recorded a gap are ordinary tests now. Do not make one pass by loosening it — the fixture is the
 * game's output.
 */

const RUNS = fixture.runs
const MASTERY = fixture.account.waveAcceleratorMastery
const TIER_1 = new Map(tier1.readings.map(r => [r.wave, r]))
const TIER_8 = new Map(tier8.readings.map(r => [r.wave, r]))

const SUFFIX: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12, q: 1e15 }

/** "21.35B" → the mantissa in hundredths (2135) and the unit (1e9); "965.88" has unit 1. */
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

/**
 * A speed as the panel writes it. The game holds it in single precision and shows it to seven
 * significant digits before rounding to two decimals: 1.05499995 is written 1.06.
 */
function asPanelSpeed(value: number): number {
  return Math.round(Number((Number(value.toPrecision(7)) * 100).toPrecision(9))) / 100
}

describe('Wave Info panel, Tiers 2 to 7, first waves — the fixture itself', () => {
  it('holds one run per tier, each with every wave from 1 in order', () => {
    expect(RUNS.map(run => [run.tier, run.readings.length])).toEqual([[7, 50], [6, 273], [5, 55], [4, 50], [3, 50], [2, 51]])
    for (const run of RUNS) {
      for (let i = 0; i < run.readings.length; i += 1) {
        const r = run.readings[i]!
        expect(r.wave, `tier ${run.tier} reading ${i}`).toBe(i + 1)
        const c = r.chance
        expect(c.Basic + c.Fast + c.Tank + c.Ranged + c.Protector, `tier ${run.tier} wave ${r.wave}`).toBe(100)
      }
    }
  })

  it('shows no trade-off perk: Boss health is 20 times Basic and Boss speed is the Protector\'s', () => {
    for (const run of RUNS) {
      for (const r of run.readings) {
        const basic = parsePanelNumber(r.basicHealth)
        const boss = parsePanelNumber(r.bossHealth)
        const ratio = (boss.hundredths * boss.unit) / (basic.hundredths * basic.unit)
        expect(Math.abs(ratio / 20 - 1), `tier ${run.tier} wave ${r.wave}`).toBeLessThan(0.01)
        expect(r.bossSpeed, `tier ${run.tier} wave ${r.wave}`).toBe(r.protectorSpeed)
      }
    }
  })
})

describe('Wave Info panel, Tiers 2 to 7, first waves — against Tiers 1 and 8', () => {
  it('has Tier 8\'s chances and spawn rate at every wave', () => {
    for (const run of RUNS) {
      for (const r of run.readings) {
        const eight = TIER_8.get(r.wave)!
        expect({ ...r.chance, spawnRate: r.spawnRate }, `tier ${run.tier} wave ${r.wave}`).toEqual({
          ...eight.chance,
          spawnRate: eight.spawnRate,
        })
      }
    }
  })

  it('has Ranged from wave 6, where Tier 1 has none until wave 21', () => {
    for (const run of RUNS) {
      const ranged = (wave: number) => run.readings.find(r => r.wave === wave)!.chance.Ranged
      expect([ranged(5), ranged(6), ranged(20)], `tier ${run.tier}`).toEqual([0, 1, 2])
    }
    const one = (wave: number) => TIER_1.get(wave)!.chance.Ranged
    expect([one(6), one(20), one(21)]).toEqual([0, 0, 2])
  })

  it('has Tier 1\'s Basic speed at every wave: no tier below 9 carries a speed weight', () => {
    let compared = 0
    for (const run of RUNS) {
      for (const r of run.readings) {
        const one = TIER_1.get(r.wave)
        if (!one) continue
        compared += 1
        expect(r.basicSpeed, `tier ${run.tier} wave ${r.wave}`).toBe(one.basicSpeed)
      }
    }
    expect(compared).toBeGreaterThan(480)
  })

  it('has the same mass in every row', () => {
    expect({ ...fixture.mass, note: '' }).toEqual({ ...tier1.mass, note: '' })
  })
})

describe('Wave Info panel, Tiers 2 to 7, first waves — what the SDK reproduces', () => {
  it('Basic health is the base at the wave less the health skips', () => {
    for (const run of RUNS) {
      for (const r of run.readings) {
        const panel = parsePanelNumber(r.basicHealth)
        const sdk = computeWaveBaseHealthRaw({ tier: run.tier, wave: r.wave - r.healthSkips })
        expect(asPanelHundredths(sdk, panel.unit), `tier ${run.tier} wave ${r.wave}`).toBe(panel.hundredths)
      }
    }
  })

  it('Basic attack is the base at the wave less the attack skips', () => {
    // The SDK returns a whole number, so below 1,000 only the whole part can be compared. One
    // reading sits one hundredth above the SDK, where the SDK value lands just under the boundary
    // (649,819 shown as 649.82K).
    const oneAbove: Array<[tier: number, wave: number]> = []
    for (const run of RUNS) {
      for (const r of run.readings) {
        const panel = parsePanelNumber(r.basicAttack)
        const sdk = computeWaveBaseDamage({ tier: run.tier, wave: r.wave - r.attackSkips })
        if (panel.unit === 1) {
          expect(sdk, `tier ${run.tier} wave ${r.wave}`).toBe(Math.floor(panel.hundredths / 100))
          continue
        }
        const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
        if (difference === -1) oneAbove.push([run.tier, r.wave])
        else expect(difference, `tier ${run.tier} wave ${r.wave}`).toBe(0)
      }
    }
    expect(oneAbove).toEqual([[6, 168]])
  })

  it('shows no elites, as the chart gives none this early on these tiers', () => {
    for (const run of RUNS) {
      for (const r of run.readings) {
        expect(r.eliteEach, `tier ${run.tier} wave ${r.wave}`).toBe(0)
        expect(eliteSpawnChanceAtWave(run.tier, r.wave).singleSpawnPct, `tier ${run.tier} wave ${r.wave}`).toBe(0)
      }
    }
  })

  it('Boss chance is 100 on a boss wave and 0 otherwise', () => {
    for (const run of RUNS) {
      const interval = bossWaveIntervalForTier(run.tier)
      expect(run.readings.some(r => r.boss === 100), `tier ${run.tier}`).toBe(true)
      for (const r of run.readings) {
        expect(isBossSpawnWave(r.wave, interval) ? 100 : 0, `tier ${run.tier} wave ${r.wave}`).toBe(r.boss)
      }
    }
  })

  it('Protector chance follows the wave-initialization formula', () => {
    for (const run of RUNS) {
      for (const r of run.readings) {
        expect(newWaveProtectorChanceV29(run.tier, r.wave), `tier ${run.tier} wave ${r.wave}`).toBe(r.chance.Protector)
      }
    }
  })
})

describe('Wave Info panel, Tiers 2 to 7, first waves — what the SDK reproduces since it follows the panel', () => {
  it('Basic speed matches the panel at every wave on every one of these tiers', () => {
    for (const run of RUNS) {
      for (const r of run.readings) {
        const sdk = waveInfoEnemySpeed({ tier: run.tier, wave: r.wave, enemyType: 'Basic' })
        expect(asPanelSpeed(sdk), `tier ${run.tier} wave ${r.wave}`).toBe(r.basicSpeed)
      }
    }
  })

  it('ordinary spawn chances match the panel', () => {
    for (const run of RUNS) {
      for (const r of run.readings) {
        const sdk = waveInfoSpawnChances(run.tier, r.wave)
        expect({ Basic: sdk.Basic, Fast: sdk.Fast, Tank: sdk.Tank, Ranged: sdk.Ranged }, `tier ${run.tier} wave ${r.wave}`).toEqual({
          Basic: r.chance.Basic,
          Fast: r.chance.Fast,
          Tank: r.chance.Tank,
          Ranged: r.chance.Ranged,
        })
      }
    }
  })

  it('mass matches the panel', () => {
    for (const [enemyType, panel] of Object.entries(fixture.mass)) {
      if (typeof panel !== 'number') continue
      const sdk = waveInfoEnemyMass({ tier: RUNS[0]!.tier, wave: 1, enemyType: enemyType as EnemyWaveEnemyType })
      expect(Math.abs(sdk - panel), enemyType).toBeLessThan(0.01)
    }
  })

  it('spawn rate matches the panel', () => {
    for (const run of RUNS) {
      for (const r of run.readings) {
        expect(enemySpawnRateCap(r.wave, run.tier, { waveAcceleratorMastery: MASTERY }), `tier ${run.tier} wave ${r.wave}`).toBe(r.spawnRate)
      }
    }
  })
})
