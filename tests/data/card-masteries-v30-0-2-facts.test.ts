import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { CARD_TEMPLATES } from '../../src/data/cards/data'
import { CARD_IMPORT_CATALOG } from '../../src/data/player-stats/fields.data'
import { waveAcceleratorEffectiveWave } from '../../src/mechanics/waves/info-panel-measured'

/*
 * Card masteries against game data v30.0.2 (facts/v30.0.2/card-masteries.json): each card's mastery lab and its
 * value at every mastery level.
 */
interface Mastery { cardIndex: number, cardId: string, researchIndex: number, offered: boolean, levelMax: number, values: number[] }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/card-masteries.json', import.meta.url), 'utf8')) as
  { gameVersion: string, masteries: Mastery[] }
const templateFor = (cardIndex: number) => {
  const slug = CARD_IMPORT_CATALOG.find(card => card.index === cardIndex)?.slug
  return CARD_TEMPLATES.find(card => card.id === slug)
}

describe('card masteries, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, with a mastery for every released card', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    const offered = facts.masteries.filter(m => m.offered)
    expect(offered).toHaveLength(CARD_TEMPLATES.length)
    for (const m of offered) expect(templateFor(m.cardIndex), m.cardId).toBeDefined()
  })

  it.each(facts.masteries.filter(m => m.offered).map(m => [m.cardId, m] as const))('%s mastery has the game values', (_id, m) => {
    const card = templateFor(m.cardIndex)!
    const scale = card.masteryType === 'percent' ? 100 : 1
    expect(card.masteryValues).toHaveLength(m.levelMax + 1)
    // The SDK shows Ultimate Crit's thirds of a percent to one decimal (0.3 for 0.333...).
    for (const [level, value] of card.masteryValues.entries()) {
      expect(Math.abs(value - m.values[level]! * scale), `${card.name} L${level}`).toBeLessThanOrEqual(0.05 + 1e-9)
    }
  })

  it('multiplies the wave by the Wave Accelerator mastery value the game holds', () => {
    const wa = facts.masteries.find(m => m.cardId === 'WaveAccelerator')!
    expect(wa.researchIndex).toBe(186)
    for (const [level, value] of wa.values.entries()) {
      for (const wave of [1, 999, 4786, 10001]) {
        const x = Math.fround(Math.fround(value) * wave)
        const floor = Math.floor(x)
        const expected = x - floor === 0.5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(x)
        expect(waveAcceleratorEffectiveWave(wave, level), `level ${level} wave ${wave}`).toBe(expected)
      }
    }
  })
})
