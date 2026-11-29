import { describe, expect, it } from 'vitest'
import fixture from '../../fixtures/mechanics/wave-info-panel-t8-readings.fixtures.json'
import tier1 from '../../fixtures/mechanics/wave-info-panel-t1-readings.fixtures.json'
import tier7 from '../../fixtures/mechanics/wave-info-panel-t7-readings.fixtures.json'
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
 * The game's own Wave Info panel, read at (almost) every wave of one Tier 8 run from 1 to 2500,
 * against what the SDK returns for the same tier and wave, and against the Tier 1 readings at the
 * same wave. The companion of the other tier files.
 *
 * Every test pins something that holds at every reading; a failure is a regression. The SDK's speed,
 * mass, spawn chances and spawn rate were changed to follow these readings, so the checks that once
 * recorded a gap are ordinary tests now. Do not make one pass by loosening it — the fixture is the
 * game's output.
 *
 * The fixture holds only what the panel displayed. The table of states below is the fixture
 * restated, so a change to the fixture cannot pass unnoticed; it is not a formula.
 */

const TIER = fixture.provenance.tier
const READINGS = fixture.readings
const MASTERY = fixture.account.waveAcceleratorMastery
const TIER_1 = new Map(tier1.readings.map(r => [r.wave, r]))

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

/**
 * A speed as the panel writes it. The game holds it in single precision and shows it to seven
 * significant digits before rounding to two decimals: 1.05499995 is written 1.06.
 */
function asPanelSpeed(value: number): number {
  return Math.round(Number((Number(value.toPrecision(7)) * 100).toPrecision(9))) / 100
}

/**
 * Every state the panel showed, by the first wave it appeared at: Basic / Fast / Tank / Ranged /
 * Protector chance and the spawn rate. Each holds until the next row.
 */
const STATES: ReadonlyArray<
  readonly [fromWave: number, basic: number, fast: number, tank: number, ranged: number, protector: number, spawnRate: number]
> = [
  [1, 95, 5, 0, 0, 0, 10],
  [3, 93, 5, 2, 0, 0, 11],
  [6, 89, 6, 4, 1, 0, 13],
  [20, 85, 7, 6, 2, 0, 15],
  [40, 82, 8, 7, 3, 0, 17],
  [60, 79, 9, 8, 4, 0, 19],
  [80, 76, 10, 8, 5, 1, 20],
  [100, 74, 10, 9, 6, 1, 22],
  [150, 72, 11, 10, 6, 1, 24],
  [160, 71, 11, 10, 6, 2, 24],
  [200, 69, 11, 11, 7, 2, 26],
  [250, 67, 12, 12, 7, 2, 28],
  [300, 65, 12, 13, 8, 2, 30],
  [320, 64, 12, 13, 8, 3, 30],
  [400, 62, 13, 13, 9, 3, 32],
  [600, 60, 13, 14, 10, 3, 34],
  [750, 59, 13, 14, 10, 4, 34],
  [800, 58, 13, 14, 11, 4, 36],
  [1000, 56, 14, 15, 11, 4, 37],
  [1250, 54, 15, 16, 11, 4, 38],
  [1500, 52, 15, 16, 13, 4, 39],
  [2000, 48, 17, 17, 14, 4, 40],
  [2500, 45, 18, 18, 15, 4, 42],
]

function stateAt(wave: number) {
  let state = STATES[0]!
  for (const row of STATES) if (row[0] <= wave) state = row
  return state
}

