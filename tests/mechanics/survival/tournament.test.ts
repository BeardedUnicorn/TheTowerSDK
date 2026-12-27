/**
 * The survival model in a tournament: the league's enemies, its conditions, the wave speed-up and
 * the saves that end it.
 *
 * What the game showed is asserted against readings of the game, and enemy strength against
 * `facts/v30.0.2/tournament-waves.json`, never against the functions under test.
 */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import facts from '../../../facts/v30.0.2/tournament-waves.json'
import { TOURNAMENT_LEAGUE_LIST, TOURNAMENT_LEAGUE_TIER_BASES } from '../../../src/data/tournaments/data'
import { UnityRandom } from '../../../src/mechanics/primitives/unity-random'
import {
  drawTournamentConditions,
  fitTournamentCalibration,
  nextTournamentWave,
  simulateSurvivalRun,
  simulateSurvivalRunOnce,
  simulateSurvivalRunOutcomes,
  SURVIVAL_DEFAULT_CALIBRATION,
  survivalEnemyBaseAtLevel,
  survivalIsBossWave,
  tournamentLevelSkipChance,
  tournamentRandomConditionPool,
  tournamentSprintEndWave,
  tournamentWaveEffects,
} from '../../../src/mechanics/survival'
import type { SurvivalState, SurvivalTournamentContext } from '../../../src/mechanics/survival'
import { survivalTestState } from '../../helpers/survival-state'

const calibration = { ...SURVIVAL_DEFAULT_CALIBRATION, referenceRatio: 1e6 }

function cup(context: Partial<SurvivalTournamentContext> = {}, over: Partial<SurvivalState> = {}): SurvivalState {
  const league = context.league ?? 'Gold'
  return {
    ...survivalTestState(),
    ...over,
    tier: TOURNAMENT_LEAGUE_TIER_BASES[league],
    waveSkipChance: 0,
    tournament: { league, conditions: [], ...context },
  }
}

describe('enemy strength', () => {
  it.each(TOURNAMENT_LEAGUE_LIST)('is the game\'s own in %s, up to wave 1000', (league) => {
    const row = facts.leagues[league]
    for (const wave of [1, 100, 640, 1000]) {
      const at = facts.waves.indexOf(wave)
      const enemy = survivalEnemyBaseAtLevel(row.tier, wave, league)
      /* The SDK cuts to whole numbers, which is most of a unit at wave 1 and nothing later. */
      for (const [got, want] of [[enemy.hp, row.health[at]!], [enemy.damage, row.attack[at]!]] as const) {
        expect(Math.abs(got - want)).toBeLessThan(Math.max(1, want * 0.002))
      }
    }
  })

  it('does not leak into the tier the league is played on', () => {
    const league = survivalEnemyBaseAtLevel(8, 1000, 'Platinum').hp
    expect(survivalEnemyBaseAtLevel(8, 1000).hp).toBeLessThan(league / 10)
    expect(survivalEnemyBaseAtLevel(8, 1000, 'Platinum').hp).toBe(league)
  })

  it('brings a boss every 8 waves in Gold and every 7 in Platinum', () => {
    const bosses = (league: 'Gold' | 'Platinum') =>
      Array.from({ length: 56 }, (_, i) => i + 1).filter(wave => survivalIsBossWave(5, wave, league))
    expect(bosses('Gold')).toEqual([8, 16, 24, 32, 40, 48, 56])
    expect(bosses('Platinum')).toEqual([7, 14, 21, 28, 35, 42, 49, 56])
  })
})

describe('Enemy Level Skip in a tournament', () => {
  /* [league, wave, workshop level, percent the game showed], read off the upgrade in five battles. */
  const READ = [
    ['Gold', 1, 40, 1.85], ['Gold', 1, 39, 1.80], ['Gold', 130, 59, 1.70], ['Gold', 180, 67, 1.06],
    ['Gold', 430, 113, 0.13], ['Gold', 430, 102, 0], ['Gold', 130, 74, 2.38], ['Gold', 180, 73, 1.33],
    ['Gold', 380, 112, 1.09], ['Gold', 430, 117, 0.31], ['Gold', 530, 136, 0.17], ['Gold', 530, 128, 0],
    ['Platinum', 1, 40, 1.54], ['Platinum', 1, 39, 1.50], ['Platinum', 60, 50, 0.91], ['Platinum', 60, 47, 0.80],
    ['Platinum', 120, 58, 0.21], ['Platinum', 170, 66, 0.51], ['Platinum', 320, 88, 0], ['Platinum', 460, 117, 0],
  ] as const

  it.each(READ)('%s wave %i, level %i reads %s percent', (league, wave, level, percent) => {
    const chance = 0.0005 * (level + 1)
    expect(Math.abs(tournamentLevelSkipChance({ chance, league, wave }) * 100 - percent)).toBeLessThan(0.0051)
  })
})

