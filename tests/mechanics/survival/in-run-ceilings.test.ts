import { describe, expect, it } from 'vitest'

import workshop from '../../../facts/v30.0.2/workshop.json'
import { SURVIVAL_STATS } from '../../../src/mechanics/survival/constants'
import { summarizeSurvivalCeiling, survivalInRunCeiling } from '../../../src/mechanics/survival/in-run-levels'
import { rankSurvivalUpgrades } from '../../../src/mechanics/survival/rank'
import { resolveSurvivalStats } from '../../../src/mechanics/survival/resolve'
import { simulateSurvivalRunOnce } from '../../../src/mechanics/survival/simulate'
import type { SurvivalLevels, SurvivalState } from '../../../src/mechanics/survival/types'
import { survivalTestState } from '../../helpers/survival-state'

/* The game's own name for each modelled upgrade, where it differs from the workshop table's. */
const GAME_NAME: Readonly<Record<string, string>> = { 'Defense Percent': 'Defense %' }
const gameMaxLevel = (stat: string): number => {
  const upgrades = [...workshop.attack.upgrades, ...workshop.defense.upgrades, ...workshop.utility.upgrades]
  return upgrades.find(row => row.name === (GAME_NAME[stat] ?? stat))!.maxLevel
}

/* Every defense upgrade but Health full, so each free defense upgrade lands on Health. */
const DEFENSE_FULL: Partial<SurvivalLevels> = { 'Health Regen': 6000, 'Defense Percent': 99, 'Defense Absolute': 5000, 'Lifesteal': 80, 'Death Defy': 75 }
/* A tower that cannot die in the waves a test plays, so the levels can be read off its max health. */
const unkillable = (overrides: Partial<SurvivalState>, levels: Partial<SurvivalLevels>): SurvivalState => {
  const base = survivalTestState(overrides, levels)
  return { ...base, bonuses: { ...base.bonuses, healthMultiplier: 1e12 }, waveSkipChance: 0 }
}

describe('where an in-run level stops', () => {
  it('is the last row of the game\'s own workshop table, for every modelled upgrade', () => {
    for (const stat of SURVIVAL_STATS) expect(survivalInRunCeiling(stat), stat).toBe(gameMaxLevel(stat))
    expect(survivalInRunCeiling('Health')).toBe(6000)
    expect(survivalInRunCeiling('Health Regen')).toBe(6000)
    expect(survivalInRunCeiling('Enemy Attack Level Skip')).toBe(699)
    expect(survivalInRunCeiling('Enemy Health Level Skip')).toBe(699)
  })

  it('moves only for Health and Health Regen, by what an Infinity Threshold grants, and never past the curve', () => {
    expect(survivalInRunCeiling('Health', 3000)).toBe(9000)
    expect(survivalInRunCeiling('Health Regen', 1000)).toBe(7000)
    expect(survivalInRunCeiling('Health', 9000)).toBe(10_000)
    expect(survivalInRunCeiling('Enemy Health Level Skip', 4000)).toBe(699)
    expect(survivalInRunCeiling('Defense Absolute', 4000)).toBe(5000)
  })
})

describe('a run against the ceiling', () => {
  const free = { defenseChance: 3, utilityChance: 0, otherDefenseTargets: 0, otherUtilityTargets: 0 }
  const state = unkillable({ freeUpgrades: free }, { ...DEFENSE_FULL, Health: 5990 })

  it('holds Health at 6000 however many free upgrades follow', () => {
    const run = simulateSurvivalRunOnce({ state, maxWave: 40, rows: true }, 11)
    const atCeiling = resolveSurvivalStats(state, { ...state.levels, Health: 6000 }).maxHealth
    expect(run.endedBy).toBe('survived')
    /* Three levels a wave from 5990: full on the fifth wave, and 117 levels over it by the fortieth were it not held. */
    expect(run.ceilingWaves).toEqual({ Health: 5 })
    expect(run.rows!.at(-1)!.maxHealth).toBe(atCeiling)
    expect(resolveSurvivalStats(state, { ...state.levels, Health: 6107 }).maxHealth).toBeGreaterThan(atCeiling)
  })

  it('lets free upgrades carry on past it with an Infinity Threshold, and only then', () => {
    /* The module lifts Health Regen's ceiling as well, so it is put at its new top to keep every upgrade landing on Health. */
    const lifted = { ...state, inRunLevelsPastCeiling: 1000, levels: { ...state.levels, 'Health Regen': 7000 } }
    const run = simulateSurvivalRunOnce({ state: lifted, maxWave: 40, rows: true }, 11)
    expect(run.ceilingWaves).toBeUndefined()
    expect(run.rows!.at(-1)!.maxHealth).toBe(resolveSurvivalStats(state, { ...state.levels, Health: 5990 + 3 * 39 }).maxHealth)
  })

  it('does not count an upgrade that started the run full as reaching anything', () => {
    const full = unkillable({ freeUpgrades: free }, { ...DEFENSE_FULL, Health: 6000 })
    expect(simulateSurvivalRunOnce({ state: full, maxWave: 20 }, 11).ceilingWaves).toBeUndefined()
  })
})

