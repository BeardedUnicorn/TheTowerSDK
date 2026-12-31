import { describe, expect, it } from 'vitest'
import { buildResourceDropsCoinMultipliers } from '../../src/mechanics/resource-drops/coin-multipliers'
import { accumulateWaveEcon } from '../../src/mechanics/resource-drops/simulate-wave-econ'
import { buildCoinSimulationInputFromSnapshot, measureCoinShares, rankFarmingTiersByCellsFromSave, readWorkshopFromSaveRoot, toExportSnapshot } from '../../src/save'
import type { ExportSnapshot } from '../../src/save'
import { PLANNING_SAVE, PLANNING_SNAPSHOTS } from '../helpers/planning-fixture'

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

/** It is a Workshop enhancement. It was looked up as a lab, which the game has not got, and so was always 0. */
describe('the Cells / Kill Bonus the coin model is given', () => {
  function withEnhancement(level?: number): ExportSnapshot {
    const workshop = snapshot.readers.readWorkshopFromSaveRoot as { active: Record<string, unknown> }
    // Through the save reader, so the levels carry the names a real save's do.
    const { enhancementLevels } = readWorkshopFromSaveRoot({ enhancementUtilityLevel: [7, 8, level ?? 0, 9, 10, 11] })!.active
    return { ...snapshot, readers: { ...snapshot.readers, readWorkshopFromSaveRoot: { ...workshop, active: { ...workshop.active, enhancementLevels } } } }
  }

  it('is the level of the enhancement, and 0 for an account without it', () => {
    expect(inputFor(withEnhancement(20)).cellsPerKillBonusLevel).toBe(20)
    expect(inputFor(withEnhancement()).cellsPerKillBonusLevel).toBe(0)
  })

  it('brings 1% more cells a level, and no coins', () => {
    const run = (level?: number) => accumulateWaveEcon(inputFor(withEnhancement(level)))
    expect(run(20).cells / run().cells).toBeCloseTo(1.2, 10)
    expect(run().rawKillCoins).toBeGreaterThan(0)
    expect(run(20).rawKillCoins).toBe(run().rawKillCoins)
    expect(run(20).waveCoins).toBe(run().waveCoins)
  })

  it('counts in the ranking of tiers by cells', () => {
    const anchor = (level?: number) => rankFarmingTiersByCellsFromSave({ save: withEnhancement(level), tiers: [7] } as never)!.anchor
    // Measured over modelled: the model gives more cells an elite, the flat ones from the card aside.
    expect(anchor(20)).toBeLessThan(anchor())
  })
})

/**
 * Every farm run past wave 1,500 the fixture recorded, against the model with that run's own Death
 * Wave share and the Cells card the reading holds. The records do not count waves skipped, so the
 * skips are the card's, and one run spreads about 10% either way: it is the median that means
 * something.
 */
describe('modelled cells against the fixture account\'s run records', () => {
  const CELLS_CARD_FLAT = [0, 2, 4, 6, 8, 10, 12, 14]
  const seen = new Set<unknown>()
  const ratios = PLANNING_SNAPSHOTS.flatMap((raw) => {
    const reading = toExportSnapshot(raw)!
    const cards = (reading.readers.readCardsFromSaveRoot as { equippedCards: { slug: string, level: number }[] }).equippedCards
    const flat = CELLS_CARD_FLAT[cards.find(card => card.slug === 'cells')?.level ?? 0]
    return reading.runs.flatMap((run) => {
      if (seen.has(run.battleDate)) return []
      seen.add(run.battleDate)
      if (run.tier !== 7 || run.isTournament || run.dissonanceType || !(Number(run.wave) > 1500)) return []
      const windowShares = measureCoinShares([run], 7)?.windowShares
      const { input } = buildCoinSimulationInputFromSnapshot(reading, 7, Number(run.wave), 26, { windowShares })!
      return [accumulateWaveEcon({ ...input, cellsCardFlatBonus: flat }).cells / Number(run.cellsEarned)]
    })
  }).sort((a, b) => a - b)

  it('is within 5% at the median run', () => {
    expect(ratios).toHaveLength(27)
    expect(ratios[13]).toBeGreaterThan(0.95)
    expect(ratios[13]).toBeLessThan(1.05)
  })

  it('leaves four runs in five within 15%', () => {
    expect(ratios[3]).toBeGreaterThan(0.85)
    expect(ratios[23]).toBeLessThan(1.15)
  })
})