describe('conditions', () => {
  it('takes Enemy Attack Speed 70 as 350% faster and More Enemies 70 as 70% more, as the game words them', () => {
    const effects = tournamentWaveEffects({ league: 'Platinum' }, ['Enemy Attack Speed', 'More Enemies'], 600)
    expect(effects.attackRateMultiplier).toBeCloseTo(4.5, 10)
    expect(effects.enemyCountMultiplier).toBeCloseTo(1.7, 10)
    expect(effects.bossHealthMultiplier).toBe(1)
  })

  it('is weakened by the reduction lab, 2% a level', () => {
    const at = (conditionReductionLabLevel: number) =>
      tournamentWaveEffects({ league: 'Platinum', conditionReductionLabLevel }, ['More Enemies'], 600).enemyCountMultiplier
    expect(at(10)).toBeCloseTo(1.56, 10)
  })

  it('draws as many as the league has, without repeats', () => {
    for (const [league, count] of [['Silver', 1], ['Gold', 2], ['Platinum', 4], ['Mythic', 7]] as const) {
      for (let seed = 1; seed <= 20; seed += 1) {
        const drawn = drawTournamentConditions(league, UnityRandom.fromSeed(seed))
        expect(new Set(drawn).size).toBe(count)
      }
    }
    expect(drawTournamentConditions('Copper', UnityRandom.fromSeed(1))).toEqual([])
    expect(tournamentRandomConditionPool('Platinum')).not.toContain('Death Defy Down')
  })

  it('never helps the tower', () => {
    const median = (conditions: string[]) => simulateSurvivalRun({ state: cup({ conditions }), calibration, seeds: 40 }).deathWave.median
    const none = median([])
    for (const name of ['More Enemies', 'Enemy Attack Speed', "Boss's Ultimate", 'Death Defy Down']) {
      expect(median([name])).toBeLessThanOrEqual(none)
    }
    expect(median(['Enemy Attack Speed'])).toBeLessThan(none)
  })
})

describe('the wave speed-up', () => {
  it('goes 1, 10, 20 while it lasts and one at a time after', () => {
    expect([1, 10, 20].map(wave => nextTournamentWave(wave, true))).toEqual([10, 20, 30])
    expect(nextTournamentWave(620, false)).toBe(621)
  })

  /* [waves skipped, where the capture saw the speed-up end] for four finished runs. */
  it.each([[827, 920], [899, 1000], [557, 620], [566, 630]])('reads %i skipped waves as ending at %i', (skipped, end) => {
    expect(tournamentSprintEndWave(skipped)).toBe(end)
  })

  it('skips the waves its end wave says it does', () => {
    const run = simulateSurvivalRunOnce({ state: cup({ secondWindSeconds: 25, demonModeSeconds: 240 }), calibration }, 3)
    expect(tournamentSprintEndWave(run.wavesSkipped)).toBe(run.sprintEndWave)
    expect(run.deathWave).toBeGreaterThan(run.sprintEndWave!)
  })

  it('is not in Silver', () => {
    const run = simulateSurvivalRunOnce({ state: cup({ league: 'Silver' }), calibration }, 3)
    expect(run.wavesSkipped).toBe(0)
    expect(run.sprintEndWave).toBeNull()
  })

  it('ends with the run when nothing saves the tower, and each save adds waves', () => {
    const median = (context: Partial<SurvivalTournamentContext>) => {
      const runs = simulateSurvivalRunOutcomes({ state: cup(context), calibration, seeds: 40 })
      return runs.map(run => run.deathWave - run.sprintEndWave!).sort((a, b) => a - b)[20]!
    }
    expect(median({})).toBe(0)
    const secondWind = median({ secondWindSeconds: 25 })
    /* 240 seconds is 7 to 8 waves of 30.5: captures held damage still from wave 622 to 629. */
    expect(median({ secondWindSeconds: 25, demonModeSeconds: 240 })).toBeGreaterThanOrEqual(secondWind + 6)
  })
})

