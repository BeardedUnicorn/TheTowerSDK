import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { CARD_COPIES_PER_STAR } from '../../src/knowledge/compartments/cards'
import { CARD_MASTERY_STONE_COST } from '../../src/knowledge/compartments/masteries'

/*
 * The card tables against game data v30.0.2 (facts/v30.0.2/cards.json). Every benefit row is the same as
 * v29.0.0's (facts/v29.0.0/card-benefits.json), which the catalog's level values are already checked
 * against, so this pins the newest build and checks what v29.0.0 did not hold: copies per level, mastery
 * stone costs and slot gem costs.
 */
interface FactCard {
  index: number, cardId: string, rarity: string, live: boolean
  levelValues: number[] | null, masteryUnlockCost: number
}
const facts: {
  gameVersion: string, copiesForNextLevel: Record<string, number>
  slotUnlockGemCosts: number[], laterSlotGemCost: number, cards: FactCard[]
} = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/cards.json', import.meta.url), 'utf8'))

/** Game card ids whose display name is not the id with spaces. */
const DISPLAY_NAME: Record<string, string> = {
  InnerOrb: 'Extra Orb', ExtraDefenses: 'Extra Defense', RecoveryPackageChance: 'Package Chance',
}
const fold = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')
const masteryCostByName = new Map(Object.entries(CARD_MASTERY_STONE_COST).map(([name, cost]) => [fold(name), cost]))

describe('cards, as game data v30.0.2 has them', () => {
  it('reads facts for the right build; every v29 benefit row is unchanged', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    const v29: { cards: { cardId: string, levelValues: number[] }[] }
      = JSON.parse(readFileSync(new URL('../../facts/v29.0.0/card-benefits.json', import.meta.url), 'utf8'))
    const byId = new Map(facts.cards.map(card => [card.cardId, card]))
    for (const card of v29.cards) expect(byId.get(card.cardId)?.levelValues, card.cardId).toEqual(card.levelValues)
  })

  it('needs the copies per level the catalog says', () => {
    for (const [level, copies] of Object.entries(facts.copiesForNextLevel)) {
      expect(CARD_COPIES_PER_STAR[Number(level) + 1], `copies for level ${Number(level) + 1}`).toBe(copies)
    }
  })

  it('prices every live card\'s mastery as the catalog does, and leaves the unfinished one out', () => {
    const live = facts.cards.filter(card => card.live)
    expect(live).toHaveLength(Object.keys(CARD_MASTERY_STONE_COST).length)
    for (const card of live) {
      const cost = masteryCostByName.get(fold(DISPLAY_NAME[card.cardId] ?? card.cardId))
      expect(cost, card.cardId).toBe(card.masteryUnlockCost)
    }
    expect(facts.cards.filter(card => !card.live).map(card => card.cardId)).toEqual(['Bastion'])
  })

  it('charges 58,400 gems for the 21 card slots bought with gems', () => {
    // Slot 1 is free; slots 2-21 come from the game's table and slot 22 costs the later price.
    const paid = [...facts.slotUnlockGemCosts, facts.laterSlotGemCost]
    expect(paid).toHaveLength(21)
    expect(paid.reduce((sum, n) => sum + n, 0)).toBe(58_400)
  })
})
