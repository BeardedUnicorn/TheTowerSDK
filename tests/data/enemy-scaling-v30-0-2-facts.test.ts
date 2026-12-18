import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  computeWaveBaseDamage,
  computeWaveBaseHealthRaw,
  tierCoinMultiplier,
  tierDifficultyMultiplier,
} from '../../src/mechanics/waves/base-scaling'

/*
 * Wave base scaling against game data v30.0.2 (facts/v30.0.2/enemy-scaling.json): each tier's difficulty and coin
 * multiplier, and the wave base health and attack of all 24 tiers at 640 waves from 1 to 100000 (null where the
 * game's double overflows, from wave 78000).
 *
 * Tolerances: the scaler's coefficients are single-precision fits, so health sits within 2e-6 of the game; the
 * SDK floors attack where the game keeps the fraction, so attack is compared with the game's value floored, to a
 * unit (the game builds it in single precision too). Tiers 13-21's multipliers are stored in single precision.
 */
interface FactTier { difficultyMultiplier: number, coinMultiplier: number, health: (number | null)[], attack: (number | null)[] }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/enemy-scaling.json', import.meta.url), 'utf8')) as
  { gameVersion: string, waves: number[], tiers: Record<string, FactTier>, newPlayerHealthTier1: number[] }

const near = (a: number, b: number, rel: number) => Math.abs(a - b) <= rel * Math.abs(b)

describe('wave base scaling, as game data v30.0.2 has it', () => {
  it('reads facts for the right build, with 24 tiers', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(Object.keys(facts.tiers)).toEqual(Array.from({ length: 24 }, (_, i) => String(i + 1)))
  })

  it('gives every tier the game\'s difficulty and coin multiplier', () => {
    for (const [tier, row] of Object.entries(facts.tiers)) {
      expect(near(tierDifficultyMultiplier(Number(tier)), row.difficultyMultiplier, 1e-7), `tier ${tier}`).toBe(true)
      expect(near(tierCoinMultiplier(Number(tier)), row.coinMultiplier, 1e-7), `tier ${tier}`).toBe(true)
    }
  })

  it.each(Object.keys(facts.tiers))('tier %s: health and attack at every wave', tier => {
    const row = facts.tiers[tier]!
    const problems: string[] = []
    facts.waves.forEach((wave, i) => {
      const health = row.health[i]
      const attack = row.attack[i]
      if (health !== null) {
        const sdk = computeWaveBaseHealthRaw({ tier: Number(tier), wave } as never)
        if (!near(sdk, health, 2e-6)) problems.push(`wave ${wave} health ${sdk} vs ${health}`)
      }
      if (attack !== null) {
        const sdk = computeWaveBaseDamage({ tier: Number(tier), wave } as never)
        if (Math.abs(sdk - Math.floor(attack)) > Math.max(1, 2e-5 * attack)) problems.push(`wave ${wave} attack ${sdk} vs ${attack}`)
      }
    })
    expect(problems).toEqual([])
  })
})
