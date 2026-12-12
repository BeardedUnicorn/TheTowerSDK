import { describe, expect, it } from 'vitest'

import { perkWaveInterval, perkWavesDue } from '../../src/mechanics/perks/wave-schedule'

/**
 * When each perk falls due, checked against the two sources that state it with numbers.
 *
 * The literals are the sources', not recomputed: the wiki's worked example and its unaided
 * schedule (page "Perks", section Waves Required), and a v29.2.3 run read on screen (oracle
 * `perk.wavesRequired`: Waves Required lab 8, Standard Perks Bonus 9%, Perk Wave Requirement taken
 * at perks 1, 9 and 10).
 */
describe('the bar between perks', () => {
  it('matches the wiki example: lab 3, 8% bonus, three picks is 69 waves', () => {
    expect(perkWaveInterval(200, 3, 3, 8)).toBe(69)
  })

  it('matches the run read on screen at each number of picks', () => {
    expect(perkWaveInterval(200, 8, 0, 9)).toBe(192)
    expect(perkWaveInterval(200, 8, 1, 9)).toBe(150)
    expect(perkWaveInterval(200, 8, 3, 9)).toBe(66)
    expect(perkWaveInterval(250, 8, 3, 9)).toBe(83)
  })

  it('refuses an input that is not a whole, non-negative number', () => {
    expect(perkWaveInterval(200, -1, 0)).toBeNull()
    expect(perkWaveInterval(200, 1.5, 0)).toBeNull()
  })
})

describe('the wave each perk falls due', () => {
  it('reproduces the wiki schedule with no lab and no pick', () => {
    const schedule = perkWavesDue({ wavesRequiredLabLevel: 0 })!
    const waveOf = (perk: number): number => schedule.entries[perk - 1].wave
    expect(waveOf(1)).toBe(200)
    expect(waveOf(20)).toBe(4000)
    expect(waveOf(30)).toBe(6500)
    expect(waveOf(40)).toBe(9500)
    expect(waveOf(79)).toBe(23_150)
    expect(schedule.entries).toHaveLength(79)
  })

  it('reproduces the run: picks reach back and twelve perks come at wave 1350', () => {
    const schedule = perkWavesDue({
      wavesRequiredLabLevel: 8,
      standardPerksBonusLabLevel: 9,
      perkWaveRequirementAt: [1, 9, 10],
      count: 23,
    })!
    const waves = schedule.entries.map(entry => entry.wave)
    expect(waves.slice(0, 9)).toEqual([192, 300, 450, 600, 750, 900, 1050, 1200, 1350])
    expect(waves.filter(wave => wave === 1350)).toHaveLength(12)
    expect(waves.slice(20)).toEqual([1403, 1486, 1569])
    expect(schedule.warnings).toEqual([])
  })

  it('never brings a perk before the one ahead of it', () => {
    const schedule = perkWavesDue({ wavesRequiredLabLevel: 20, standardPerksBonusLabLevel: 25, perkWaveRequirementAt: [3, 7, 30] })!
    for (let index = 1; index < schedule.entries.length; index += 1) {
      expect(schedule.entries[index].wave).toBeGreaterThanOrEqual(schedule.entries[index - 1].wave)
    }
  })

  it('ignores a fourth Perk Wave Requirement pick and says so', () => {
    const three = perkWavesDue({ wavesRequiredLabLevel: 0, perkWaveRequirementAt: [1, 2, 3], count: 30 })!
    const four = perkWavesDue({ wavesRequiredLabLevel: 0, perkWaveRequirementAt: [1, 2, 3, 4], count: 30 })!
    expect(four.entries.map(entry => entry.wave)).toEqual(three.entries.map(entry => entry.wave))
    expect(four.warnings).toHaveLength(1)
    expect(four.entries[3].takesPerkWaveRequirement).toBe(false)
  })

  it('counts the perks reached by a wave', () => {
    expect(perkWavesDue({ wavesRequiredLabLevel: 0, untilWave: 4000 })!.perksByWave).toBe(20)
    expect(perkWavesDue({ wavesRequiredLabLevel: 0, untilWave: 3999 })!.perksByWave).toBe(19)
    expect(perkWavesDue({ wavesRequiredLabLevel: 0 })!.perksByWave).toBeNull()
  })

  it('refuses a pick on perk 0 or a fractional lab level', () => {
    expect(perkWavesDue({ wavesRequiredLabLevel: 0, perkWaveRequirementAt: [0] })).toBeNull()
    expect(perkWavesDue({ wavesRequiredLabLevel: 2.5 })).toBeNull()
  })
})
