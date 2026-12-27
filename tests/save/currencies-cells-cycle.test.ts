import { describe, expect, it } from 'vitest'

import { CELLS_EARNED_THIS_CYCLE_INCLUDES_SPENT_WARNING, readCurrenciesFromSaveRoot } from '../../src/save/currencies/read'

/*
 * Two made-up exports of one account, a day apart. Between them it earned 1,000 cells in runs and
 * paid 2,400 for a day of one lab boost, which is how the game keeps the three counters: the bank
 * falls by the difference, the lifetime total rises by what was earned, and the cycle counter
 * rises by both. No real player's figures are in here.
 */
const EARNED = 1000
const BOOST = 2400
const exportWith = (bank: number, cycleCells: number, lifetimeCells: number): Record<string, unknown> => ({
  cells: bank,
  totalCellsEarned_v2: lifetimeCells,
  totalCellsSpent_v2: 0,
  currencyEarnedThisCycle: { currencies: { coin: 5e9, cells: cycleCells } },
  currencySpentThisCycle: { currencies: { coin: 4e9, stone: 20 } },
})
const earlier = exportWith(9000, 30000, 500000)
const later = exportWith(9000 + EARNED - BOOST, 30000 + EARNED + BOOST, 500000 + EARNED)

describe('the cells counter of a cycle', () => {
  it('is passed on as the game stores it, earning and spending together', () => {
    const before = readCurrenciesFromSaveRoot(earlier)!
    const after = readCurrenciesFromSaveRoot(later)!
    const counted = after.earnedThisCycle.cells - before.earnedThisCycle.cells
    expect(counted).toBe(EARNED + BOOST)
    /* What the lifetime total gained is what was earned; the rest of the counter is the boost. */
    const earned = Number(later.totalCellsEarned_v2) - Number(earlier.totalCellsEarned_v2)
    expect(counted - earned).toBe(BOOST)
    expect(after.balances.cells! - before.balances.cells!).toBe(earned - (counted - earned))
  })

  it('says in warnings that the counter is not cells earned', () => {
    const reading = readCurrenciesFromSaveRoot(later)!
    expect(reading.warnings).toContain(CELLS_EARNED_THIS_CYCLE_INCLUDES_SPENT_WARNING)
    expect(CELLS_EARNED_THIS_CYCLE_INCLUDES_SPENT_WARNING).toMatch(/earned PLUS cells spent/)
    expect(CELLS_EARNED_THIS_CYCLE_INCLUDES_SPENT_WARNING).toMatch(/totalCellsEarned_v2/)
  })

  it('says nothing for a save with no cells counter, or one that keeps cells under spent', () => {
    const without = readCurrenciesFromSaveRoot({
      cells: 10,
      currencyEarnedThisCycle: { currencies: { coin: 5e9 } },
      currencySpentThisCycle: { currencies: { coin: 4e9 } },
    })!
    expect(without.warnings).toEqual([])
    const split = readCurrenciesFromSaveRoot({
      cells: 10,
      currencyEarnedThisCycle: { currencies: { cells: 1000 } },
      currencySpentThisCycle: { currencies: { cells: 2400 } },
    })!
    expect(split.warnings).toEqual([])
  })
})
