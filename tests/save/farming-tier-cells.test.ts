import { describe, expect, it } from 'vitest'
import { rankFarmingTiersByCellsFromSave, rankFarmingTiersFromSave } from '../../src/save'
import { PLANNING_HISTORY, PLANNING_SAVE } from '../helpers/planning-fixture'

/** The public tier-7 planning account, with waves for the other tiers given here. */
const SOURCES = { save: PLANNING_SAVE, snapshots: PLANNING_HISTORY }
type Reading = { readers: { readCardsFromSaveRoot: { equippedCards: { slug: string, level: number }[] } }, runs: Record<string, unknown>[] }

describe('which tier earns the most cells an hour', () => {
  const ranking = rankFarmingTiersByCellsFromSave({ ...SOURCES, deathWaves: { 8: 1800, 9: 1400 }, tiers: [6, 7, 8, 9] })!

  it('reads the farm tier at the measured rate, which the model gives within 5% unaided', () => {
    const farm = ranking.rows.find(row => row.tier === 7)!
    expect(ranking.farmTier).toBe(7)
    // The median planning.test.ts works out by hand from the runs.
    expect(farm.cellsPerHour).toBeCloseTo(1037, 0)
    expect(farm.relativeToFarmTier).toBeCloseTo(1, 9)
    expect(ranking.anchor).toBeGreaterThan(0.95)
    expect(ranking.anchor).toBeLessThan(1.05)
  })

  it('ranks best first, and a tier with no wave is named and not priced', () => {
    const rates = ranking.rows.map(row => row.cellsPerHour)
    expect(rates).toEqual([...rates].sort((a, b) => b - a))
    expect(ranking.best).toBe(ranking.rows[0].tier)
    expect(ranking.notRanked).toEqual([{ tier: 6, reason: expect.stringMatching(/deathWaves|simulateMissing/) }])
  })

  it('uses the same waves and clock as the coin ranking', () => {
    const coins = rankFarmingTiersFromSave({ ...SOURCES, deathWaves: { 8: 1800, 9: 1400 }, tiers: [6, 7, 8, 9] })!
    expect(ranking.secondsPerWave).toBe(coins.secondsPerWave)
    for (const row of ranking.rows) {
      const other = coins.rows.find(entry => entry.tier === row.tier)!
      expect([row.wave, row.waveSource]).toEqual([other.wave, other.waveSource])
      expect(row.hoursPerRun).toBeCloseTo(other.hoursPerRun, 9)
    }
  })

  it('can name a different tier from the coin ranking', () => {
    const waves = { ...SOURCES, deathWaves: { 6: 3000, 8: 1800 }, tiers: [6, 7, 8] }
    expect(rankFarmingTiersByCellsFromSave(waves)!.best).toBe(6)
    expect(rankFarmingTiersFromSave(waves)!.best).toBe(8)
  })

  it('takes the skipped share from the runs, or from the card where no run counted skips', () => {
    expect(ranking.skippedWaveShareSource).toBe('runs')
    const bare = (raw: unknown): unknown => ({ ...raw as Reading, runs: (raw as Reading).runs.map(({ wavesSkipped, ...run }) => (void wavesSkipped, run)) })
    const without = rankFarmingTiersByCellsFromSave({ save: bare(PLANNING_SAVE), snapshots: PLANNING_HISTORY.map(bare), tiers: [7] } as never)!
    expect(without.skippedWaveShareSource).toBe('card')
    // Level 6 of the card skips 17% of the time, 1.235 waves a skip: 0.21 / 1.21.
    expect(without.skippedWaveShare).toBeCloseTo(0.1735, 3)
  })

  it('counts the Cells card on every tier, so taking it off favours the tier with more cells an elite', () => {
    const save = structuredClone(PLANNING_SAVE) as Reading
    save.readers.readCardsFromSaveRoot.equippedCards = save.readers.readCardsFromSaveRoot.equippedCards.filter(card => card.slug !== 'cells')
    const without = rankFarmingTiersByCellsFromSave({ save, snapshots: PLANNING_HISTORY, deathWaves: { 8: 1800 }, tiers: [7, 8] } as never)!
    const share = (from: typeof ranking) => from.rows.find(row => row.tier === 8)!.relativeToFarmTier
    expect(share(without)).toBeGreaterThan(share(ranking))
  })

  it('returns null for a save with no farm runs', () => {
    expect(rankFarmingTiersByCellsFromSave({ save: {} })).toBeNull()
  })
})
