import { describe, expect, it } from 'vitest'

import { compareGoldenTowerDurationAndCombo } from '../../src/mechanics/uw-stones/golden-combo-choice'
import { cheapestPermaStonePath } from '../../src/mechanics/uw-stones/perma'

/**
 * Poison Swamp's ladders as the wiki prints them ("Poison Swamp/Basic Upgrades"): duration 30 s
 * plus 5 a level, cooldown 125 s less 5 a level, and the stones each level costs. Perma from
 * nothing needs duration levels plus cooldown levels to reach 19; the cheapest split, summed by
 * hand from these columns, is 8 duration levels (690 stones) and 11 cooldown levels (1,078).
 */
const PS_DURATION_STONES = [10, 20, 35, 55, 100, 120, 150, 200, 260, 330, 410, 500, 600, 710]
const PS_COOLDOWN_STONES = [8, 26, 44, 62, 80, 98, 116, 134, 152, 170, 188, 206, 224, 242, 260]
const sum = (values: readonly number[], count: number): number => values.slice(0, count).reduce((a, b) => a + b, 0)

describe('the cheapest stones to a permanent weapon', () => {
  it('finds Poison Swamp\'s cheapest split from the wiki\'s own columns', () => {
    const path = cheapestPermaStonePath({ weapon: 'Poison Swamp', durationLevel: 0, cooldownLevel: 0 })!
    expect(path.reachable).toBe(true)
    expect(path.alreadyPerma).toBe(false)
    expect([path.durationLevel, path.cooldownLevel]).toEqual([8, 11])
    expect(path.durationStones).toBe(sum(PS_DURATION_STONES, 8))
    expect(path.cooldownStones).toBe(sum(PS_COOLDOWN_STONES, 11))
    expect(path.stones).toBe(1768)
    expect([path.durationSeconds, path.cooldownSeconds]).toEqual([70, 70])
  })

  it('costs nothing when the account is already there', () => {
    const path = cheapestPermaStonePath({ weapon: 'Poison Swamp', durationLevel: 14, cooldownLevel: 15 })!
    expect(path.alreadyPerma).toBe(true)
    expect(path.stones).toBe(0)
  })

  it('counts seconds from outside the ladder on both sides', () => {
    const plain = cheapestPermaStonePath({ weapon: 'Poison Swamp', durationLevel: 0, cooldownLevel: 0 })!
    const helped = cheapestPermaStonePath({ weapon: 'Poison Swamp', durationLevel: 0, cooldownLevel: 0, extraDurationSeconds: 10, cooldownChangeSeconds: -10 })!
    expect(helped.stones!).toBeLessThan(plain.stones!)
    expect(helped.durationSeconds).toBeGreaterThanOrEqual(helped.cooldownSeconds)
  })

  it('says when even both caps fall short, rather than naming a price', () => {
    // Black Hole tops out at 38 s against a 50 s floor: it needs the perk and substats.
    const path = cheapestPermaStonePath({ weapon: 'Black Hole', durationLevel: 0, cooldownLevel: 0 })!
    expect(path.reachable).toBe(false)
    expect(path.stones).toBeNull()
    const helped = cheapestPermaStonePath({ weapon: 'Black Hole', durationLevel: 0, cooldownLevel: 0, extraDurationSeconds: 12 })!
    expect(helped.reachable).toBe(true)
  })

  it('has no answer for a weapon without both stats', () => {
    expect(cheapestPermaStonePath({ weapon: 'Death Wave', durationLevel: 0, cooldownLevel: 0 })).toBeNull()
    expect(cheapestPermaStonePath({ weapon: 'Spotlight', durationLevel: 0, cooldownLevel: 0 })).toBeNull()
    expect(cheapestPermaStonePath({ weapon: 'Poison Swamp', durationLevel: 99, cooldownLevel: 0 })).toBeNull()
  })
})

/**
 * Golden Tower's next stones. The multipliers are the wiki's closed forms ("Golden Tower/Ultimate
 * Weapon Plus", Final bonus) evaluated by hand at d = 60 s, GT+ level 9 (base 1.003, level 10
 * 1.0033) and 8 kills a second:
 *   one more second       (61/60) x 1.003^8          = 1.0413244
 *   ... with GT permanent           1.003^8          = 1.0242535
 *   GT+ 9 -> 10           (1.0033/1.003)^(8 x 60)    = 1.1543620
 */
describe('Golden Tower duration against Golden Combo', () => {
  const input = { durationSeconds: 60, durationLevel: 20, goldenComboLevel: 9, killsPerSecond: 8 }

  it('values each next level as the wiki derives it', () => {
    const choice = compareGoldenTowerDurationAndCombo(input)!
    expect(choice.duration!.secondsAdded).toBe(1)
    expect(choice.duration!.incomeMultiplier).toBeCloseTo(1.0413244, 6)
    expect(choice.goldenCombo!.incomeMultiplier).toBeCloseTo(1.154362, 6)
  })

  it('drops the longer-window term once Golden Tower is permanent', () => {
    const choice = compareGoldenTowerDurationAndCombo({ ...input, permaGoldenTower: true })!
    expect(choice.duration!.incomeMultiplier).toBeCloseTo(1.0242535, 6)
  })

  it('prices each next level on the stone chart and divides', () => {
    const choice = compareGoldenTowerDurationAndCombo({ ...input, durationLevel: 0, goldenComboLevel: 0 })!
    expect(choice.duration!.stones).toBe(5)
    expect(choice.goldenCombo!.stones).toBe(300)
    for (const option of [choice.duration!, choice.goldenCombo!]) {
      expect(option.gainPerStone).toBeCloseTo((option.incomeMultiplier - 1) / option.stones, 12)
    }
    const better = choice.duration!.gainPerStone >= choice.goldenCombo!.gainPerStone ? 'duration' : 'goldenCombo'
    expect(choice.better).toBe(better)
  })

  it('leaves Golden Combo out when it is not owned, and says why', () => {
    const choice = compareGoldenTowerDurationAndCombo({ ...input, goldenComboLevel: null })!
    expect(choice.goldenCombo).toBeNull()
    expect(choice.better).toBe('duration')
    expect(choice.notes.join(' ')).toMatch(/not owned/)
    const perma = compareGoldenTowerDurationAndCombo({ ...input, goldenComboLevel: null, permaGoldenTower: true })!
    expect(perma.duration!.incomeMultiplier).toBe(1)
    expect(perma.better).toBeNull()
  })

  it('refuses a duration or kill rate that is not positive', () => {
    expect(compareGoldenTowerDurationAndCombo({ ...input, killsPerSecond: 0 })).toBeNull()
    expect(compareGoldenTowerDurationAndCombo({ ...input, durationSeconds: -1 })).toBeNull()
  })
})
