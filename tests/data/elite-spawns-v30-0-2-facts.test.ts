import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { ELITE_SPAWN_SETUPS_BY_LEAGUE, ELITE_SPAWN_SETUPS_BY_TIER } from '../../src/data/enemies/elite-spawns.data'
import { eliteSpawnChanceAtWave, wavesUntilNextEliteSpawnTier } from '../../src/mechanics/enemies/elite-spawn-chance'

/*
 * Elite spawn chances against game data v30.0.2 (facts/v30.0.2/elite-spawns.json): the shipped setups, and the
 * game's rule for them at every wave. Below a setup's last threshold, with k thresholds at or below the wave, the
 * chance is chances[k] and the second-elite chance doubleChances[k]; from the last threshold on, both are 100.
 */
interface Setup { waves: number[], chances: number[], doubleChances: number[] }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/elite-spawns.json', import.meta.url), 'utf8')) as
  { gameVersion: string, tiers: Record<string, Setup>, tournaments: Record<string, Setup> }

function gameChance(setup: Setup, wave: number): [number, number] {
  const k = setup.waves.filter(threshold => threshold <= wave).length
  return k >= setup.waves.length ? [100, 100] : [setup.chances[k]!, setup.doubleChances[k]!]
}

describe('elite spawn chances, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, with 24 tiers and seven leagues', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(Object.keys(facts.tiers)).toHaveLength(24)
    expect(Object.keys(facts.tournaments)).toEqual(['Copper', 'Silver', 'Gold', 'Platinum', 'Champion', 'Legend', 'Mythic'])
  })

  it('ships the game\'s setups', () => {
    for (const [tier, setup] of Object.entries(facts.tiers)) expect(ELITE_SPAWN_SETUPS_BY_TIER[Number(tier)], `tier ${tier}`).toEqual(setup)
    expect(ELITE_SPAWN_SETUPS_BY_LEAGUE).toEqual(facts.tournaments)
  })

  it.each(Object.keys(facts.tiers))('tier %s: the chance and the next threshold at every wave to 6000', tier => {
    const setup = facts.tiers[tier]!
    const problems: string[] = []
    for (let wave = 1; wave <= 6000; wave += 1) {
      const [single, double] = gameChance(setup, wave)
      const got = eliteSpawnChanceAtWave(Number(tier), wave)
      if (got.singleSpawnPct !== single || got.doubleSpawnPct !== double) {
        problems.push(`wave ${wave}: ${got.singleSpawnPct}/${got.doubleSpawnPct} vs ${single}/${double}`)
      }
      const next = wavesUntilNextEliteSpawnTier(Number(tier), wave)
      const want = single >= 100 || double >= 100 ? null : setup.waves.find(threshold => threshold > wave)
      if ((next?.waves ?? null) !== (want == null ? null : want - wave)) problems.push(`wave ${wave}: next ${next?.waves}`)
    }
    expect(problems.slice(0, 5)).toEqual([])
  })

  it.each(Object.keys(facts.tournaments))('%s tournament: the league\'s chance and next threshold at every wave to 20000', league => {
    const setup = facts.tournaments[league]!
    const options = { tournament: true, league: league as keyof typeof ELITE_SPAWN_SETUPS_BY_LEAGUE }
    const problems: string[] = []
    for (let wave = 1; wave <= 20000; wave += 1) {
      const [single, double] = gameChance(setup, wave)
      // The tier passed does not matter in a tournament: the league's setup applies.
      const got = eliteSpawnChanceAtWave(1, wave, options)
      if (got.singleSpawnPct !== single || got.doubleSpawnPct !== double) {
        problems.push(`wave ${wave}: ${got.singleSpawnPct}/${got.doubleSpawnPct} vs ${single}/${double}`)
      }
      const next = wavesUntilNextEliteSpawnTier(24, wave, options)
      const want = single >= 100 || double >= 100 ? null : setup.waves.find(threshold => threshold > wave)
      if ((next?.waves ?? null) !== (want == null ? null : want - wave)) problems.push(`wave ${wave}: next ${next?.waves}`)
    }
    expect(problems.slice(0, 5)).toEqual([])
  })

  it('reads the tier\'s setup outside a tournament, and without a league', () => {
    expect(eliteSpawnChanceAtWave(1, 1200, { tournament: false, league: 'Mythic' })).toEqual(eliteSpawnChanceAtWave(1, 1200))
    expect(eliteSpawnChanceAtWave(1, 1200, { tournament: true, league: null })).toEqual(eliteSpawnChanceAtWave(1, 1200))
  })
})