describe('free upgrades in a tab that fills', () => {
  /* Recovery and packages full, both skips 49 short, and two upgrades outside the model with ten levels of room each. */
  const levels: Partial<SurvivalLevels> = { 'Recovery Amount': 300, 'Max Recovery': 500, 'Package Chance': 60, 'Enemy Attack Level Skip': 650, 'Enemy Health Level Skip': 650 }
  const tab = { defenseChance: 0, utilityChance: 1, otherDefenseTargets: 0, otherUtilityTargets: 2 }
  const lastFilled = (state: SurvivalState) => {
    const waves = simulateSurvivalRunOnce({ state, maxWave: 400 }, 5).ceilingWaves ?? {}
    return Math.max(waves['Enemy Attack Level Skip'] ?? Infinity, waves['Enemy Health Level Skip'] ?? Infinity)
  }

  it('gives the skips every upgrade once the rest of the tab is full', () => {
    /* One upgrade a wave from wave 2: 20 to fill the other two and 98 for the skips, so both are full on wave 119. */
    expect(lastFilled(unkillable({ freeUpgrades: { ...tab, otherUtilityLevelsLeft: [10, 10] } }, levels))).toBe(119)
  })

  it('never fills upgrades it is told nothing about, as before', () => {
    expect(lastFilled(unkillable({ freeUpgrades: tab }, levels))).toBeGreaterThan(150)
  })
})

describe('ranking an upgrade its runs already hold at the ceiling', () => {
  /* Health 100 short with a free level a wave: full on wave 101, in runs that die near wave 700. */
  const base = survivalTestState({ freeUpgrades: { defenseChance: 1, utilityChance: 0, otherDefenseTargets: 0, otherUtilityTargets: 0 }, packageAfterBoss: false, waveSkipChance: 0 }, { ...DEFENSE_FULL, Health: 5900 })
  const state: SurvivalState = {
    ...base,
    bonuses: { ...base.bonuses, healthMultiplier: 1e-3, healthRegenMultiplier: 1e-3, defenseAbsoluteMultiplier: 1e-3, defensePercentAdd: -0.5 },
  }
  const ranking = rankSurvivalUpgrades({ state, mode: 'afk', seeds: 30, candidates: [{ stat: 'Health', toLevel: 6000 }, { stat: 'Max Recovery', toLevel: 60 }] })
  const row = (stat: string) => ranking.ranked.find(entry => entry.stat === stat)!

  it('credits no waves to workshop levels the run would have reached anyway', () => {
    expect(ranking.baseline.median).toBeGreaterThan(500)
    expect(row('Health').meanWavesGained).toBe(0)
    expect(row('Health').medianWavesGained).toBe(0)
  })

  it('says on the row that the upgrade is at its ceiling before the run ends, and when', () => {
    expect(row('Health').inRunCeiling).toEqual({ level: 6000, reachedByWave: 101, shareOfRuns: 1 })
  })

  it('says nothing on a row whose upgrade never gets there', () => {
    expect(row('Max Recovery').inRunCeiling).toBeUndefined()
  })
})

describe('the summary of a ceiling over a set of runs', () => {
  it('is the share of runs that got there and the median wave they did', () => {
    const runs = [{ ceilingWaves: { Health: 900 } }, { ceilingWaves: { Health: 1100 } }, { ceilingWaves: { Health: 1000 } }, {}]
    expect(summarizeSurvivalCeiling(runs, 'Health', 6000)).toEqual({ level: 6000, reachedByWave: 1000, shareOfRuns: 0.75 })
    expect(summarizeSurvivalCeiling(runs, 'Health Regen', 6000)).toBeNull()
  })
})
