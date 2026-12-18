import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { TOURNAMENT_LEAGUE_TIER_BASES } from '../../src/data'
import type { TournamentLeague } from '../../src/data'
import { computeWaveBaseDamage, computeWaveBaseHealthRaw } from '../../src/mechanics/waves'
import { enemySpawnRateCap, waveInfoEnemyMass, waveInfoEnemySpeed, waveInfoSpawnChances } from '../../src/mechanics/waves/info-panel-stats'
import {
  WAVE_INFO_TOURNAMENT_MASS_GROWTH_BY_LEAGUE,
  WAVE_INFO_TOURNAMENT_SPAWN_BONUS,
  WAVE_INFO_TOURNAMENT_SPEED_STEPS,
  waveInfoTournamentSpawnChanceAt,
} from '../../src/mechanics/waves/info-panel-tournament'
import { newWaveEnemyDoubleSpawnThresholdV29 } from '../../src/mechanics/waves/update-spawn-gate-pass'

/*
 * A tournament's waves in every league against game data v30.0.2 (facts/v30.0.2/tournament-waves.json): the type
 * chances, spawn and double-spawn chance at every wave, the speed and mass wave factors at the samples the game
 * computed, and the wave base health and attack.
 */
interface Row { fromWave: number, basic: number, fast: number, tank: number, ranged: number, protector: number, spawnChance: number, doubleSpawnChance: number }
interface League { tier: number, rows: Row[], massPerWave: number, health: (number | null)[], attack: (number | null)[] }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/tournament-waves.json', import.meta.url), 'utf8')) as {
  gameVersion: string
  speed: { tournamentSteps: { fromWave: number, step: number }[] }
  spawnChanceBonus: { fromWave: number, add: number }[]
  waves: number[]
  leagues: Record<TournamentLeague, League>
  samples: { waves: number[], leagues: Record<TournamentLeague, { speed: number[], mass: number[] }> }
}
const LEAGUES = Object.keys(TOURNAMENT_LEAGUE_TIER_BASES) as TournamentLeague[]
const BASIC_MASS = Math.fround(1.05)

describe('tournament waves, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, with the seven leagues on their tiers', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(Object.fromEntries(Object.entries(facts.leagues).map(([name, l]) => [name, l.tier]))).toEqual(TOURNAMENT_LEAGUE_TIER_BASES)
  })

  it('ships the game\'s speed steps, spawn bonus and mass growth', () => {
    expect(WAVE_INFO_TOURNAMENT_SPEED_STEPS).toEqual(facts.speed.tournamentSteps)
    expect(WAVE_INFO_TOURNAMENT_SPAWN_BONUS).toEqual(facts.spawnChanceBonus)
    for (const league of LEAGUES) expect(WAVE_INFO_TOURNAMENT_MASS_GROWTH_BY_LEAGUE[league], league).toBe(facts.leagues[league].massPerWave)
  })

  it.each(LEAGUES)('%s: the chances, spawn chance and double-spawn chance at every wave', (league) => {
    const { tier, rows } = facts.leagues[league]
    const options = { tournament: true, league }
    const problems: string[] = []
    let row = rows[0]!
    let next = 1
    for (let wave = 1; wave <= 8000; wave += 1) {
      if (rows[next]?.fromWave === wave) row = rows[next++]!
      const got = waveInfoSpawnChances(tier, wave, options)
      if (got.Basic !== row.basic || got.Fast !== row.fast || got.Tank !== row.tank || got.Ranged !== row.ranged || got.Protector !== row.protector) {
        problems.push(`wave ${wave}: ${JSON.stringify(got)}`)
      }
      if (waveInfoTournamentSpawnChanceAt(wave) !== row.spawnChance || enemySpawnRateCap(wave, tier, options) !== Math.round(row.spawnChance)) {
        problems.push(`wave ${wave}: spawn chance ${waveInfoTournamentSpawnChanceAt(wave)} vs ${row.spawnChance}`)
      }
      if (Math.abs(newWaveEnemyDoubleSpawnThresholdV29({ tier, wave }) - row.doubleSpawnChance) > 1e-5) problems.push(`wave ${wave}: double spawn`)
    }
    expect(problems.slice(0, 5)).toEqual([])
  })

  it.each(LEAGUES)('%s: the speed and mass factors at every sample', (league) => {
    const { tier } = facts.leagues[league]
    const { speed, mass } = facts.samples.leagues[league]
    facts.samples.waves.forEach((wave, i) => {
      const input = { tier, wave, enemyType: 'Basic' as const, tournament: true, league }
      expect(waveInfoEnemySpeed(input) / speed[i]!, `speed at wave ${wave}`).toBeCloseTo(1, 5)
      expect(waveInfoEnemyMass(input) / Math.fround(BASIC_MASS * mass[i]!), `mass at wave ${wave}`).toBeCloseTo(1, 5)
    })
  })

  it.each(LEAGUES)('%s: the wave base health and attack', (league) => {
    const { tier, health, attack } = facts.leagues[league]
    let compared = 0
    facts.waves.forEach((wave, i) => {
      if (health[i] == null || attack[i] == null) return
      compared += 1
      const input = { tier, wave, tournament: true }
      expect(computeWaveBaseHealthRaw(input) / health[i]!, `health at wave ${wave}`).toBeCloseTo(1, 5)
      // The SDK's attack is a whole number: it may sit up to one below the game's double.
      const sdk = computeWaveBaseDamage(input)
      const gap = attack[i]! - sdk
      expect(gap > -1e-5 * attack[i]! - 1e-6 && gap < 1 + 1e-5 * attack[i]!, `attack at wave ${wave}: ${sdk} vs ${attack[i]}`).toBe(true)
    })
    expect(compared).toBeGreaterThan(400)
  })
})
