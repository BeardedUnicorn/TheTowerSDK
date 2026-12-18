import { describe, expect, it } from 'vitest'
import type { EnemyWaveEnemyType } from '../../src/mechanics/enemies/types'
import {
  computeWaveInfoPanelEnemyExtras,
  computeWaveInfoPanelSummary,
  enemyMassWaveMult,
  enemySpawnRateCap,
  enemySpeedWaveMult,
  waveInfoSpawnChances,
} from '../../src/mechanics/waves/info-panel-stats'

const TIER = 20
const WAVE = 4786

const GOLDEN: Partial<Record<EnemyWaveEnemyType, { chance: number, speed: number, mass: number }>> = {
  Basic: { chance: 16, speed: 12, mass: 37.78 },
  Fast: { chance: 24, speed: 27.6, mass: 37.78 },
  Tank: { chance: 22, speed: 4.03, mass: 183.48 },
  Ranged: { chance: 21, speed: 6.72, mass: 37.78 },
  Boss: { chance: 0, speed: 4.03, mass: 467.7, wavesUntilBoss: 4 },
  Protector: { chance: 17, speed: 2.69, mass: 75.55 },
  Vampire: { chance: 100, speed: 2.69, mass: 7195.44 },
  Scatter: { chance: 100, speed: 4.03, mass: 7195.44 },
  Ray: { chance: 100, speed: 2.69, mass: 17988.59 },
  Saboteur: { chance: 0, speed: 1.18, mass: 35977.18 },
  Commander: { chance: 0, speed: 0.34, mass: 35977.18 },
  Overcharge: { chance: 0, speed: 0.67, mass: 35977.18 },
}

describe('wave-info-panel-stats T20/W4786 golden', () => {
  it('matches in-game mass wave mult', () => {
    // (1 + 0.004 x 4786) x (1 + 0.001 x 786), game data v30.0.2: Basic 1.05 x 35.977 = 37.78.
    expect(enemyMassWaveMult(WAVE, TIER)).toBeCloseTo(20.144 * 1.786, 3)
  })

  it('caps enemy speed wave mult at 12', () => {
    expect(enemySpeedWaveMult(WAVE, TIER)).toBe(12)
  })

  it('matches spawn rate cap with WA mastery 50% (level 4)', () => {
    expect(enemySpawnRateCap(WAVE, TIER, { waveAcceleratorMastery: 4 })).toBe(56)
  })

  it('spawn rate cap ignores Enemy Balance — only WA mastery chart applies', () => {
    expect(enemySpawnRateCap(WAVE, TIER, { waveAcceleratorMastery: null })).toBe(49)
    expect(enemySpawnRateCap(WAVE, TIER, { waveAcceleratorMastery: 4 })).toBe(56)
  })

  it('spawn chances sum to 100 for standard enemies', () => {
    // The panel was read with mastery level 4: wave 4786 x 1.5 takes the wave-6500 state.
    const chances = waveInfoSpawnChances(TIER, WAVE, { waveAcceleratorMastery: 4 })
    expect(chances.Fast + chances.Tank + chances.Ranged + chances.Protector + chances.Basic).toBe(100)
    expect(chances.Fast).toBe(24)
    expect(chances.Tank).toBe(22)
    expect(chances.Ranged).toBe(21)
    // Without mastery the wave is in the wave-4500 state.
    expect(waveInfoSpawnChances(TIER, WAVE)).toEqual({ Basic: 23, Fast: 21, Tank: 20, Ranged: 19, Protector: 17 })
  })

  it('matches in-game panel chances and mass within tolerance', () => {
    for (const [enemyType, golden] of Object.entries(GOLDEN) as [EnemyWaveEnemyType, NonNullable<(typeof GOLDEN)[EnemyWaveEnemyType]>][]) {
      const extras = computeWaveInfoPanelEnemyExtras({
        tier: TIER,
        wave: WAVE,
        enemyType,
        waveAcceleratorMastery: 4,
      })
      if (['Saboteur', 'Commander', 'Overcharge'].includes(enemyType)) {
        expect(extras.spawnColumn.kind).toBe('wavesUntil')
      } else if (enemyType === 'Boss') {
        expect(extras.spawnChancePct).toBe(0)
        expect(extras.spawnColumn).toEqual({
          kind: 'wavesUntil',
          waves: golden.wavesUntilBoss ?? 0,
          onSpawnWave: false,
        })
      } else {
        if (golden.chance > 0) {
          expect(extras.spawnChancePct).toBeCloseTo(golden.chance, 0)
        }
        expect(extras.spawnColumn.kind).toBe('percent')
        if (extras.spawnColumn.kind === 'percent') {
          expect(extras.spawnColumn.pct).toBeCloseTo(extras.spawnChancePct, 0)
        }
      }
      expect(extras.mass).toBeCloseTo(golden.mass, -2)
    }
  })

  it('gives the speeds game data v30.0.2 does, which this reading\'s other rows do not show', () => {
    // Only Basic's 12 (the cap) agrees. The reading has Ranged at 0.56 of Basic and Saboteur at 0.1, where every
    // reading on Tiers 1 to 14 (build 1301) has 1.2 and 2.1, and the panel's code multiplies by those same numbers
    // on any tier. No lab, perk or battle condition changes one type's speed there but Fast's, so no account gives
    // this reading in v30.0.2. It was taken before October 2026, with no build noted.
    const speed = (enemyType: EnemyWaveEnemyType) => computeWaveInfoPanelEnemyExtras({ tier: TIER, wave: WAVE, enemyType }).speed
    expect(speed('Basic')).toBe(GOLDEN.Basic!.speed)
    for (const [enemyType, ratio] of [['Tank', 0.6], ['Ranged', 1.2], ['Protector', 0.4], ['Ray', 0.4], ['Saboteur', 2.1], ['Commander', 0.2]] as const) {
      expect(speed(enemyType), enemyType).toBeCloseTo(12 * ratio, 5)
      expect(Math.abs(speed(enemyType) - GOLDEN[enemyType]!.speed), enemyType).toBeGreaterThan(1)
    }
  })

  it('elite Chance column shows a third of chart Single% and 2x EB-adjusted double%', () => {
    const vampire = computeWaveInfoPanelEnemyExtras({
      tier: TIER,
      wave: WAVE,
      enemyType: 'Vampire',
      enemyBalanceMastery: 4,
    })
    expect(vampire.spawnColumn).toEqual({
      kind: 'percent',
      pct: 100,
      doublePct: 100,
      eliteDoublePrefix: '2x',
    })

    const lowWave = computeWaveInfoPanelEnemyExtras({
      tier: TIER,
      wave: 100,
      enemyType: 'Vampire',
      enemyBalanceMastery: 9,
    })
    expect(lowWave.spawnColumn).toEqual({
      kind: 'percent',
      pct: 4 / 3,
      doublePct: 60,
      eliteDoublePrefix: '2x',
    })
  })

  it('footer protector radius near in-game 15.19m', () => {
    const summary = computeWaveInfoPanelSummary(TIER, WAVE, { waveAcceleratorMastery: 4 })
    expect(summary.protectorRadiusMeters).toBeCloseTo(15.19, 1)
    expect(summary.spawnRateCap).toBe(56)
  })
})
