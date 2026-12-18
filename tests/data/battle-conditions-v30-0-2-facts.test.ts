import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { getTierData } from '../../src/data/tiers/data'
import { TOURNAMENT_CONDITION_LEVELS, TOURNAMENT_HEAT_STEP_WAVES } from '../../src/data/tournaments/condition-levels.data'
import { TOURNAMENT_HEAT_PROFILES } from '../../src/data/tournaments/data'
import type { TournamentLeague } from '../../src/data/tournaments/types'
import { getBattleConditions } from '../../src/mechanics/battle-conditions/config'
import {
  computeBossUltimateHeatFactor,
  computeMoreBossesHeatLevel,
  computeRandomHeatBcLevel,
  getHeatEffectivenessPercent,
  tournamentConditionLevelAt,
  tournamentLeagueHasHeat,
  TOURNAMENT_HEAT_WAVE_TABLE,
  TOURNAMENT_THORNS_RESISTANCE_LEVELS,
} from '../../src/mechanics/battle-conditions/tournament-heat-bc'

/*
 * Battle conditions against game data v30.0.2 (facts/v30.0.2/battle-conditions.json): every tier's fixed set,
 * its Tier Overheat start, and each tournament league's heat. TIER_DATA lists the conditions active from the
 * first wave; the two Tier Overheat entries every tier has (Skip Decay, More Fleets) are checked on their own.
 */
interface FactEntry { condition: number, activationWave: number, overheat: boolean, level?: number, levels?: number[] }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/battle-conditions.json', import.meta.url), 'utf8')) as {
  gameVersion: string
  conditions: { index: number, name: string }[]
  heatWaves: number[]
  tiers: Record<string, FactEntry[]>
  tournaments: Record<string, FactEntry[]>
}
const NAME = new Map(facts.conditions.map(c => [c.index, c.name]))
/** The game's name where the SDK names a condition differently. */
const SDK_NAME: Readonly<Record<string, string>> = { 'Skip Reduction - Subtract': 'ELS Reduction' }
const named = (entry: FactEntry) => NAME.get(entry.condition)!
const ladder = (entry: FactEntry) => entry.levels ?? Array.from({ length: facts.heatWaves.length + 1 }, () => entry.level!)

