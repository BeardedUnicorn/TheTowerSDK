import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  ENEMY_MELEE_REACH,
  ENEMY_RANGED_STOP_RADIUS,
  ENEMY_SPAWN_RADIUS,
  ENEMY_SPEED_FACTOR,
  enemyTravelSeconds,
  expectedEnemyAttacks,
} from '../../src/mechanics/survival/enemy-timeline'
import { ENEMY_HEAT_UP_MULTIPLIER_PER_HIT } from '../../src/mechanics/enemies/overcharge-hit-scaling'
import { RAY_ATTACK_PROFILE } from '../../src/mechanics/enemies/ray-attack'
import { SURVIVAL_MELEE_HEAT_UP_PER_HIT } from '../../src/mechanics/survival/constants'
import { enemySpeedWaveMult } from '../../src/mechanics/waves/info-panel-stats'

/*
 * How an enemy walks to the tower and attacks it, against game data v30.0.2
 * (facts/v30.0.2/enemy-combat.json, with the base speeds of enemy-scaling.json).
 */
const read = (name: string) => JSON.parse(readFileSync(new URL(`../../facts/v30.0.2/${name}.json`, import.meta.url), 'utf8'))
const facts = read('enemy-combat') as {
  gameVersion: string
  spawn: { radius: number }
  speedFactor: number
  stops: { meleeReach: number, rangedRadius: number }
  sizes: Record<string, number>
  attacks: Record<string, { firstSeconds: number, everySeconds: number }>
  heatUpPerHit: number
}
const MELEE = { basic: 'Basic', tank: 'Tank', protector: 'Protector', boss: 'Boss', scatter: 'Scatter' } as const
/* An enemy this long-lived lands one attack per wait, so a difference of lifetimes counts them. */
const LONG = 1e7

describe('an enemy\'s walk and attacks, as game data v30.0.2 has them', () => {
  it('has the game\'s distances, speed factor and melee heat-up', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(ENEMY_SPAWN_RADIUS).toBe(facts.spawn.radius)
    expect(ENEMY_SPEED_FACTOR).toBe(facts.speedFactor)
    expect(ENEMY_MELEE_REACH).toBe(facts.stops.meleeReach)
    expect(ENEMY_RANGED_STOP_RADIUS).toBe(facts.stops.rangedRadius)
    expect(1 + SURVIVAL_MELEE_HEAT_UP_PER_HIT).toBeCloseTo(facts.heatUpPerHit, 10)
    expect(ENEMY_HEAT_UP_MULTIPLIER_PER_HIT).toBe(facts.heatUpPerHit)
  })

  it('walks each kind from the spawn ring to its edge reaching the tower', () => {
    const speeds = { Basic: 1, Tank: 0.6, Protector: 0.4, Boss: 0.4, Scatter: 0.6 }
    for (const [kind, type] of Object.entries(MELEE)) {
      for (const [tier, wave] of [[1, 1], [7, 2000], [20, 500]] as const) {
        const distance = facts.spawn.radius - facts.stops.meleeReach - facts.sizes[type]! / 2
        expect(enemyTravelSeconds({ kind: kind as keyof typeof MELEE, tier, wave }), `${kind} tier ${tier} wave ${wave}`)
          .toBeCloseTo(distance / (facts.speedFactor * speeds[type] * enemySpeedWaveMult(wave, tier)), 4)
      }
    }
  })

  it('waits the game\'s time between attacks, and less under Enemy Attack Speed', () => {
    for (const [kind, key] of [['basic', 'Melee'], ['fast', 'Melee'], ['boss', 'Melee'], ['ranged', 'Ranged'], ['ray', 'Ray']] as const) {
      const every = facts.attacks[key]!.everySeconds
      const enemy = { kind, tier: 1, wave: 1, lifeSeconds: LONG }
      expect(LONG / expectedEnemyAttacks(enemy), kind).toBeCloseTo(every, 3)
      expect(LONG / expectedEnemyAttacks({ ...enemy, attackSpeedPercent: 25 }), `${kind} at 25%`).toBeCloseTo(every / 1.25, 3)
    }
    expect(RAY_ATTACK_PROFILE).toEqual({ firstDelaySeconds: facts.attacks.Ray!.firstSeconds, periodSeconds: facts.attacks.Ray!.everySeconds })
  })

  it('lands almost nothing when enemies die long before they arrive', () => {
    const basic = { kind: 'basic', tier: 1, wave: 1 } as const
    expect(enemyTravelSeconds(basic)).toBeCloseTo(10.04, 1)
    expect(expectedEnemyAttacks({ ...basic, lifeSeconds: 0.5 })).toBeLessThan(1e-8)
    expect(expectedEnemyAttacks({ ...basic, lifeSeconds: 0 })).toBe(0)
  })
})
