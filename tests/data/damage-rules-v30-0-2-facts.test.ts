import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { tournamentConditionLevelAt } from '../../src/mechanics/battle-conditions/tournament-heat-bc'
import { computeDamageReductionResult, damageAfterDomeAndBastion, DEFENSE_PERCENT_MAX } from '../../src/mechanics/combat/damage-reduction'
import { accelerationAugmentRendMultiplier } from '../../src/mechanics/combat/rend-armor'
import { THORNS_BOSS_MULTIPLIER, THORNS_PROTECTOR_BASE_PENALTY_PERCENT, thornsHitsToKill, thornsProtectorMultiplier } from '../../src/mechanics/combat/thorns'
import { diminishedLevelReductions } from '../../src/mechanics/enemies/level-reduction-curve'
import { VAMPIRE_DRAIN_MAX_TOWER_HEALTH_FRACTION_PER_SECOND } from '../../src/mechanics/enemies/vampire-beam'
import { computeEnemyWavePanel } from '../../src/mechanics/enemies/wave-panel'
import { DEATH_WAVE_HEALTH_BONUS_PER_KILL, SURVIVAL_VAMPIRE_DRAIN_PER_SECOND } from '../../src/mechanics/survival/constants'
import { enemySpeedConditionMult, waveInfoEnemySpeed } from '../../src/mechanics/waves/info-panel-stats'

/* How damage works, against game data v30.0.2 (facts/v30.0.2/damage-rules.json). */
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/damage-rules.json', import.meta.url), 'utf8')) as {
  gameVersion: string
  reductionOrder: string[]
  caps: { defensePercent: number }
  thorns: { bossFactor: number, protectorPenaltyPercent: number }
  thornsHitsToKill: { Basic: Record<string, number>, Boss: Record<string, number> }
  vampire: { everySeconds: number, maxHealthShare: number }
  deathWaveHealth: { perKill: number }
  bossUltimateHealthPercentPerLevel: number
  enemySpeedPercentPerLevel: number
  levelReductions: { samples: Record<string, number> }
}

describe('damage, as game data v30.0.2 has it', () => {
  it('takes The Dome and Bastion first and Defense Absolute last', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(facts.reductionOrder.slice(0, 2)).toEqual(['The Dome', 'Bastion mastery'])
    expect(facts.reductionOrder.slice(-2)).toEqual(['Defense %', 'Defense Absolute'])
    expect(DEFENSE_PERCENT_MAX).toBe(facts.caps.defensePercent)
    const first = damageAfterDomeAndBastion(1000, { domeBlockPercent: 35, bastionMasteryPercent: 5 })
    expect(first).toEqual({ damage: expect.closeTo(617.5, 9), poolUsed: 0, final: false })
    expect(computeDamageReductionResult({ rawDamage: first.damage, defenseRel: 40, chronoDamageReductionMult: 0.9, flameBotDamageMult: 0.75, defenseAbsolute: 25 }))
      .toBeCloseTo(617.5 * 0.6 * 0.9 * 0.75 - 25, 9)
  })

  it('lets Bastion\'s pool take the hit in place of every other reduction', () => {
    expect(damageAfterDomeAndBastion(1000, { bastionPool: 600 })).toEqual({ damage: 400, poolUsed: 600, final: true })
    expect(damageAfterDomeAndBastion(1000, { bastionPool: 2000 })).toEqual({ damage: 0, poolUsed: 1000, final: true })
  })

  it('kills with thorns in the game\'s number of hits', () => {
    for (const [percent, hits] of Object.entries(facts.thornsHitsToKill.Basic)) expect(thornsHitsToKill(Number(percent)), `${percent}%`).toBe(hits)
    for (const [percent, hits] of Object.entries(facts.thornsHitsToKill.Boss)) expect(thornsHitsToKill(Number(percent), true), `${percent}% on a boss`).toBe(hits)
    expect(THORNS_BOSS_MULTIPLIER).toBe(facts.thorns.bossFactor)
    expect(THORNS_PROTECTOR_BASE_PENALTY_PERCENT).toBe(facts.thorns.protectorPenaltyPercent)
    expect(thornsProtectorMultiplier(6)).toBeCloseTo(0.76, 10)
  })

  it('drains and heals at the game\'s rates', () => {
    const perSecond = facts.vampire.maxHealthShare / facts.vampire.everySeconds
    expect(VAMPIRE_DRAIN_MAX_TOWER_HEALTH_FRACTION_PER_SECOND).toBeCloseTo(perSecond, 10)
    expect(SURVIVAL_VAMPIRE_DRAIN_PER_SECOND).toBeCloseTo(perSecond, 10)
    expect(DEATH_WAVE_HEALTH_BONUS_PER_KILL).toBe(facts.deathWaveHealth.perKill)
  })

  it('speeds enemies up under Enemy Speed, to the same cap', () => {
    const speed = (wave: number, level: number) => waveInfoEnemySpeed({
      tier: 5, wave, enemyType: 'Basic', battleConditions: [{ name: 'Enemy Speed', enabled: true, level }],
    })
    expect(enemySpeedConditionMult({ battleConditions: [{ name: 'Enemy Speed', enabled: true, level: 10 }] }))
      .toBeCloseTo(1 + 10 * facts.enemySpeedPercentPerLevel / 100, 6)
    expect(speed(1000, 10) / speed(1000, 0)).toBeCloseTo(1.2, 5)
    expect(speed(1000, 100_000)).toBe(12)
    /* The specific lab takes its share of the level off. */
    expect(enemySpeedConditionMult({
      battleConditions: [{ name: 'Enemy Speed', enabled: true, level: 10 }], bcLabLevels: { enemy_speed: 10 }, labBenefitIncreaseAtLevel: () => 0.1,
    })).toBeCloseTo(1.18, 6)
  })

  it('adds Boss\'s Ultimate to a boss\'s spawn health and leaves the panel\'s figure alone', () => {
    const boss = (enabled: boolean) => computeEnemyWavePanel({
      tier: 11, wave: 1000, enemyTypes: ['Boss'],
      modifiers: { tournament: true, league: 'Legend', battleConditions: [{ name: "Boss's Ultimate", enabled, level: 0 }] },
    } as Parameters<typeof computeEnemyWavePanel>[0]).rows[0]!
    const level = tournamentConditionLevelAt('Legend', "Boss's Ultimate", 1000)
    expect(level).toBe(100)
    expect(boss(true).adjustedHp).toBe(boss(false).adjustedHp)
    expect(boss(false).spawnHp).toBe(boss(false).adjustedHp)
    expect(boss(true).spawnHp / boss(true).adjustedHp).toBeCloseTo(1 + level * facts.bossUltimateHealthPercentPerLevel / 100, 9)
  })

  it('counts level reductions on the game\'s curve', () => {
    for (const [raw, counted] of Object.entries(facts.levelReductions.samples)) expect(diminishedLevelReductions(Number(raw)), raw).toBe(counted)
  })

  it('compounds Acceleration Augment with each Rend Armor hit', () => {
    expect(accelerationAugmentRendMultiplier(2, 0.00125, 100)).toBeCloseTo(2.25, 10)
    expect(accelerationAugmentRendMultiplier(2, 0.00125, 0)).toBe(2)
  })
})
