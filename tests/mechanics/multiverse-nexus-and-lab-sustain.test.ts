import { describe, expect, it } from 'vitest'

import { labSustainCoinsPerDay } from '../../src/mechanics/labs/sustain'
import { multiverseNexusOffsetSeconds, multiverseNexusSync } from '../../src/mechanics/uptime/nexus'

/**
 * Multiverse Nexus, against the wiki's table ("Epic Module Unique Effect", Cores): the three fire
 * together on the average of their cooldowns plus 20, 10, 1 or -10 seconds by rarity.
 */
describe('Multiverse Nexus', () => {
  it('reads the offset for each rarity from the module catalog', () => {
    expect(multiverseNexusOffsetSeconds('Epic')).toBe(20)
    expect(multiverseNexusOffsetSeconds('Legendary')).toBe(10)
    expect(multiverseNexusOffsetSeconds('Mythic')).toBe(1)
    expect(multiverseNexusOffsetSeconds('Ancestral')).toBe(-10)
    expect(multiverseNexusOffsetSeconds('Ancestral 3')).toBe(-10)
    expect(multiverseNexusOffsetSeconds('Rare')).toBeNull()
  })

  it('averages the cooldowns, adds the offset, and sets each window against it', () => {
    const sync = multiverseNexusSync({
      goldenTower: { cooldownSeconds: 100, durationSeconds: 60 },
      blackHole: { cooldownSeconds: 50, durationSeconds: 57 },
      deathWave: { cooldownSeconds: 50 },
      rarity: 'Ancestral',
    })!
    // (100 + 50 + 50) / 3 - 10 = 56.67, to 57.
    expect(sync.sharedCooldownSeconds).toBe(57)
    expect(sync.goldenTower!.uptime).toBe(1) // 60 s on a 57 s cooldown, capped at all the time
    expect(sync.goldenTower!.perma).toBe(true)
    expect(sync.blackHole!.perma).toBe(true)
    expect(sync.deathWave!.uptime).toBeNull()
  })

  it('rounds a half to the even second', () => {
    const twoWeapons = (blackHole: number) => multiverseNexusSync({
      goldenTower: { cooldownSeconds: 100 },
      blackHole: { cooldownSeconds: blackHole },
      rarity: 'Legendary',
    })!.sharedCooldownSeconds
    expect(twoWeapons(51)).toBe(86) // 75.5 + 10 = 85.5
    expect(twoWeapons(49)).toBe(84) // 74.5 + 10 = 84.5
  })

  it('averages over the unlocked weapons only', () => {
    const sync = multiverseNexusSync({
      goldenTower: { cooldownSeconds: 120, durationSeconds: 40 },
      blackHole: { cooldownSeconds: 80, durationSeconds: 40 },
      rarity: 'Mythic',
    })!
    expect(sync.sharedCooldownSeconds).toBe(101)
    expect(sync.goldenTower!.uptime).toBeCloseTo(40 / 101, 12)
    expect(sync.goldenTower!.perma).toBe(false)
  })

  it('refuses rather than guessing an offset or a weapon', () => {
    expect(multiverseNexusSync({ goldenTower: { cooldownSeconds: 100 } })).toBeNull()
    expect(multiverseNexusSync({ rarity: 'Epic' })).toBeNull()
    expect(multiverseNexusSync({ goldenTower: { cooldownSeconds: 100 }, offsetSeconds: 0 })).toBeNull()
    expect(multiverseNexusSync({ goldenTower: { cooldownSeconds: 0 }, rarity: 'Epic' })).toBeNull()
    expect(multiverseNexusSync({ goldenTower: { cooldownSeconds: 100 }, offsetSeconds: 5 })!.sharedCooldownSeconds).toBe(105)
  })
})

/**
 * Lab sustain, against the wiki's Waves Required table ("Perk Labs/Waves Required"): level 1 is
 * 100K coins and 1 h 39 m, level 2 is 220K and 5 h 1 m.
 */
describe('coins a day to keep labs running', () => {
  it('spends a level\'s coins over its research days', () => {
    const sustain = labSustainCoinsPerDay([{ lab: 'waves_required', fromLevel: 0 }])
    expect(sustain.rows).toHaveLength(1)
    expect(sustain.rows[0].coins).toBe(100_000)
    expect(sustain.rows[0].days).toBeCloseTo(99 / 1440, 12)
    expect(sustain.coinsPerDay).toBeCloseTo(100_000 / (99 / 1440), 6)
  })

  it('averages over a range of levels, and adds labs together', () => {
    const two = labSustainCoinsPerDay([{ lab: 'waves_required', fromLevel: 0, toLevel: 2 }])
    expect(two.rows[0].coins).toBe(320_000)
    expect(two.rows[0].days).toBeCloseTo((99 + 301) / 1440, 12)
    const both = labSustainCoinsPerDay([{ lab: 'waves_required', fromLevel: 0 }, { lab: 'coins_mastery', fromLevel: 0 }])
    expect(both.coinsPerDay).toBeCloseTo(both.rows[0].coinsPerDay + both.rows[1].coinsPerDay, 6)
  })

  it('prices at the discount and speed given', () => {
    const plain = labSustainCoinsPerDay([{ lab: 'coins_mastery', fromLevel: 0 }]).coinsPerDay
    expect(labSustainCoinsPerDay([{ lab: 'coins_mastery', fromLevel: 0 }], { coinDiscountLabLevel: 50 }).coinsPerDay).toBeLessThan(plain)
    expect(labSustainCoinsPerDay([{ lab: 'coins_mastery', fromLevel: 0 }], { labSpeedLabLevel: 50 }).coinsPerDay).toBeGreaterThan(plain)
  })

  it('reports what it cannot price, and more labs than slots', () => {
    const sustain = labSustainCoinsPerDay([{ lab: 'no_such_lab', fromLevel: 0 }, { lab: 'waves_required', fromLevel: 500 }])
    expect(sustain.rows).toEqual([])
    expect(sustain.coinsPerDay).toBe(0)
    expect(sustain.notPriced.map(entry => entry.lab)).toEqual(['no_such_lab', 'waves_required'])
    const six = ['coins_mastery', 'cash_mastery', 'cells_mastery', 'damage_mastery', 'health_mastery', 'range_mastery']
    expect(labSustainCoinsPerDay(six.map(lab => ({ lab, fromLevel: 0 }))).warnings).toHaveLength(1)
  })
})
