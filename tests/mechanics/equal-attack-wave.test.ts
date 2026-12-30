import { describe, expect, it } from 'vitest'
import { equalAttackWave, getBasicEnemyWaveStats } from '../../src/mechanics'

describe('the wave on another tier where enemies hit as hard', () => {
  it.each([100, 1000, 2500, 4700])('is wave %i again on the same tier', (wave) => {
    expect(equalAttackWave({ fromTier: 7, fromWave: wave, toTier: 7 })).toBe(wave)
    expect(equalAttackWave({ fromTier: 7, fromWave: wave, toTier: 7, fromAttackSkipShare: 0.25 })).toBe(wave)
  })

  it('names a wave whose enemies do hit as hard', () => {
    for (const toTier of [5, 6, 8, 10]) {
      const wave = equalAttackWave({ fromTier: 7, fromWave: 3000, toTier })!
      const target = getBasicEnemyWaveStats(7, 3000).damage
      // The nearest whole wave: the one before is weaker and the one after stronger.
      expect(getBasicEnemyWaveStats(toTier, wave - 1).damage).toBeLessThan(target)
      expect(getBasicEnemyWaveStats(toTier, wave + 1).damage).toBeGreaterThan(target)
    }
  })

  it('is a later wave on a lower tier, an earlier one on a higher tier, and goes there and back', () => {
    const lower = equalAttackWave({ fromTier: 7, fromWave: 3000, toTier: 6 })!
    const higher = equalAttackWave({ fromTier: 7, fromWave: 3000, toTier: 8 })!
    expect(lower).toBeGreaterThan(3000)
    expect(higher).toBeLessThan(3000)
    // Not to the wave: enemy attack jumps about 10% at tier 6 wave 3,600, so sixteen tier-7 waves share that one.
    const back = equalAttackWave({ fromTier: 6, fromWave: lower, toTier: 7 })!
    expect(Math.abs(back / 3000 - 1)).toBeLessThan(0.01)
  })

  it('counts skipped level-ups: the same enemies come later with more of them', () => {
    // 3,000 waves at half the levels is level 1,500, which half the skips would reach at 2,000.
    expect(equalAttackWave({ fromTier: 7, fromWave: 3000, toTier: 7, fromAttackSkipShare: 0.5, toAttackSkipShare: 0.25 })).toBe(2000)
  })

  /*
   * A known miss, pinned rather than fixed: from a deep tier-7 farm it names a tier-12 wave earlier
   * than such an account can reach, more so when tier 12's conditions cut the skips. These are the
   * function's own answers for made-up input, not anybody's runs. If a change moves them, find out
   * whether it made the guess better before changing the numbers.
   */
  it('still gives its too-early guess for tier 12', () => {
    expect(equalAttackWave({ fromTier: 7, fromWave: 4000, toTier: 12, fromAttackSkipShare: 0.2 })).toBe(474)
    expect(equalAttackWave({ fromTier: 7, fromWave: 4000, toTier: 12, fromAttackSkipShare: 0.2, toAttackSkipShare: 0.05 })).toBe(399)
  })

  it.each([
    { fromTier: 0 }, { toTier: 99 }, { toTier: 6.5 }, { fromWave: 0 }, { fromWave: Number.NaN }, { fromAttackSkipShare: 1 }, { toAttackSkipShare: -0.1 },
    { fromTier: 1, fromWave: 1, toTier: 20 },
  ])('has no answer for %o', (bad) => {
    expect(equalAttackWave({ fromTier: 7, fromWave: 3000, toTier: 8, ...bad })).toBeNull()
  })
})
