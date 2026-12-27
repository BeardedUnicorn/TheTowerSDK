import { describe, expect, it } from 'vitest'

import { findLabResearchBySlug } from '../../src/data/labs/research'
import { boundGainBySourceShare } from '../../src/mechanics/planning/source-bound'
import { rankSpends } from '../../src/mechanics/planning/spend-rank'
import { toExportSnapshot } from '../../src/save/history/snapshot'
import { listEconomySpendCandidates } from '../../src/save/planning/candidates'
import { measureCoinSourceShares } from '../../src/save/planning/coin-inputs'

/*
 * A made-up account: a Golden Bot at Bonus 3.0x, 21 s of duration and a 117 s cooldown, the
 * Golden Bot - Duration lab at level 2, and two farm runs in which the bot brought 4 of every 100
 * coins. None of it is a real player's.
 */
const index = (slug: string): number => findLabResearchBySlug(slug)!.index
const COINS_PER_DAY = 100e9
const TIER = 7

function saveWithAGoldenBot(): Record<string, unknown> {
  const researchLevel = Array.from({ length: 260 }, () => 0)
  researchLevel[index('coins_kill_bonus')] = 90
  researchLevel[index('golden_bot_duration')] = 2
  const utility = Array.from({ length: 20 }, () => 0)
  utility[2] = 100
  return {
    exportedAt: '2026-06-01T00:00:00.000Z',
    researchLevel,
    upgradeWorkshopLevel: Array.from({ length: 20 }, () => 0),
    upgradeWorkshopDefenseLevel: Array.from({ length: 20 }, () => 0),
    upgradeWorkshopUtilityLevel: utility,
    currentBotPreset: 0,
    /* Bonus, Range, Cooldown, Duration: the order the save stores them in. */
    goldenBotPresets: [{ unlocked: true, active: true, levels: [5, 7, 1, 2], selectedLevels: [5, 7, 1, 2], plusUnlocked: false, plusLevel: 0 }],
  }
}

const farmRun = (coins: number, fromBot: number, tier = TIER, tournament = false): Record<string, unknown> => ({
  tier, isTournament: tournament, wave: 3000, totalEnemies: 250_000, coinsEarned: coins, goldenBotCoinsEarned: fromBot,
})
const RUNS = [farmRun(60e9, 3e9), farmRun(40e9, 1e9), farmRun(50e9, 25e9, 9), farmRun(5e9, 4e9, TIER, true)]

describe('the share of coins a source brought', () => {
  it('pools the tier\'s farm runs and leaves out other tiers and tournaments', () => {
    const measured = measureCoinSourceShares(RUNS, TIER)!
    expect(measured.runs).toBe(2)
    expect(measured.shares.goldenBot).toEqual({ field: 'goldenBotCoinsEarned', share: 0.04, runs: 2 })
  })

  it('leaves out a source no run carries, and one that brought nothing', () => {
    const measured = measureCoinSourceShares([{ ...farmRun(60e9, 0), coinsFromSpotlight: 6e9 }], TIER)!
    expect(Object.keys(measured.shares)).toEqual(['spotlight'])
    expect(measureCoinSourceShares(RUNS, 12)).toBeNull()
  })
})

describe('a gain held to its coin source', () => {
  it('cuts a gain above the source\'s share times the stat\'s change, and says by how much', () => {
    const band = { low: 1.2e9, likely: 1.5e9, high: 1.5e9 }
    const held = boundGainBySourceShare(band, COINS_PER_DAY, 'goldenBotCoinsEarned', 0.04, 0.5 / 22)
    const ceiling = 0.04 * (0.5 / 22) * COINS_PER_DAY
    expect(held.gainPerDay).toEqual({ low: ceiling, likely: ceiling, high: ceiling })
    expect(held.sourceBound).toEqual({ source: 'goldenBotCoinsEarned', sourceShare: 0.04, relativeChange: 0.5 / 22, modelledGainPerDay: 1.5e9 })
  })

  it('passes a gain under the ceiling through untouched', () => {
    const band = { low: 1e6, likely: 2e6, high: 3e6 }
    expect(boundGainBySourceShare(band, COINS_PER_DAY, 'coinsFromSpotlight', 0.2, 0.05)).toEqual({ gainPerDay: band, sourceBound: null })
    expect(boundGainBySourceShare(band, COINS_PER_DAY, 'coinsFromSpotlight', Number.NaN, 0.05).sourceBound).toBeNull()
  })
})

describe('the Golden Bot - Duration lab in the spend ranking', () => {
  const save = saveWithAGoldenBot()
  const current = toExportSnapshot(save)!
  const row = (sources: ReturnType<typeof measureCoinSourceShares>) =>
    listEconomySpendCandidates(save, current, COINS_PER_DAY, 1, sources).candidates.find(candidate => candidate.candidate === 'Gold Bot - Duration 3')!

  it('is priced by the planner as if every kill landed inside the bot when nothing is measured', () => {
    const unbound = row(null)
    /* Half a second on 22 s of a bot worth 4% of coins is under 0.1%; the planner alone says several times that. */
    expect(unbound.gainPerDay.likely).toBeGreaterThan(5 * 0.04 * (0.5 / 22) * COINS_PER_DAY)
    expect(unbound.sourceBound).toBeUndefined()
    expect(unbound.model).toBe('economy planner')
  })

  it('cannot add more than the bot\'s share of coins times half a second of its window', () => {
    const unbound = row(null)
    const held = row(measureCoinSourceShares(RUNS, TIER))
    /* 21 s from the bot and 1 s from two lab levels; the third adds half a second. */
    const ceiling = 0.04 * (0.5 / 22) * COINS_PER_DAY
    expect(held.gainPerDay.likely).toBeCloseTo(ceiling, 0)
    expect(held.gainPerDay.high).toBeCloseTo(ceiling, 0)
    expect(held.sourceBound).toMatchObject({ source: 'goldenBotCoinsEarned', sourceShare: 0.04, modelledGainPerDay: unbound.gainPerDay.likely })
    expect(held.sourceBound!.relativeChange).toBeCloseTo(0.5 / 22, 10)
    expect(held.model).toMatch(/held to the coins goldenBotCoinsEarned brought/)
  })

  it('ranks behind a lab it led before the cut, and the list says a cut was made', () => {
    const sources = measureCoinSourceShares(RUNS, TIER)
    const order = (list: ReturnType<typeof listEconomySpendCandidates>) => rankSpends(list.candidates).labQueue.map(candidate => candidate.candidate)
    const before = order(listEconomySpendCandidates(save, current, COINS_PER_DAY, 1, null))
    const list = listEconomySpendCandidates(save, current, COINS_PER_DAY, 1, sources)
    const after = order(list)
    expect(before.indexOf('Gold Bot - Duration 3')).toBeLessThan(before.indexOf('Coins / Kill Bonus 91'))
    expect(after.indexOf('Gold Bot - Duration 3')).toBeGreaterThan(after.indexOf('Coins / Kill Bonus 91'))
    expect(list.warnings.join(' ')).toMatch(/1 lab gain was cut .*Gold Bot - Duration 3/)
  })
})