describe('battle conditions, as game data v30.0.2 has them', () => {
  it('reads facts for the right build: 36 conditions, 24 tiers, six leagues with heat', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(facts.conditions).toHaveLength(36)
    expect(Object.keys(facts.tiers)).toHaveLength(24)
    expect(Object.keys(facts.tournaments)).toEqual(['Silver', 'Gold', 'Platinum', 'Champion', 'Legend', 'Mythic'])
    expect(tournamentLeagueHasHeat('Copper')).toBe(false)
  })

  it.each(Array.from({ length: 24 }, (_, i) => i + 1))('tier %i has the game\'s first-wave conditions at its levels', tier => {
    const game = facts.tiers[String(tier)]!
      .filter(entry => entry.activationWave <= 1)
      .map(entry => `${SDK_NAME[named(entry)] ?? named(entry)} ${entry.level}`)
      .sort()
    const sdk = (getTierData(tier)?.battleConditions ?? []).map(c => `${c.name} ${c.level}`).sort()
    expect(sdk).toEqual(game)
  })

  it('gives every tier Skip Decay and More Fleets as overheat from wave 15000, 250 earlier per tier, to 10000', () => {
    for (let tier = 1; tier <= 24; tier += 1) {
      const late = facts.tiers[String(tier)]!.filter(entry => entry.activationWave > 1)
      expect(late.map(named).sort(), `tier ${tier}`).toEqual(['More Fleets', 'Skip Decay'])
      for (const entry of late) {
        expect(entry.overheat).toBe(true)
        expect(entry.activationWave, `tier ${tier}`).toBe(Math.max(10000, 15000 - 250 * (tier - 1)))
      }
    }
  })

  it('steps tournament heat at the game\'s waves', () => {
    expect(TOURNAMENT_HEAT_WAVE_TABLE.map(row => row.wave)).toEqual([0, ...facts.heatWaves])
  })

  it.each(Object.keys(facts.tournaments))('%s: More Bosses and the thorns ladder', league => {
    const entries = facts.tournaments[league]!
    const bosses = entries.find(entry => named(entry) === 'More Bosses')!
    const profile = TOURNAMENT_HEAT_PROFILES.find(row => row.league === league)!
    expect(computeMoreBossesHeatLevel(league as never)).toBe(bosses.level)
    expect(profile.moreBossesEveryWaves).toBe(10 - bosses.level!)
    const thorns = ladder(entries.find(entry => named(entry) === 'Thorns Resistance')!)
    expect(TOURNAMENT_THORNS_RESISTANCE_LEVELS[league as keyof typeof TOURNAMENT_THORNS_RESISTANCE_LEVELS]).toEqual(thorns)
    TOURNAMENT_HEAT_WAVE_TABLE.forEach((row, step) => {
      expect(getHeatEffectivenessPercent(row.wave, league as never), `wave ${row.wave}`).toBe(100 - thorns[step]!)
    })
  })

  it('keeps Platinum\'s and the top leagues\' retention in the two table columns', () => {
    const retention = (league: string) =>
      ladder(facts.tournaments[league]!.find(entry => named(entry) === 'Thorns Resistance')!).map(level => 100 - level)
    expect(TOURNAMENT_HEAT_WAVE_TABLE.map(row => row.t11)).toEqual(retention('Platinum'))
    for (const league of ['Champion', 'Legend', 'Mythic']) {
      expect(TOURNAMENT_HEAT_WAVE_TABLE.map(row => row.t14), league).toEqual(retention(league))
    }
  })

  it.each(Object.keys(facts.tournaments))('%s: every condition\'s level on both sides of every heat step', league => {
    const entries = new Map(facts.tournaments[league]!.map(entry => [named(entry), entry]))
    expect(TOURNAMENT_HEAT_STEP_WAVES).toEqual([0, ...facts.heatWaves])
    const problems: string[] = []
    for (const { name } of facts.conditions) {
      const entry = entries.get(name)
      for (const start of [0, ...facts.heatWaves, 2000, 6000]) {
        for (const wave of [start - 1, start, start + 1].filter(w => w >= 0)) {
          const step = facts.heatWaves.filter(w => w <= wave).length
          const want = entry && wave >= entry.activationWave ? ladder(entry)[step]! : 0
          const got = tournamentConditionLevelAt(league as TournamentLeague, name, wave)
          if (got !== want) problems.push(`${name} wave ${wave}: ${got} vs ${want}`)
        }
      }
    }
    expect(problems.slice(0, 5)).toEqual([])
  })

  it('lists no condition the game does not give a tournament, and none to Copper', () => {
    const game = new Set(Object.values(facts.tournaments).flat().map(named))
    expect(new Set(Object.keys(TOURNAMENT_CONDITION_LEVELS))).toEqual(game)
    for (const name of game) expect(tournamentConditionLevelAt('Copper', name, 1000), name).toBe(0)
  })

  it('gives the Enemy Stats tool each condition\'s own level, rising with the run', () => {
    const boss = { name: "Boss's Ultimate" as const, enabled: true, level: 0 }
    const at = (wave: number) => getBattleConditions(17, true, 'Legend', wave, [boss]).find(row => row.name === boss.name)!.level
    expect([at(1), at(20), at(500), at(1000), at(5000)]).toEqual([5, 10, 70, 100, 100])
    expect(computeRandomHeatBcLevel('Legend', 1000, 'Death Defy Down')).toBe(30)
    expect([computeBossUltimateHeatFactor('Legend', 1), computeBossUltimateHeatFactor('Legend', 1000)]).toEqual([1.05, 2])
  })
})