describe('a tournament run', () => {
  it('ends no later in a harder league', () => {
    const medians = (['Gold', 'Platinum', 'Champion', 'Legend'] as const)
      .map(league => simulateSurvivalRun({ state: cup({ league }), calibration, seeds: 40 }).deathWave.median)
    expect(medians).toEqual([...medians].sort((a, b) => b - a))
    expect(new Set(medians).size).toBeGreaterThan(1)
  })

  it('lasts longer with more health and with more damage', () => {
    const base = cup()
    const median = (state: SurvivalState) => simulateSurvivalRun({ state, calibration, seeds: 40 }).deathWave.median
    const stronger = { ...base, bonuses: { ...base.bonuses, healthMultiplier: base.bonuses.healthMultiplier * 5 } }
    expect(median(stronger)).toBeGreaterThan(median(base))
    expect(median({ ...base, effectiveDamage: base.effectiveDamage * 5 })).toBeGreaterThan(median(base))
  })

  it('leaves farming runs exactly as they were before tournaments were modelled', () => {
    const outcomes = simulateSurvivalRunOutcomes({ state: survivalTestState(), seeds: 6, maxWave: 3000 })
    expect(outcomes.every(run => !('sprintEndWave' in run))).toBe(true)
    /* `ceilingWaves` was added to a run's outcome later and is left out, so the hash still says the runs themselves have not moved. */
    const runs = outcomes.map(({ ceilingWaves: _ceilingWaves, ...run }) => run)
    expect(createHash('sha256').update(JSON.stringify(runs)).digest('hex')).toBe('8cb9e99967fecfa4675b6a051ace465be27b9bd61e594a990ce5d54f1c9fd2d0')
  })
})

describe('fitTournamentCalibration', () => {
  /* Runs played with a known curve, so a fit that works has something true to find. */
  const truth = {
    ...SURVIVAL_DEFAULT_CALIBRATION,
    curves: {
      melee: { logHits: -2, exponent: 0.8 }, ranged: { logHits: -2, exponent: 0.8 }, bossElite: { logHits: -1, exponent: 0.8 },
    },
    referenceRatio: 1e6,
  }
  const runs = [1, 4, 16, 60].map((factor, i) => {
    const base = cup({ league: i % 2 === 0 ? 'Gold' : 'Platinum' })
    const state = { ...base, bonuses: { ...base.bonuses, healthMultiplier: base.bonuses.healthMultiplier * factor } }
    const wave = simulateSurvivalRun({ state, calibration: truth, seeds: 60 }).deathWave.median
    return { runDate: `run ${i}`, group: `day ${i}`, wave, damageTaken: 0, packageHeal: 0, packages: 0, state }
  })

  it('finds runs made by a known curve again, each from a fit that did not see it', () => {
    const fit = fitTournamentCalibration(runs)!
    expect(fit.perRun).toHaveLength(4)
    expect(fit.heldOutError).toBeLessThan(0.08)
  })

  it('predicts a build far past every run it saw, whatever the dice', () => {
    /* Health and damage raised apart, as an account does: four runs that only differ in health pin no curve. */
    const more = [[1, 1], [3, 1], [3, 8], [10, 8], [10, 60], [30, 60], [30, 400], [90, 400]].map(([health, damage], i) => {
      const base = cup({ league: i % 2 === 0 ? 'Gold' : 'Platinum' })
      const state = {
        ...base,
        effectiveDamage: base.effectiveDamage * damage!,
        bonuses: { ...base.bonuses, healthMultiplier: base.bonuses.healthMultiplier * health! },
      }
      const wave = simulateSurvivalRun({ state, calibration: truth, seeds: 60 }).deathWave.median
      return { runDate: `run ${i}`, group: `day ${i}`, wave, damageTaken: 0, packageHeal: 0, packages: 0, state }
    })
    const base = cup({ league: 'Platinum' })
    const far = {
      ...base,
      effectiveDamage: base.effectiveDamage * 8000,
      bonuses: { ...base.bonuses, healthMultiplier: base.bonuses.healthMultiplier * 900 },
    }
    const wave = (calibration: typeof truth) => simulateSurvivalRun({ state: far, calibration, seeds: 100 }).deathWave.median
    /* Ten times the health and twenty times the damage of the strongest run fitted. */
    for (const baseSeed of [1, 2, 3]) {
      const { calibration } = fitTournamentCalibration(more, { baseSeed, skipPlausible: true })!
      expect(Math.abs(wave(calibration as typeof truth) / wave(truth) - 1)).toBeLessThan(0.05)
    }
  /* Three fits of eight runs: beside the rest of `pnpm verify` it has passed the default five seconds. */
  }, 30_000)

  it('gives no held-out error for a single tournament, and nothing at all without runs', () => {
    expect(fitTournamentCalibration(runs.slice(0, 1))!.heldOutError).toBeNull()
    expect(fitTournamentCalibration([])).toBeNull()
  })
})