describe('Wave Info panel, Tier 8 run — the fixture itself', () => {
  it('holds one reading per wave, in order, with ordinary chances that sum to 100', () => {
    expect(READINGS.length).toBe(2489)
    expect(READINGS[0]!.wave).toBe(1)
    expect(READINGS.at(-1)!.wave).toBe(2500)
    const seen = new Set<number>()
    for (let i = 0; i < READINGS.length; i += 1) {
      const r = READINGS[i]!
      if (i > 0) expect(r.wave, `reading ${i}`).toBeGreaterThan(READINGS[i - 1]!.wave)
      seen.add(r.wave)
      const c = r.chance
      expect(c.Basic + c.Fast + c.Tank + c.Ranged + c.Protector, `wave ${r.wave}`).toBe(100)
    }
    const missing: number[] = []
    for (let wave = 1; wave <= 2500; wave += 1) if (!seen.has(wave)) missing.push(wave)
    expect(missing).toEqual(fixture.missingWaves)
  })

  it('shows 23 states, each starting at the wave listed', () => {
    for (const r of READINGS) {
      const [, basic, fast, tank, ranged, protector, spawnRate] = stateAt(r.wave)
      expect(
        { ...r.chance, spawnRate: r.spawnRate },
        `wave ${r.wave}`,
      ).toEqual({ Basic: basic, Fast: fast, Tank: tank, Ranged: ranged, Protector: protector, spawnRate })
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

describe('Wave Info panel, Tier 8 run — against Tier 1 at the same wave', () => {
  it('has the same Fast chance and the same spawn rate', () => {
    let compared = 0
    for (const r of READINGS) {
      const one = TIER_1.get(r.wave)
      if (!one) continue
      compared += 1
      expect({ Fast: r.chance.Fast, spawnRate: r.spawnRate }, `wave ${r.wave}`).toEqual({
        Fast: one.chance.Fast,
        spawnRate: one.spawnRate,
      })
    }
    expect(compared).toBeGreaterThan(2400)
  })

  it('has Tier 1\'s Tank less the Protector band count, and a Protector chance equal to that count', () => {
    // Tier 1 has no Protector row: its Tank absorbs one point at each of waves 80, 160, 320 and
    // 750. Tier 8 keeps Tank without them and shows Protector at that count, as Tiers 9 to 11 do.
    for (const r of READINGS) {
      const one = TIER_1.get(r.wave)
      if (!one) continue
      const bands = r.wave >= 750 ? 4 : r.wave >= 320 ? 3 : r.wave >= 160 ? 2 : r.wave >= 80 ? 1 : 0
      expect(r.chance.Tank, `wave ${r.wave}`).toBe(one.chance.Tank - bands)
      expect(r.chance.Protector, `wave ${r.wave}`).toBe(bands)
    }
  })

  it('has Ranged earlier than Tier 1 below wave 40 and equal from there', () => {
    // Tier 8: 1% from wave 6 and 2% from wave 20. Tier 1: none to wave 20, 2% from wave 21.
    for (const r of READINGS) {
      const one = TIER_1.get(r.wave)
      if (!one) continue
      const ahead = r.wave >= 6 && r.wave < 20 ? 1 : r.wave === 20 ? 2 : 0
      expect(r.chance.Ranged - one.chance.Ranged, `wave ${r.wave}`).toBe(ahead)
    }
  })

  it('has Tier 1\'s Basic speed at every wave: Tier 8 carries no speed weight', () => {
    let compared = 0
    for (const r of READINGS) {
      const one = TIER_1.get(r.wave)
      if (!one) continue
      compared += 1
      expect(r.basicSpeed, `wave ${r.wave}`).toBe(one.basicSpeed)
    }
    expect(compared).toBeGreaterThan(2400)
  })

  it('agrees with the Tier 7 run at every wave they share', () => {
    const byWave = new Map(READINGS.map(r => [r.wave, r]))
    let compared = 0
    for (const seven of tier7.readings) {
      const eight = byWave.get(seven.wave)
      if (!eight) continue
      compared += 1
      expect({ ...eight.chance, spawnRate: eight.spawnRate }, `wave ${seven.wave}`).toEqual({ ...seven.chance, spawnRate: seven.spawnRate })
      expect(Math.abs(eight.basicSpeed - seven.basicSpeed), `speed at wave ${seven.wave}`).toBeLessThan(0.011)
    }
    expect(compared).toBeGreaterThan(30)
  })

  it('has the same mass in every row', () => {
    expect({ ...fixture.mass, note: '' }).toEqual({ ...tier1.mass, note: '' })
  })
})

describe('Wave Info panel, Tier 8 run — what the SDK reproduces', () => {
  it('Basic health is the base at the wave less the health skips', () => {
    // One reading sits one hundredth below the SDK, where the SDK value lands on the boundary
    // (424.40M shown as 424.39M).
    const oneBelow: number[] = []
    for (const r of READINGS) {
      const panel = parsePanelNumber(r.basicHealth)
      const sdk = computeWaveBaseHealthRaw({ tier: TIER, wave: r.wave - r.healthSkips })
      const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
      if (difference === 1) oneBelow.push(r.wave)
      else expect(difference, `wave ${r.wave}`).toBe(0)
    }
    expect(oneBelow).toEqual([284])
  })

  it('Basic attack is the base at the wave less the attack skips', () => {
    // One reading sits one hundredth below the SDK, where the SDK value lands on the boundary
    // (954.1803M shown as 954.17M).
    const oneBelow: number[] = []
    for (const r of READINGS) {
      const panel = parsePanelNumber(r.basicAttack)
      const sdk = computeWaveBaseDamage({ tier: TIER, wave: r.wave - r.attackSkips })
      const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
      if (difference === 1) oneBelow.push(r.wave)
      else expect(difference, `wave ${r.wave}`).toBe(0)
    }
    expect(oneBelow).toEqual([1017])
  })

  it('elite chance per row is a third of the chart value, across seven chart thresholds', () => {
    const totals = new Set<number>()
    for (const r of READINGS) {
      const total = eliteSpawnChanceAtWave(TIER, r.wave).singleSpawnPct
      totals.add(total)
      expect(Math.floor(total / 3), `wave ${r.wave}`).toBe(Math.floor(r.eliteEach))
    }
    // 1% from wave 239, 4% from 478, 9% from 717, 16% from 957, 25% from 1435, 36% from 1913,
    // 49% from 2391.
    expect([...totals].sort((a, b) => a - b)).toEqual([0, 1, 4, 9, 16, 25, 36, 49])
    expect([0.33, 1.33, 3, 5, 8, 12, 16].map(each => READINGS.find(r => r.eliteEach === each)!.wave)).toEqual([239, 478, 717, 957, 1435, 1913, 2391])
  })

  it('Boss chance is 100 on a boss wave and 0 otherwise', () => {
    const interval = bossWaveIntervalForTier(TIER)
    expect(READINGS.some(r => r.boss === 100)).toBe(true)
    for (const r of READINGS) {
      expect(isBossSpawnWave(r.wave, interval) ? 100 : 0, `wave ${r.wave}`).toBe(r.boss)
    }
  })

  it('Protector chance follows the wave-initialization formula', () => {
    for (const r of READINGS) {
      expect(newWaveProtectorChanceV29(TIER, r.wave), `wave ${r.wave}`).toBe(r.chance.Protector)
    }
  })
})

describe('Wave Info panel, Tier 8 run — the spawn rate against the SDK', () => {
  it('matches the Wave Accelerator chart from wave 1000 to 1249 and from wave 1500', () => {
    const charted = READINGS.filter(r => (r.wave >= 1000 && r.wave < 1250) || r.wave >= 1500)
    expect(new Set(charted.map(r => r.spawnRate))).toEqual(new Set([37, 39, 40, 42]))
    for (const r of charted) {
      expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
    }
  })
})

describe('Wave Info panel, Tier 8 run — what the SDK reproduces since it follows the panel', () => {
  it('Protector chance at wave 750 is the fourth band', () => {
    const r = READINGS.find(x => x.wave === 750)!
    expect(newWaveProtectorChanceV29(TIER, r.wave)).toBe(r.chance.Protector)
  })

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

  it('Basic speed at wave 1 matches the panel', () => {
    const first = READINGS[0]!
    expect(asPanelSpeed(waveInfoEnemySpeed({ tier: TIER, wave: first.wave, enemyType: 'Basic' }))).toBe(first.basicSpeed)
  })

  it('speed of Basic, Fast, Tank, Ranged, Protector and Boss matches the panel', () => {
    // The listed readings are a misread digit (a 6 read as 5, a 7 as 1) in a speed that stands alone
    // in its column: each sits between neighbours that agree, and a speed never falls wave to wave.
    const misread: Record<string, number[]> = { Fast: [1262, 1447, 1448, 1620, 1621, 1622, 1623, 1625, 1728], Ranged: [1721, 1723, 1734] }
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
        const sdk = asPanelSpeed(waveInfoEnemySpeed({ tier: TIER, wave: r.wave, enemyType }))
        if (sdk !== r[column]) differing.push(r.wave)
      }
      expect(differing, enemyType).toEqual(misread[enemyType] ?? [])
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

  it('spawn rate matches the panel below wave 1000', () => {
    for (const r of READINGS.filter(x => x.wave < 1000)) {
      expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
    }
  })

  it('spawn rate matches the panel between waves 1250 and 1500', () => {
    const mid = READINGS.filter(x => x.wave >= 1250 && x.wave < 1500)
    expect(mid.length).toBeGreaterThan(240)
    for (const r of mid) {
      expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
    }
  })
})
