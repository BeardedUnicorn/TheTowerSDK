import { describe, expect, it } from 'vitest'
import fixture from '../../fixtures/mechanics/wave-info-panel-t1-readings.fixtures.json'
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
 * The game's own Wave Info panel, read at (almost) every wave of Tier 1 from 1 to 8031, against
 * what the SDK returns for the same tier and wave. The companion of the Tier 7 file, with the same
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

// q and Q are different suffixes, as are s and S: the order is q, Q, s, S, then O.
const SUFFIX: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12, q: 1e15, Q: 1e18, s: 1e21, S: 1e24, O: 1e27 }

/** "21.35B" → the mantissa in hundredths (2135) and the unit (1e9); "965.88" has unit 1. */
function parsePanelNumber(text: string): { hundredths: number, unit: number } {
  const match = /^(\d+)\.(\d{2})([KMBTqQsSO]?)$/.exec(text)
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
 * Every state the panel showed, by the first wave it appeared at: Basic / Fast / Tank / Ranged
 * chance and the spawn rate. Each holds until the next row.
 */
const STATES: ReadonlyArray<readonly [fromWave: number, basic: number, fast: number, tank: number, ranged: number, spawnRate: number]> = [
  [1, 95, 5, 0, 0, 10],
  [3, 93, 5, 2, 0, 11],
  [6, 90, 6, 4, 0, 13],
  [20, 87, 7, 6, 0, 15],
  [21, 85, 7, 6, 2, 15],
  [40, 82, 8, 7, 3, 17],
  [60, 79, 9, 8, 4, 19],
  [80, 76, 10, 9, 5, 20],
  [100, 74, 10, 10, 6, 22],
  [150, 72, 11, 11, 6, 24],
  [160, 71, 11, 12, 6, 24],
  [200, 69, 11, 13, 7, 26],
  [250, 67, 12, 14, 7, 28],
  [300, 65, 12, 15, 8, 30],
  [320, 64, 12, 16, 8, 30],
  [400, 62, 13, 16, 9, 32],
  [600, 60, 13, 17, 10, 34],
  [750, 59, 13, 18, 10, 34],
  [800, 58, 13, 18, 11, 36],
  [1000, 56, 14, 19, 11, 37],
  [1250, 54, 15, 20, 11, 38],
  [1500, 52, 15, 20, 13, 39],
  [2000, 48, 17, 21, 14, 40],
  [2500, 45, 18, 22, 15, 42],
  [3000, 42, 19, 23, 16, 44],
  [3500, 40, 20, 23, 17, 45],
  [4000, 37, 21, 24, 18, 48],
  [4500, 36, 21, 24, 19, 49],
  [5000, 35, 22, 24, 19, 50],
  [5500, 33, 23, 25, 19, 52],
  [6000, 31, 24, 25, 20, 54],
  [6500, 29, 24, 26, 21, 56],
]

/** The first wave of this run at which the panel's health is about half the base (see below). */
const HEALTH_HALVED_FROM_WAVE = 4458
/** The same for attack: the trade-off perk 'Enemies damage -50.5%', picked later in the run. */
const ATTACK_HALVED_FROM_WAVE = 4812
/**
 * Boss health against Basic with the perk 'Boss health -70.3%'. The screen rounds the figure:
 * 20 x (1 - 0.703) is 5.94, and the panel's readings centre on 5.93.
 */
const BOSS_PERK_MULTIPLE = 5.93
/** The first wave of this run at which Boss health is eight times what it was (see below). */
const BOSS_HEALTH_X8_FROM_WAVE = 5638

/**
 * A panel number against 0.495 of the SDK's. The panel keeps only two decimals, so a short mantissa
 * ("1.52Q") pins the ratio less tightly than a long one ("746.52q"); the allowance follows that.
 */
function expectHalved(panel: { hundredths: number, unit: number }, sdk: number, label: string) {
  const ratio = (panel.hundredths * panel.unit) / 100 / sdk
  expect(Math.abs(ratio - 0.495), label).toBeLessThan(0.0005 + (0.01 * panel.unit) / sdk)
}

function stateAt(wave: number) {
  let state = STATES[0]!
  for (const row of STATES) if (row[0] <= wave) state = row
  return state
}

describe('Wave Info panel, Tier 1 runs — the fixture itself', () => {
  it('holds one reading per wave, in order, with ordinary chances that sum to 100', () => {
    expect(READINGS.length).toBe(7915)
    expect(READINGS[0]!.wave).toBe(1)
    expect(READINGS.at(-1)!.wave).toBe(8031)
    const seen = new Set<number>()
    for (let i = 0; i < READINGS.length; i += 1) {
      const r = READINGS[i]!
      if (i > 0) expect(r.wave, `reading ${i}`).toBeGreaterThan(READINGS[i - 1]!.wave)
      seen.add(r.wave)
      const c = r.chance
      expect(c.Basic + c.Fast + c.Tank + c.Ranged + c.Protector, `wave ${r.wave}`).toBe(100)
    }
    const missing: number[] = []
    for (let wave = 1; wave <= 8031; wave += 1) if (!seen.has(wave)) missing.push(wave)
    expect(missing).toEqual(fixture.missingWaves)
  })

  it('shows 32 states, each starting at the wave listed', () => {
    for (const r of READINGS) {
      const [, basic, fast, tank, ranged, spawnRate] = stateAt(r.wave)
      expect(
        { ...r.chance, spawnRate: r.spawnRate },
        `wave ${r.wave}`,
      ).toEqual({ Basic: basic, Fast: fast, Tank: tank, Ranged: ranged, Protector: 0, spawnRate })
    }
    // Every state's first wave was itself read, except wave 1500 (its Ranged cell did not read).
    const waves = new Set(READINGS.map(r => r.wave))
    expect(STATES.map(row => row[0]).filter(wave => !waves.has(wave))).toEqual([1500])
  })

  it('agrees with the Tier 7 run at the same wave, with Protector taken out of Tank', () => {
    const byWave = new Map(READINGS.map(r => [r.wave, r]))
    let compared = 0
    for (const seven of tier7.readings) {
      const one = byWave.get(seven.wave)
      if (!one) continue
      compared += 1
      expect(
        { Basic: one.chance.Basic, Fast: one.chance.Fast, Ranged: one.chance.Ranged, Tank: one.chance.Tank, spawnRate: one.spawnRate },
        `wave ${seven.wave}`,
      ).toEqual({
        Basic: seven.chance.Basic,
        Fast: seven.chance.Fast,
        Ranged: seven.chance.Ranged,
        Tank: seven.chance.Tank + seven.chance.Protector,
        spawnRate: seven.spawnRate,
      })
      expect(Math.abs(one.basicSpeed - seven.basicSpeed), `speed at wave ${seven.wave}`).toBeLessThan(0.015)
    }
    expect(compared).toBeGreaterThan(30)
  })

  it('shows the Boss row changes at waves 1500 and 5638 of this run', () => {
    // Health 20x Basic to 5.93x and speed up by half: the trade-off perk 'Boss health -70.3%, but
    // boss speed +50%', picked around wave 1500. Then health eightfold at wave 5638 with speed
    // unchanged: the perk 'bosses have x8 health'. Both are on the run's Selected Perks screen
    // (fixture.perks); neither is a property of the wave.
    for (const r of READINGS) {
      const basic = parsePanelNumber(r.basicHealth)
      const boss = parsePanelNumber(r.bossHealth)
      const ratio = (boss.hundredths * boss.unit) / (basic.hundredths * basic.unit)
      if (r.wave < 1500) {
        expect(Math.abs(ratio / 20 - 1), `wave ${r.wave}`).toBeLessThan(0.01)
        expect(r.bossSpeed, `wave ${r.wave}`).toBe(r.protectorSpeed)
      } else {
        const expected = r.wave < BOSS_HEALTH_X8_FROM_WAVE ? BOSS_PERK_MULTIPLE : BOSS_PERK_MULTIPLE * 8
        expect(Math.abs(ratio / expected - 1), `wave ${r.wave}`).toBeLessThan(0.01)
        expect(r.bossSpeed, `wave ${r.wave}`).toBe(r.tankSpeed)
      }
    }
  })
})

describe('Wave Info panel, Tier 1 runs — what the SDK reproduces', () => {
  it('Basic health is the base at the wave less the health skips', () => {
    // Five readings sit one hundredth off the SDK, where the SDK value lands on the boundary
    // (965.8900469 shown as 965.88; 87.4000002B shown as 87.39B; 4.3599992T shown as 4.36T).
    //
    // From wave 4458 every health in the panel drops to 0.495 of what it was a wave earlier, with
    // attack and speed unchanged. That is the trade-off perk 'Enemies have -50.5% health' on the
    // run's Selected Perks screen (fixture.perks). Those readings are held to that ratio instead.
    const oneBelow: number[] = []
    const oneAbove: number[] = []
    let halved = 0
    for (const r of READINGS) {
      const panel = parsePanelNumber(r.basicHealth)
      const sdk = computeWaveBaseHealthRaw({ tier: TIER, wave: r.wave - r.healthSkips })
      if (r.wave >= HEALTH_HALVED_FROM_WAVE) {
        halved += 1
        expectHalved(panel, sdk, `wave ${r.wave}`)
        continue
      }
      const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
      if (difference === 1) oneBelow.push(r.wave)
      else if (difference === -1) oneAbove.push(r.wave)
      else expect(difference, `wave ${r.wave}`).toBe(0)
    }
    expect(oneBelow).toEqual([65, 1767])
    expect(oneAbove).toEqual([2425, 2426, 3511])
    expect(halved).toBe(3522)
  })

  it('Basic attack is the base at the wave less the attack skips', () => {
    // The SDK returns a whole number, so below 1,000 only the whole part can be compared. Six
    // readings sit one hundredth off the SDK, each where the SDK value is on the boundary
    // (278,280 shown as 278.27K; 285,879,950 shown as 285.88M).
    //
    // From wave 4812 every attack in the panel drops to 0.495 of what it was a wave earlier, as
    // health did at wave 4458: the trade-off perk 'Enemies damage -50.5%' (fixture.perks).
    const oneBelow: number[] = []
    const oneAbove: number[] = []
    let halved = 0
    for (const r of READINGS) {
      const panel = parsePanelNumber(r.basicAttack)
      const sdk = computeWaveBaseDamage({ tier: TIER, wave: r.wave - r.attackSkips })
      if (r.wave >= ATTACK_HALVED_FROM_WAVE) {
        halved += 1
        expectHalved(panel, sdk, `wave ${r.wave}`)
        continue
      }
      if (panel.unit === 1) {
        expect(sdk, `wave ${r.wave}`).toBe(Math.floor(panel.hundredths / 100))
        continue
      }
      const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
      if (difference === 1) oneBelow.push(r.wave)
      else if (difference === -1) oneAbove.push(r.wave)
      else expect(difference, `wave ${r.wave}`).toBe(0)
    }
    expect(oneBelow).toEqual([919, 939, 940, 1200, 1262])
    expect(oneAbove).toEqual([4576])
    expect(halved).toBe(3174)
  })

  it('elite chance per row is a third of the chart value, across ten chart thresholds', () => {
    const totals = new Set<number>()
    for (const r of READINGS) {
      const total = eliteSpawnChanceAtWave(TIER, r.wave).singleSpawnPct
      totals.add(total)
      expect(Math.floor(total / 3), `wave ${r.wave}`).toBe(Math.floor(r.eliteEach))
    }
    // 0% to wave 499, 1% from 500, 4% from 1000, 9% from 1500, 16% from 2000, 25% from 3000,
    // 36% from 4000, 49% from 5000, 64% from 6000,
    // 81% from 7000, 100% from 8000.
    expect([...totals].sort((a, b) => a - b)).toEqual([0, 1, 4, 9, 16, 25, 36, 49, 64, 81, 100])
  })

  it('Protector chance follows the wave-initialization formula (none on Tier 1)', () => {
    for (const r of READINGS) {
      expect(newWaveProtectorChanceV29(TIER, r.wave), `wave ${r.wave}`).toBe(r.chance.Protector)
    }
  })

  it('Boss chance is 100 on a boss wave and 0 otherwise', () => {
    const interval = bossWaveIntervalForTier(TIER)
    for (const r of READINGS) {
      expect(isBossSpawnWave(r.wave, interval) ? 100 : 0, `wave ${r.wave}`).toBe(r.boss)
    }
  })

  it('spawn rate matches the Wave Accelerator chart from wave 1000 up, outside two bands', () => {
    // The two bands, 1250 to 1499 and 3500 to 3999, are measured gaps below.
    const charted = READINGS.filter(r => r.wave >= 1000 && !(r.wave >= 1250 && r.wave < 1500) && !(r.wave >= 3500 && r.wave < 4000))
    expect(new Set(charted.map(r => r.spawnRate))).toEqual(new Set([37, 39, 40, 42, 44, 48, 49, 50, 52, 54, 56]))
    for (const r of charted) {
      expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
    }
  })
})

describe('Wave Info panel, Tier 1 runs — what the SDK reproduces since it follows the panel', () => {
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

  it('Basic speed matches the panel', () => {
    // Five readings are a misread digit (a 3 read as 5): 3.05 at wave 2853 between two waves at
    // 3.03, and 5.25 at waves 4879 to 4882 between 5.23 and 5.24. A speed never falls wave to wave.
    const differing: number[] = []
    for (const r of READINGS) {
      const sdk = waveInfoEnemySpeed({ tier: TIER, wave: r.wave, enemyType: 'Basic' })
      if (asPanelSpeed(sdk) !== r.basicSpeed) differing.push(r.wave)
    }
    expect(differing).toEqual([2853, 4879, 4880, 4881, 4882])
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
    const early = READINGS.filter(r => r.wave < 1000)
    expect(early.length).toBeGreaterThan(900)
    for (const r of early) {
      expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
    }
  })

  it('spawn rate matches the panel between waves 1250 and 1500', () => {
    const mid = READINGS.filter(r => r.wave >= 1250 && r.wave < 1500)
    expect(mid.length).toBeGreaterThan(200)
    for (const r of mid) {
      expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
    }
  })

  it('spawn rate matches the panel between waves 3500 and 4000', () => {
    const band = READINGS.filter(r => r.wave >= 3500 && r.wave < 4000)
    expect(band.length).toBeGreaterThan(400)
    for (const r of band) {
      expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
    }
  })

  it('mass matches the panel from wave 4000, where it starts to grow', () => {
    const growing = READINGS.filter(r => r.wave > 4000)
    expect(growing.length).toBeGreaterThan(600)
    for (const r of growing) {
      if (r.basicMass === undefined || r.saboteurMass === undefined) throw new Error(`no mass at wave ${r.wave}`)
      expect(r.saboteurMass, `wave ${r.wave}`).toBe(r.wave - 3000)
      // Mass is written as a speed is: seven significant digits, then two decimals.
      expect(asPanelSpeed(waveInfoEnemyMass({ tier: TIER, wave: r.wave, enemyType: 'Basic' })), `wave ${r.wave}`).toBe(r.basicMass)
      expect(asPanelSpeed(waveInfoEnemyMass({ tier: TIER, wave: r.wave, enemyType: 'Saboteur' })), `wave ${r.wave}`).toBe(r.saboteurMass)
    }
  })
})

/**
 * A second Tier 1 battle, read two days later from wave 1 to wave 10331 (fixture.secondRun).
 * Auto Pick Perks was off and no trade-off perk shows in the panel, so health, attack and the Boss
 * row can be held to the SDK at every wave, where the first run could only be held to a ratio.
 */
const SECOND = fixture.secondRun.readings
const SECOND_LAST_WAVE = 10331

describe('Wave Info panel, Tier 1 second run — the fixture itself', () => {
  it('holds one reading per wave, in order, with ordinary chances that sum to 100', () => {
    expect(SECOND.length).toBe(10224)
    expect(SECOND[0]!.wave).toBe(1)
    expect(SECOND.at(-1)!.wave).toBe(SECOND_LAST_WAVE)
    const seen = new Set<number>()
    for (let i = 0; i < SECOND.length; i += 1) {
      const r = SECOND[i]!
      if (i > 0) expect(r.wave, `reading ${i}`).toBeGreaterThan(SECOND[i - 1]!.wave)
      seen.add(r.wave)
      const c = r.chance
      expect(c.Basic + c.Fast + c.Tank + c.Ranged + c.Protector, `wave ${r.wave}`).toBe(100)
    }
    const missing: number[] = []
    for (let wave = 1; wave <= SECOND_LAST_WAVE; wave += 1) if (!seen.has(wave)) missing.push(wave)
    expect(missing).toEqual(fixture.secondRun.missingWaves)
  })

  it('never shows a skip counter fall, or gain more than one a wave', () => {
    for (let i = 1; i < SECOND.length; i += 1) {
      const before = SECOND[i - 1]!
      const r = SECOND[i]!
      const room = r.wave - before.wave
      expect(r.attackSkips - before.attackSkips, `attack skips at wave ${r.wave}`).toBeGreaterThanOrEqual(0)
      expect(r.attackSkips - before.attackSkips, `attack skips at wave ${r.wave}`).toBeLessThanOrEqual(room)
      expect(r.healthSkips - before.healthSkips, `health skips at wave ${r.wave}`).toBeGreaterThanOrEqual(0)
      expect(r.healthSkips - before.healthSkips, `health skips at wave ${r.wave}`).toBeLessThanOrEqual(room)
    }
  })

  it('shows the same 32 states as the first run, and nothing new after wave 6500', () => {
    for (const r of SECOND) {
      const [, basic, fast, tank, ranged, spawnRate] = stateAt(r.wave)
      expect(
        { ...r.chance, spawnRate: r.spawnRate },
        `wave ${r.wave}`,
      ).toEqual({ Basic: basic, Fast: fast, Tank: tank, Ranged: ranged, Protector: 0, spawnRate })
    }
    // Every state's first wave was itself read in this run.
    const waves = new Set(SECOND.map(r => r.wave))
    expect(STATES.map(row => row[0]).filter(wave => !waves.has(wave))).toEqual([])
  })

  it('agrees with the first run on chances, spawn rate, speed and mass wherever both read a wave', () => {
    // Speed differs only at the first run's five misread waves.
    const byWave = new Map(SECOND.map(r => [r.wave, r]))
    let compared = 0
    const speedDiffers: number[] = []
    for (const first of READINGS) {
      const second = byWave.get(first.wave)
      if (!second) continue
      compared += 1
      expect({ ...second.chance, spawnRate: second.spawnRate, eliteEach: second.eliteEach, boss: second.boss }, `wave ${first.wave}`)
        .toEqual({ ...first.chance, spawnRate: first.spawnRate, eliteEach: first.eliteEach, boss: first.boss })
      if (second.basicSpeed !== first.basicSpeed) speedDiffers.push(first.wave)
      if (first.basicMass !== undefined) expect(second.basicMass, `mass at wave ${first.wave}`).toBe(first.basicMass)
    }
    expect(compared).toBeGreaterThan(7800)
    expect(speedDiffers).toEqual([2853, 4879, 4880, 4881, 4882])
  })

  it('keeps the Boss row at twenty times Basic health and the Protector\'s speed throughout', () => {
    // The panel cuts a health to two decimals, so "426.70B" stands for anything up to just under
    // "426.71B". Twenty times that range has to overlap the range the Boss cell stands for.
    for (const r of SECOND) {
      const basic = parsePanelNumber(r.basicHealth)
      const boss = parsePanelNumber(r.bossHealth)
      const low = (20 * basic.hundredths * basic.unit) / 100
      const high = (20 * (basic.hundredths + 1) * basic.unit) / 100
      expect(low * (1 - 1e-9), `wave ${r.wave}`).toBeLessThan(((boss.hundredths + 1) * boss.unit) / 100)
      expect(high * (1 + 1e-9), `wave ${r.wave}`).toBeGreaterThan((boss.hundredths * boss.unit) / 100)
      expect(r.bossSpeed, `wave ${r.wave}`).toBe(r.protectorSpeed)
    }
  })
})

describe('Wave Info panel, Tier 1 second run — what the SDK reproduces', () => {
  it('Basic health is the base at the wave less the health skips, at every wave', () => {
    // No trade-off perk in this run, so the check runs unbroken to the last wave. Fourteen readings
    // sit one hundredth off, each where the SDK value lands on the boundary (965.8900469 shown as
    // 965.88; 368.950059737s shown as 368.94s; 155.849999811Q shown as 155.85Q). Waves 65 and 2425
    // are the same two enemy levels that were one off in the first run.
    const oneBelow: number[] = []
    const oneAbove: number[] = []
    const further: number[] = []
    for (const r of SECOND) {
      const panel = parsePanelNumber(r.basicHealth)
      const sdk = computeWaveBaseHealthRaw({ tier: TIER, wave: r.wave - r.healthSkips })
      const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
      if (difference === 1) oneBelow.push(r.wave)
      else if (difference === -1) oneAbove.push(r.wave)
      else if (difference !== 0) further.push(r.wave)
    }
    expect({ oneBelow, oneAbove, further }).toEqual({
      oneBelow: [65, 1773, 8333, 8334, 8356, 8357, 9895, 10256, 10257],
      oneAbove: [2425, 3493, 3494, 4741, 6458],
      further: [],
    })
  })

  it('Basic attack is the base at the wave less the attack skips, at every wave', () => {
    // Ten readings sit one hundredth off, each where the SDK value is on the boundary (278,280
    // shown as 278.27K; 701,750,033 shown as 701.74M; 285,879,950 shown as 285.88M).
    const oneBelow: number[] = []
    const oneAbove: number[] = []
    const further: number[] = []
    for (const r of SECOND) {
      const panel = parsePanelNumber(r.basicAttack)
      const sdk = computeWaveBaseDamage({ tier: TIER, wave: r.wave - r.attackSkips })
      if (panel.unit === 1) {
        if (sdk !== Math.floor(panel.hundredths / 100)) further.push(r.wave)
        continue
      }
      const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
      if (difference === 1) oneBelow.push(r.wave)
      else if (difference === -1) oneAbove.push(r.wave)
      else if (difference !== 0) further.push(r.wave)
    }
    expect({ oneBelow, oneAbove, further }).toEqual({
      oneBelow: [920, 941, 1201, 1263, 5221, 5222, 5286, 5406],
      oneAbove: [4513, 4514],
      further: [],
    })
  })

  it('elite chance per row is a third of the chart value, and stays at 33% from wave 8000', () => {
    for (const r of SECOND) {
      const total = eliteSpawnChanceAtWave(TIER, r.wave).singleSpawnPct
      expect(Math.floor(total / 3), `wave ${r.wave}`).toBe(Math.floor(r.eliteEach))
    }
    expect(new Set(SECOND.filter(r => r.wave >= 8000).map(r => r.eliteEach))).toEqual(new Set([33]))
  })

  it('Protector chance is none and Boss chance is 100 on a boss wave only', () => {
    const interval = bossWaveIntervalForTier(TIER)
    for (const r of SECOND) {
      expect(newWaveProtectorChanceV29(TIER, r.wave), `wave ${r.wave}`).toBe(r.chance.Protector)
      expect(isBossSpawnWave(r.wave, interval) ? 100 : 0, `wave ${r.wave}`).toBe(r.boss)
    }
  })

  it('ordinary spawn chances and the spawn rate match the panel at every wave', () => {
    for (const r of SECOND) {
      const sdk = waveInfoSpawnChances(TIER, r.wave)
      expect({ Basic: sdk.Basic, Fast: sdk.Fast, Tank: sdk.Tank, Ranged: sdk.Ranged }, `wave ${r.wave}`).toEqual({
        Basic: r.chance.Basic,
        Fast: r.chance.Fast,
        Tank: r.chance.Tank,
        Ranged: r.chance.Ranged,
      })
      expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
    }
  })

  it('Basic, Tank and Protector speed match the panel at every wave', () => {
    const differing: number[] = []
    for (const r of SECOND) {
      const same = (['Basic', 'Tank', 'Protector'] as const).every((enemyType) => {
        const panel = enemyType === 'Basic' ? r.basicSpeed : enemyType === 'Tank' ? r.tankSpeed : r.protectorSpeed
        return asPanelSpeed(waveInfoEnemySpeed({ tier: TIER, wave: r.wave, enemyType })) === panel
      })
      if (!same) differing.push(r.wave)
    }
    expect(differing).toEqual([])
  })

  it('Basic speed stops at 12.00 from wave 10106, where the uncapped line would pass it', () => {
    // 3.0 x (1 + 0.0003 x (wave - 100)) reaches 12 at wave 10100 and would read 12.01 from wave
    // 10106 and 12.07 by the last wave. The panel reads 12.00 throughout, and Tank and Protector
    // stop with it at 7.20 and 4.80. waveInfoEnemySpeed already applied this cap; these are the
    // first readings of it.
    const capped = SECOND.filter(r => r.wave >= 10106)
    expect(capped.length).toBeGreaterThan(200)
    for (const r of capped) {
      expect({ basic: r.basicSpeed, tank: r.tankSpeed, protector: r.protectorSpeed, boss: r.bossSpeed }, `wave ${r.wave}`)
        .toEqual({ basic: 12, tank: 7.2, protector: 4.8, boss: 4.8 })
    }
    expect(SECOND.find(r => r.wave === 10093)!.basicSpeed).toBe(11.99)
    expect(SECOND.find(r => r.wave === 10095)!.basicSpeed).toBe(12)
  })

  it('Basic and Saboteur mass match the panel at every wave', () => {
    const differing: number[] = []
    for (const r of SECOND) {
      const basic = asPanelSpeed(waveInfoEnemyMass({ tier: TIER, wave: r.wave, enemyType: 'Basic' }))
      const saboteur = asPanelSpeed(waveInfoEnemyMass({ tier: TIER, wave: r.wave, enemyType: 'Saboteur' }))
      if (basic !== r.basicMass || saboteur !== r.saboteurMass) differing.push(r.wave)
    }
    expect(differing).toEqual([])
  })
})
