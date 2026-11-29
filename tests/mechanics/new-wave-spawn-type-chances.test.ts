import { describe, expect, it } from 'vitest'
import {
  applyNewWaveTankWriteV29,
  newWaveNormalChanceResidualV29,
  newWaveProtectorChanceV29,
  newWaveProtectorSpawnSlotV29,
  advanceNewWaveProtectorGateV29,
  initialNewWaveProtectorGateStateV29,
  newWaveProtectorGateOpenV29,
  newWaveProtectorWavesUntilNextCanSpawnV29,
} from '../../src/mechanics/waves/new-wave-spawn-type-chances'
import { waveInfoSpawnChances } from '../../src/mechanics/waves/info-panel-stats'

describe('new-wave-spawn-type-chances', () => {
  it('protector slot bands match Wave Info panel through tier 12', () => {
    // The fourth band starts at wave 750: the panel shows it there on Tiers 1, 8, 9 and 10.
    for (const wave of [1, 79, 80, 159, 160, 319, 320, 749, 750, 751]) {
      expect(newWaveProtectorSpawnSlotV29(wave)).toBe(
        wave < 80 ? 0 : wave < 160 ? 1 : wave < 320 ? 2 : wave < 750 ? 3 : 4,
      )
    }
  })

  it('protector chance uses linear tier factor at tier 2–11', () => {
    expect(newWaveProtectorChanceV29(2, 100)).toBe(1)
    expect(newWaveProtectorChanceV29(10, 160)).toBe(2)
  })

  it('tier 1 protector chance is zero', () => {
    expect(newWaveProtectorChanceV29(1, 500)).toBe(0)
  })

  it('tier 1 tank accumulates protector when not tournament', () => {
    expect(
      applyNewWaveTankWriteV29({
        tier: 1,
        priorTankChance: 10,
        protectorChance: 0,
      }),
    ).toBe(10)
    expect(
      applyNewWaveTankWriteV29({
        tier: 1,
        priorTankChance: 10,
        protectorChance: 3,
      }),
    ).toBe(13)
    expect(
      applyNewWaveTankWriteV29({
        tier: 1,
        priorTankChance: 10,
        protectorChance: 3,
        isTournament: true,
      }),
    ).toBe(10)
  })

  it('normal chance is residual of fast + tank + ranged', () => {
    expect(newWaveNormalChanceResidualV29({ fast: 20, tank: 30, ranged: 25 })).toBe(25)
  })

  it('is the Protector chance the Wave Info panel functions return through tier 12', () => {
    // The panel was read on these tiers and shows the wave-initialization chance, so
    // `waveInfoSpawnChances` returns it. (It used a separate pow(1.72) fit, which gave 3 here.)
    expect(newWaveProtectorChanceV29(10, 160)).toBe(2)
    for (const [tier, wave] of [[2, 100], [7, 800], [10, 160], [11, 320], [12, 1], [12, 160]] as const) {
      expect(waveInfoSpawnChances(tier, wave).Protector, `tier ${tier} wave ${wave}`).toBe(newWaveProtectorChanceV29(tier, wave))
    }
  })

  it('adds the tier-12 floor before the first band: 1% on tier 12 from wave 1', () => {
    expect(newWaveProtectorChanceV29(12, 1)).toBe(1)
    expect(newWaveProtectorChanceV29(12, 79)).toBe(1)
    expect(newWaveProtectorChanceV29(12, 80)).toBe(2)
    expect(newWaveProtectorChanceV29(11, 79)).toBe(0)
  })

  it('protector waves-until-next counter by tier matches the tier-specific model', () => {
    expect(newWaveProtectorWavesUntilNextCanSpawnV29(1)).toBe(10)
    expect(newWaveProtectorWavesUntilNextCanSpawnV29(4)).toBe(9)
    expect(newWaveProtectorWavesUntilNextCanSpawnV29(8)).toBe(8)
    expect(newWaveProtectorWavesUntilNextCanSpawnV29(12)).toBe(7)
  })

  it('protector gate opens after enough decrements', () => {
    let state = initialNewWaveProtectorGateStateV29(4)
    expect(newWaveProtectorGateOpenV29(state)).toBe(false)
    for (let step = 0; step < 5 && !newWaveProtectorGateOpenV29(state); step += 1) {
      state = advanceNewWaveProtectorGateV29(state)
    }
    expect(newWaveProtectorGateOpenV29(state)).toBe(true)
  })
})