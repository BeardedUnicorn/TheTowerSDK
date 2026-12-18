import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  WAVE_INFO_MEASURED_SPEED_WEIGHT_BY_TIER,
  WAVE_INFO_SPAWN_STATE_ROWS,
  WAVE_INFO_TIER_MASS_GROWTH_BY_TIER,
  waveAcceleratorEffectiveWave,
  waveInfoFastSpeedStepMult,
  waveInfoSpawnStateAt,
} from '../../src/mechanics/waves/info-panel-measured'
import { enemyMassWaveMult, enemySpawnRateCap, enemySpeedWaveMult, waveInfoEnemySpeed, waveInfoSpawnChances } from '../../src/mechanics/waves/info-panel-stats'
import { newWaveEnemyDoubleSpawnThresholdV29 } from '../../src/mechanics/waves/update-spawn-gate-pass'

/*
 * What a new wave sets for its ordinary enemies, against game data v30.0.2 (facts/v30.0.2/wave-spawns.json): the
 * type chances, the spawn and double-spawn chance at every wave of every tier, and the speed and mass wave factors
 * at the samples the game computed.
 */
interface Row { fromWave: number, basic: number, fast: number, tank: number, ranged: number, protector: number, spawnChance: number, doubleSpawnChance: number }
interface Tier { rows: Row[], speedWeight: number | null, massGrowth: { fromWave: number, perWave: number } | null }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/wave-spawns.json', import.meta.url), 'utf8')) as {
  gameVersion: string
  tiers: Record<string, Tier>
  speed: { steps: { fromWave: number, step: number }[], growthFromWave: number, growthPerWave: number, cap: number }
  mass: { growthFromWave: number, growthPerWave: number }
  samples: { waves: number[], tiers: Record<string, { speed: number[], mass: number[] }> }
}
const LAST_ROW_WAVE = 12000

function rowAt(rows: Row[], wave: number): Row {
  let row = rows[0]!
  for (const r of rows) if (r.fromWave <= wave) row = r
  return row
}

describe('wave spawns, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, with 24 tiers', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(Object.keys(facts.tiers)).toHaveLength(24)
  })

  it('gives every wave of every tier the game\'s type chances', () => {
    for (const [key, tier] of Object.entries(facts.tiers)) {
      const t = Number(key)
      for (let wave = 1; wave <= LAST_ROW_WAVE; wave += wave < 1000 ? 1 : 7) {
        const row = rowAt(tier.rows, wave)
        expect(waveInfoSpawnChances(t, wave), `tier ${t} wave ${wave}`).toEqual(
          { Basic: row.basic, Fast: row.fast, Tank: row.tank, Ranged: row.ranged, Protector: row.protector })
      }
    }
  })

  it('holds the game\'s spawn chance in each state, which the panel rounds up', () => {
    for (const [key, tier] of Object.entries(facts.tiers)) {
      for (const row of tier.rows) {
        const state = waveInfoSpawnStateAt(row.fromWave)
        expect(state.spawnChance, `tier ${key} wave ${row.fromWave}`).toBe(row.spawnChance)
        expect(enemySpawnRateCap(row.fromWave, Number(key)), `tier ${key} wave ${row.fromWave}`).toBe(Math.round(row.spawnChance))
      }
    }
    expect(WAVE_INFO_SPAWN_STATE_ROWS.map(r => r.spawnChance)).toEqual(
      [...new Set(facts.tiers['2']!.rows.map(r => r.spawnChance))])
  })

  it('gives the game\'s double-spawn chance: the wave\'s base plus tier / 2.85', () => {
    for (const [key, tier] of Object.entries(facts.tiers)) {
      for (const row of tier.rows) {
        const threshold = newWaveEnemyDoubleSpawnThresholdV29({ tier: Number(key), wave: row.fromWave })
        expect(Math.fround(threshold), `tier ${key} wave ${row.fromWave}`).toBeCloseTo(row.doubleSpawnChance, 5)
      }
    }
  })

  it('gives the game\'s speed and mass wave factors at every sample', () => {
    for (const [key, sample] of Object.entries(facts.samples.tiers)) {
      const t = Number(key)
      facts.samples.waves.forEach((wave, i) => {
        expect(Math.fround(enemySpeedWaveMult(wave, t)), `speed, tier ${t} wave ${wave}`).toBe(Math.fround(sample.speed[i]!))
        expect(enemyMassWaveMult(wave, t), `mass, tier ${t} wave ${wave}`).toBeCloseTo(sample.mass[i]!, 4)
      })
    }
  })

  it('ships the game\'s speed steps, tier weights and tier mass growth', () => {
    const steps = WAVE_INFO_SPAWN_STATE_ROWS.filter((r, i, all) => i === 0 || all[i - 1]!.speedStep !== r.speedStep)
    expect(steps.map(r => ({ fromWave: r.fromWave, step: r.speedStep }))).toEqual(
      facts.speed.steps.map(s => ({ fromWave: s.fromWave, step: s.step })))
    for (const [key, tier] of Object.entries(facts.tiers)) {
      expect(WAVE_INFO_MEASURED_SPEED_WEIGHT_BY_TIER[Number(key)], `tier ${key}`).toBeCloseTo(tier.speedWeight ?? 1, 5)
      expect(WAVE_INFO_TIER_MASS_GROWTH_BY_TIER[Number(key)] ?? null, `tier ${key}`).toEqual(tier.massGrowth)
    }
  })

  it('moves the state, not the speed, with Wave Accelerator mastery', () => {
    expect(waveAcceleratorEffectiveWave(4786, 4)).toBe(7179)
    expect(waveAcceleratorEffectiveWave(4786, null)).toBe(4786)
    expect(enemySpawnRateCap(4786, 20, { waveAcceleratorMastery: 4 })).toBe(56)
  })

  it('stands every enemy type to Basic as the game does, on every tier', () => {
    const types = (JSON.parse(readFileSync(new URL('../../facts/v30.0.2/enemy-scaling.json', import.meta.url), 'utf8')) as
      { enemyTypes: Record<string, { speed: number }> }).enemyTypes
    const problems: string[] = []
    for (const [name, { speed: ratio }] of Object.entries(types)) {
      if (name === 'ScatterChild') continue // no row of its own on the panel
      const enemyType = (name === 'ScatterMain' ? 'Scatter' : name) as Parameters<typeof waveInfoEnemySpeed>[0]['enemyType']
      for (let tier = 1; tier <= 24; tier += 1) {
        for (const wave of [1, 99, 100, 750, 4786, 9000]) {
          const want = enemySpeedWaveMult(wave, tier) * ratio * (name === 'Fast' ? waveInfoFastSpeedStepMult(wave) : 1)
          const got = waveInfoEnemySpeed({ tier, wave, enemyType })
          if (Math.abs(got / want - 1) > 1e-6) problems.push(`${name} tier ${tier} wave ${wave}: ${got} vs ${want}`)
        }
      }
    }
    expect(problems.slice(0, 5)).toEqual([])
  })
})
