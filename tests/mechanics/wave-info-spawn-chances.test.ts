import { describe, expect, it } from 'vitest'

import { waveInfoSpawnChances } from '../../src/mechanics/waves/info-panel-stats'

/**
 * The ordinary-enemy spawn chances the Enemy Stats calculator displays.
 *
 * Game data v30.0.2 (`facts/v30.0.2/wave-spawns.json`) sets Fast, Tank and Ranged from the wave's
 * state alone, the same on every tier, and Protector from the tier and the wave; Basic is what is
 * left of 100. An older fit above Tier 12 made the four named chances exceed 100 above Tier 23 and
 * showed Basic at 0%, which the 171,255 basics killed at Tier 21 in the save fixture refuted
 * (`enemy-type-mix-vs-save.test.ts`). These tests hold the game's shape.
 */
describe('waveInfoSpawnChances', () => {
  it('sums to 100 on every tier, with Basic above 0', () => {
    for (let tier = 1; tier <= 24; tier++) {
      for (const wave of [1, 100, 4875, 10662]) {
        const chances = waveInfoSpawnChances(tier, wave)
        const total = chances.Basic + chances.Fast + chances.Tank + chances.Ranged + chances.Protector
        expect(total, `tier ${tier} wave ${wave}`).toBe(100)
        expect(chances.Basic, `tier ${tier} wave ${wave}`).toBeGreaterThan(0)
      }
    }
  })

  it('keeps fast, tank and ranged the same on every tier from Tier 2', () => {
    const base = waveInfoSpawnChances(2, 4875)
    for (let tier = 3; tier <= 24; tier++) {
      const chances = waveInfoSpawnChances(tier, 4875)
      expect(chances.Fast, `tier ${tier}`).toBe(base.Fast)
      expect(chances.Tank, `tier ${tier}`).toBe(base.Tank)
      expect(chances.Ranged, `tier ${tier}`).toBe(base.Ranged)
    }
  })

  it('steps with the wave on high tiers too', () => {
    const low = waveInfoSpawnChances(21, 4875)
    const high = waveInfoSpawnChances(21, 10662)
    expect(low).toEqual({ Basic: 22, Fast: 21, Tank: 20, Ranged: 19, Protector: 18 })
    expect(high).toEqual({ Basic: 15, Fast: 24, Tank: 22, Ranged: 21, Protector: 18 })
  })
})

describe('Ranged on tier 1', () => {
  // v29.2 (patch note 1571908549376872459): Ranged spawn chance is 0% on Tier 1 from waves 1-20.
  it('does not spawn on tier 1 waves 1-20, and the share goes to Basic', () => {
    const early = waveInfoSpawnChances(1, 20)
    const later = waveInfoSpawnChances(1, 21)
    expect(early.Ranged).toBe(0)
    expect(later.Ranged).toBeGreaterThan(0)
    expect(early.Basic).toBe(later.Basic + later.Ranged)
  })

  it('leaves tier 2 alone: Ranged arrives there at wave 6, as the panel shows', () => {
    expect(waveInfoSpawnChances(2, 5).Ranged).toBe(0)
    expect(waveInfoSpawnChances(2, 6).Ranged).toBe(1)
    expect(waveInfoSpawnChances(2, 20).Ranged).toBe(2)
    expect(waveInfoSpawnChances(1, 6).Ranged).toBe(0)
  })
})
