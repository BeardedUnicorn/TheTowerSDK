import { describe, expect, it } from 'vitest'
import {
  computeWaveInfoBossWaveInterval,
  eliteSpawnChanceAtWave,
  isBossSpawnWave,
  isFleetSpawnWave,
  waveInfoBossSpawnColumn,
  waveInfoEliteEffectiveDoubleSpawnPct,
  waveInfoEliteSpawnChancePct,
  expectedEliteKillsPerWave,
  waveInfoEliteTwoOrMoreSpawnChancePct,
  waveInfoFleetSpawnColumn,
  wavesUntilNextBossSpawn,
  wavesUntilNextFleetSpawn,
} from '../../src/mechanics/enemies/elite-spawn-chance'
import { computeWaveInfoPanelEnemyExtras } from '../../src/mechanics/waves/info-panel-stats'

describe('elite-spawn-chance', () => {
  it('matches Elite Spawn Chance chart at T20/W100', () => {
    const row = eliteSpawnChanceAtWave(20, 100)
    expect(row.singleSpawnPct).toBe(4)
    expect(row.doubleSpawnPct).toBe(0)
    // Each elite row shows a third of the chart's Single%: 1.33% in the panel.
    expect(waveInfoEliteSpawnChancePct(20, 100)).toBeCloseTo(4 / 3, 12)
  })

  it('reaches 100% single at T20/W4786', () => {
    expect(waveInfoEliteSpawnChancePct(20, 4786)).toBe(100)
  })

  it('expected elite kills per wave from chart slot model', () => {
    expect(expectedEliteKillsPerWave(20, 100, { enemyBalanceMastery: null })).toBeCloseTo(0.04, 4)
    expect(expectedEliteKillsPerWave(20, 4786, { enemyBalanceMastery: null })).toBeCloseTo(2, 4)
  })

  it('2+ elite chance combines chart double% and EB mastery', () => {
    // Before 100% single: only EB can create 2+ (4% single × 60% EB = 2.4% → 2%)
    expect(waveInfoEliteTwoOrMoreSpawnChancePct(20, 100, { enemyBalanceMastery: 9 })).toBe(2.4)
    expect(waveInfoEliteTwoOrMoreSpawnChancePct(20, 100, { enemyBalanceMastery: 0 })).toBe(0.2)
    expect(waveInfoEliteTwoOrMoreSpawnChancePct(20, 100, { enemyBalanceMastery: null })).toBe(0)

    // At 100% chart double: EB + chart double roll (100% double @ high wave → always 2+)
    expect(waveInfoEliteTwoOrMoreSpawnChancePct(20, 4786, { enemyBalanceMastery: null })).toBe(100)
    expect(waveInfoEliteTwoOrMoreSpawnChancePct(20, 4786, { enemyBalanceMastery: 4 })).toBe(100)

    // Mid double row (game data v30.0.2, T20 from W1486): single=100%, double=16%, EB=0% → 16%
    const midDouble = eliteSpawnChanceAtWave(20, 1600)
    expect(midDouble.singleSpawnPct).toBe(100)
    expect(midDouble.doubleSpawnPct).toBe(16)
    expect(waveInfoEliteTwoOrMoreSpawnChancePct(20, 1600, { enemyBalanceMastery: null })).toBe(16)

    // EB on the first double row (1%, T20 from W1081): 6% EB + 94% × 1% double ≈ 7%
    const firstDoubleRow = eliteSpawnChanceAtWave(20, 1100)
    expect(firstDoubleRow.singleSpawnPct).toBe(100)
    expect(firstDoubleRow.doubleSpawnPct).toBe(1)
    expect(waveInfoEliteTwoOrMoreSpawnChancePct(20, 1100, { enemyBalanceMastery: 0 })).toBe(6.9)
  })

  it('fleet cadence matches Spawning Behavior chart at T20', () => {
    expect(isFleetSpawnWave(20, 15)).toBe(true)
    expect(wavesUntilNextFleetSpawn(20, 7)).toEqual({ waves: 8, onSpawnWave: false })
    expect(wavesUntilNextFleetSpawn(20, 15)).toEqual({ waves: 0, onSpawnWave: true })
    expect(wavesUntilNextFleetSpawn(20, 16)).toEqual({ waves: 9, onSpawnWave: false })
  })

  it('boss cadence uses More Bosses tier interval', () => {
    expect(computeWaveInfoBossWaveInterval({ tier: 1 })).toBe(10)
    expect(computeWaveInfoBossWaveInterval({ tier: 14 })).toBe(9)
    expect(computeWaveInfoBossWaveInterval({ tier: 16 })).toBe(7)
    expect(computeWaveInfoBossWaveInterval({ tier: 17 })).toBe(6)
    expect(computeWaveInfoBossWaveInterval({ tier: 20 })).toBe(5)
    expect(computeWaveInfoBossWaveInterval({
      tier: 20,
      tournament: true,
      league: 'Legend',
    })).toBe(5)
    expect(isBossSpawnWave(10, 10)).toBe(true)
    expect(isBossSpawnWave(11, 10)).toBe(false)
    expect(wavesUntilNextBossSpawn(11, 10)).toEqual({ waves: 9, onSpawnWave: false })
    expect(waveInfoBossSpawnColumn(10, 10)).toEqual({ kind: 'percent', pct: 100 })
    expect(waveInfoBossSpawnColumn(11, 10)).toEqual({ kind: 'wavesUntil', waves: 9, onSpawnWave: false })
  })

  it('EB mastery applies to chart double lookup for elite parentheses', () => {
    expect(waveInfoEliteEffectiveDoubleSpawnPct(20, 100, { enemyBalanceMastery: null })).toBe(0)
    expect(waveInfoEliteEffectiveDoubleSpawnPct(20, 100, { enemyBalanceMastery: 9 })).toBe(60)
    // T20 W1600: the game's double chance is 16% (game data v30.0.2); with EB's 60%, 1 - 0.4 × 0.84.
    expect(waveInfoEliteEffectiveDoubleSpawnPct(20, 1600, { enemyBalanceMastery: null })).toBe(16)
    expect(waveInfoEliteEffectiveDoubleSpawnPct(20, 1600, { enemyBalanceMastery: 9 })).toBeCloseTo(66.4, 10)
  })

  it('elites show a third of chart Single% and 2x effective Double% in spawn column', () => {
    expect(waveInfoFleetSpawnColumn(20, 7)).toEqual({ kind: 'wavesUntil', waves: 8, onSpawnWave: false })
    expect(waveInfoFleetSpawnColumn(20, 15)).toEqual({ kind: 'wavesUntil', waves: 0, onSpawnWave: true })

    const vampire = computeWaveInfoPanelEnemyExtras({ tier: 20, wave: 100, enemyType: 'Vampire' })
    expect(vampire.spawnColumn).toEqual({ kind: 'percent', pct: 4 / 3 })

    const midDouble = computeWaveInfoPanelEnemyExtras({ tier: 20, wave: 1600, enemyType: 'Vampire' })
    // One elite certain, a second not yet: each row still reads a third (33% in the panel).
    expect(midDouble.spawnColumn).toEqual({
      kind: 'percent',
      pct: 100 / 3,
      doublePct: 16,
      eliteDoublePrefix: '2x',
    })

    const ebLow = computeWaveInfoPanelEnemyExtras({
      tier: 20,
      wave: 100,
      enemyType: 'Vampire',
      enemyBalanceMastery: 9,
    })
    expect(ebLow.spawnColumn).toEqual({
      kind: 'percent',
      pct: 4 / 3,
      doublePct: 60,
      eliteDoublePrefix: '2x',
    })

    const maxDouble = computeWaveInfoPanelEnemyExtras({ tier: 20, wave: 4786, enemyType: 'Vampire' })
    expect(maxDouble.spawnColumn).toEqual({
      kind: 'percent',
      pct: 100,
      doublePct: 100,
      eliteDoublePrefix: '2x',
    })

    const bossOff = computeWaveInfoPanelEnemyExtras({ tier: 20, wave: 4786, enemyType: 'Boss' })
    expect(bossOff.spawnColumn).toEqual({ kind: 'wavesUntil', waves: 4, onSpawnWave: false })
    const bossOn = computeWaveInfoPanelEnemyExtras({ tier: 20, wave: 4790, enemyType: 'Boss' })
    expect(bossOn.spawnColumn).toEqual({ kind: 'percent', pct: 100 })

    const saboteur = computeWaveInfoPanelEnemyExtras({ tier: 20, wave: 100, enemyType: 'Saboteur' })
    expect(saboteur.spawnColumn).toEqual({ kind: 'wavesUntil', waves: 5, onSpawnWave: false })

    const basic = computeWaveInfoPanelEnemyExtras({ tier: 20, wave: 100, enemyType: 'Basic' })
    expect(basic.spawnColumn).toEqual({ kind: 'percent', pct: basic.spawnChancePct })
  })
})
