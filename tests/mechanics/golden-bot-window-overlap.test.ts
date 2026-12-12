import { describe, expect, it } from 'vitest'

import { recoveryPackagesPerWave } from '../../src/mechanics/effective-paths/generics'
import { galaxyCompressorSecondsPerPackage, goldenBotWindowOverlap } from '../../src/mechanics/uptime/bot-sync'

/**
 * Golden Bot against an ultimate weapon's window. Each cycle is active for its duration from every
 * activation, one cooldown apart (wiki "Ultimate Weapons", "Golden Bot"); the weapon first fires
 * one cooldown into the run. The cases are laid out by hand:
 *
 *   weapon 100 s cooldown, 40 s window: active [100, 140), [200, 240), ...
 *   bot     50 s cooldown, 20 s window
 *     first at   0: [0, 20), [50, 70), [100, 120), [150, 170) ... covers [100, 120) = 20 of 40 = 0.5
 *     first at  80: [80, 100), [130, 150) ...                      covers [130, 140) = 10 of 40 = 0.25
 */
const BASE = { weaponCooldownSeconds: 100, weaponDurationSeconds: 40, botCooldownSeconds: 50, botDurationSeconds: 20 }

describe('Golden Bot over an ultimate weapon\'s window', () => {
  it('measures the share at a given phase, as laid out by hand', () => {
    expect(goldenBotWindowOverlap({ ...BASE, botFirstActivationSeconds: 0 })!.withoutCompressor.atPhase).toBeCloseTo(0.5, 9)
    expect(goldenBotWindowOverlap({ ...BASE, botFirstActivationSeconds: 80 })!.withoutCompressor.atPhase).toBeCloseTo(0.25, 9)
  })

  it('reports the range over phases, whose mean is the bot\'s own uptime', () => {
    const overlap = goldenBotWindowOverlap(BASE)!
    expect(overlap.botUptime).toBe(0.4)
    expect(overlap.withoutCompressor.atPhase).toBeNull()
    const { min, mean, max } = overlap.withoutCompressor.acrossPhases
    expect(min).toBeCloseTo(0.25, 6)
    expect(max).toBeCloseTo(0.5, 6)
    expect(mean).toBeCloseTo(0.4, 3)
  })

  it('lines up for good when the cooldowns are equal, and misses for good when out of phase', () => {
    const equal = { ...BASE, botCooldownSeconds: 100 }
    expect(goldenBotWindowOverlap({ ...equal, botFirstActivationSeconds: 100 })!.withoutCompressor.atPhase).toBeCloseTo(0.5, 9)
    expect(goldenBotWindowOverlap({ ...equal, botFirstActivationSeconds: 50 })!.withoutCompressor.atPhase).toBe(0)
  })

  it('shortens only the weapon\'s cycle with Galaxy Compressor, and the two drift apart', () => {
    // 20 s a package, half a package a 31 s wave: the timer runs 1 + 20 x 0.5 / 31 = 41/31 as fast,
    // a 75.6 s cycle that is no multiple of the bot's 50 s.
    const overlap = goldenBotWindowOverlap({ ...BASE, galaxyCompressorRarity: 'Ancestral', packageChance: 0.5, waveSeconds: 31 })!
    expect(overlap.secondsPerPackage).toBe(20)
    expect(overlap.withCompressor!.weaponCycleSeconds).toBeCloseTo(3100 / 41, 9)
    expect(overlap.withoutCompressor.weaponCycleSeconds).toBe(100)
    const { min, max } = overlap.withCompressor!.acrossPhases
    expect(max - min).toBeLessThan(0.05)
    expect(min).toBeGreaterThan(0.35)
  })

  it('leaves Galaxy Compressor out when no rarity is given', () => {
    expect(goldenBotWindowOverlap({ ...BASE, packageChance: 0.8 })!.withCompressor).toBeNull()
  })

  it('refuses a cooldown that is not positive or a rarity the module lacks', () => {
    expect(goldenBotWindowOverlap({ ...BASE, botCooldownSeconds: 0 })).toBeNull()
    expect(goldenBotWindowOverlap({ ...BASE, weaponDurationSeconds: -1 })).toBeNull()
    expect(goldenBotWindowOverlap({ ...BASE, galaxyCompressorRarity: 'Rare' })).toBeNull()
  })
})

describe('the pieces it stands on', () => {
  it('reads Galaxy Compressor\'s seconds per package as the wiki lists them', () => {
    // wiki "Epic Module Unique Effect", Generators: 10, 13, 17, 20.
    expect(['Epic', 'Legendary', 'Mythic', 'Ancestral 5'].map(galaxyCompressorSecondsPerPackage)).toEqual([10, 13, 17, 20])
  })

  it('counts Package After Boss as a certain package on each boss wave', () => {
    expect(recoveryPackagesPerWave({ chance: 0.5, afterBoss: false, bossWaveInterval: 10 })).toBe(0.5)
    expect(recoveryPackagesPerWave({ chance: 0.5, afterBoss: true, bossWaveInterval: 10 })).toBeCloseTo(0.55, 12)
  })
})
