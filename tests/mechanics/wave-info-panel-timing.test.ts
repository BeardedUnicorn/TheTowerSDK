import { describe, expect, it } from 'vitest'

import { waveInfoPanelWaveCooldownSeconds, waveInfoPanelWaveTimeSeconds } from '../../src/mechanics/waves/info-panel-timing'

describe('wave-info-panel-timing', () => {
  it('a wave spawns for 26 s in a campaign and in a tournament', () => {
    expect(waveInfoPanelWaveTimeSeconds({ tournament: false })).toBe(26)
    expect(waveInfoPanelWaveTimeSeconds({ tournament: true })).toBe(26)
  })

  it('cools down for 9 s without Wave Accelerator', () => {
    expect(waveInfoPanelWaveCooldownSeconds({})).toBe(9)
    expect(waveInfoPanelWaveCooldownSeconds({ waveAcceleratorLevel: null })).toBe(9)
  })

  it('takes 54% off at Wave Accelerator level 7', () => {
    expect(waveInfoPanelWaveCooldownSeconds({ waveAcceleratorLevel: 7 })).toBeCloseTo(4.14, 5)
  })

  it('halves the cooldown in a tournament, after Wave Accelerator', () => {
    const normal = waveInfoPanelWaveCooldownSeconds({ waveAcceleratorLevel: 7, tournament: false })
    const tournament = waveInfoPanelWaveCooldownSeconds({ waveAcceleratorLevel: 7, tournament: true })
    expect(tournament).toBeCloseTo(normal * 0.5, 5)
  })
})
