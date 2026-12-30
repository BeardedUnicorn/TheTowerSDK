import { describe, expect, it } from 'vitest'
import { buildResourceDropsCoinMultipliers } from '../../src/mechanics/resource-drops/coin-multipliers'
import { accumulateWaveEcon } from '../../src/mechanics/resource-drops/simulate-wave-econ'
import { buildCoinSimulationInputFromSnapshot, toExportSnapshot } from '../../src/save'
import type { ExportSnapshot } from '../../src/save'
import { PLANNING_SAVE } from '../helpers/planning-fixture'

/**
 * What the coin model is told about the things that change elites and their cells.
 *
 * The fixture account equips Enemy Balance and owns no mastery, which is every account below the
 * tier 16 milestone that unlocks them.
 */
const snapshot = toExportSnapshot(PLANNING_SAVE)!

function withEnemyBalance(card: Record<string, unknown>, masteryLab?: number): ExportSnapshot {
  const labs = snapshot.readers.readLabsFromSaveRoot as { researches: Record<string, unknown>[] }
  return {
    ...snapshot,
    readers: {
      ...snapshot.readers,
      readCardsFromSaveRoot: { equippedCards: [{ slug: 'eb', level: 7, ...card }] },
      readLabsFromSaveRoot: {
        ...labs,
        researches: masteryLab == null ? labs.researches : [...labs.researches, { slug: 'enemy_balance_mastery', level: masteryLab }],
      },
    },
  }
}

const inputFor = (reading: ExportSnapshot) => buildCoinSimulationInputFromSnapshot(reading, 7, 2230)!.input

describe('the Enemy Balance mastery the coin model is given', () => {
  it('is none for an account that does not own it, and its research level for one that does', () => {
    expect(inputFor(snapshot).enemyBalanceActive).toBe(true)
    expect(inputFor(snapshot).enemyBalanceMasteryLevel).toBe(-1)
    expect(inputFor(withEnemyBalance({ masteryUnlocked: false })).enemyBalanceMasteryLevel).toBe(-1)
    expect(inputFor(withEnemyBalance({ masteryUnlocked: true })).enemyBalanceMasteryLevel).toBe(0)
    expect(inputFor(withEnemyBalance({ masteryUnlocked: true }, 4)).enemyBalanceMasteryLevel).toBe(4)
  })

  it('brings 6% more elites as soon as it is bought, and none before', () => {
    const elites = (reading: ExportSnapshot) => accumulateWaveEcon(inputFor(reading)).expectedEliteKills
    const without = elites(withEnemyBalance({ masteryUnlocked: false }))
    expect(elites(withEnemyBalance({ masteryUnlocked: true })) / without).toBeCloseTo(1.06, 10)
    expect(elites(withEnemyBalance({ masteryUnlocked: true }, 9)) / without).toBeCloseTo(1.6, 10)
  })

  it('leaves coins per kill alone', () => {
    const multiplier = (reading: ExportSnapshot) => buildResourceDropsCoinMultipliers(inputFor(reading)).baselineKillMult
    expect(multiplier(withEnemyBalance({ masteryUnlocked: true }, 9))).toBe(multiplier(withEnemyBalance({ masteryUnlocked: false })))
  })
})
