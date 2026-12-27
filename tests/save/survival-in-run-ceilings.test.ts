import { describe, expect, it } from 'vitest'

import { survivalBoughtHealthPerWaveFromReadings } from '../../src/save/survival/bought-health'
import { readSurvivalAccount } from '../../src/save/survival/reading'
import { buildSurvivalState } from '../../src/save/survival/state'
import type { SurvivalAccountReading, SurvivalRunInProgress } from '../../src/save/survival/types'

/*
 * A made-up account on tier 7, read at made-up moments. Three farming runs were caught part-way
 * by an export, one tournament too, and nothing here is a real player's.
 */
const HOUR = 3_600_000
const START = Date.parse('2026-05-01T00:00:00.000Z')
const at = (hours: number): string => new Date(START + hours * HOUR).toISOString()
const finished = (hours: number, wave: number, tier = 7, tournament = false): Record<string, unknown> =>
  ({ battleDate: at(hours), tier, wave, isTournament: tournament })
const RUNS = [finished(5, 4000), finished(7, 600, 7, true), finished(12, 4500), finished(20, 4200)]

const reading = (hours: number, health: number, caught: SurvivalRunInProgress | null, runs = RUNS): SurvivalAccountReading => ({
  takenAt: at(hours),
  workshopLevels: { Health: health },
  equippedCards: [],
  labLevels: {},
  unlockedGroups: null,
  stats: null,
  dissonanceWaves: null,
  perkPlan: null,
  runs,
  runInProgress: caught,
  warnings: [],
})
const caught = (wave: number, healthLevel: number, freeDefenseUpgrades: number | null, tier = 7): SurvivalRunInProgress =>
  ({ tier, wave, healthLevel, freeDefenseUpgrades })
/* Five upgrades share the free defense upgrades of every reading here. */
const FIVE = () => 5

describe('how fast runs buy Health, from exports taken mid-run', () => {
  const READINGS = [
    /* The first run, three times: 800 bought by wave 1,000, 1,500 by wave 2,000, and full at wave 3,500. */
    reading(1, 2000, caught(1000, 2900, 500)),
    reading(2, 2000, caught(2000, 3700, 1000)),
    reading(4, 2000, caught(3500, 6000, 1750)),
    /* A tournament on the same tier, caught at wave 300. */
    reading(6, 2000, caught(300, 2300, 50)),
    /* The second run, only seen with Health already full at wave 3,000. */
    reading(9, 2000, caught(3000, 6000, 1500)),
    /* The third run: 2,700 bought by wave 3,000. */
    reading(18, 2000, caught(3000, 5300, 3000)),
    /* Another tier, a reading with no exact free count, and a run nothing has finished after. */
    reading(19, 2000, caught(900, 2900, 100, 9)),
    reading(19.5, 2000, caught(3600, 5900, null)),
    reading(30, 2000, caught(1000, 3000, 500)),
  ]

  it('takes one figure a run, from its last reading with Health below the ceiling', () => {
    const measured = survivalBoughtHealthPerWaveFromReadings(READINGS, 7, FIVE)!
    /* 0.75 a wave from the first run, at least 1.233 from the second and 0.9 from the third: the middle one. */
    expect(measured.runs).toBe(3)
    expect(measured.lowerBounds).toBe(1)
    expect(measured.perWave).toBeCloseTo((5300 - 2000 - 3000 / 5) / 3000, 12)
  })

  it('reads the first run at its last reading below the ceiling, not its first or its full one', () => {
    const measured = survivalBoughtHealthPerWaveFromReadings(READINGS.slice(0, 3), 7, FIVE)!
    expect(measured).toEqual({ perWave: (3700 - 2000 - 1000 / 5) / 2000, runs: 1, lowerBounds: 0 })
  })

  it('does not read a tournament, another tier or an unfinished run as a farming run', () => {
    expect(survivalBoughtHealthPerWaveFromReadings([READINGS[3], READINGS[6], READINGS[7], READINGS[8]], 7, FIVE)).toBeNull()
  })

  it('gives a lower bound for a run only seen with Health full', () => {
    const measured = survivalBoughtHealthPerWaveFromReadings([READINGS[4]], 7, FIVE)!
    expect(measured).toEqual({ perWave: (6000 - 2000 - 1500 / 5) / 3000, runs: 1, lowerBounds: 1 })
  })
})

describe('the state a run starts from', () => {
  const account = { ...reading(40, 2000, null, []), workshopLevels: { 'Health': 2000, 'Cash Bonus': 100, 'Coins / Kill Bonus': 149, 'Coins / Wave': 20 } }

  it('takes the mid-run buying rate over a lower one from the run records', () => {
    expect(buildSurvivalState(account, 7).state.boughtHealthPerWave).toBe(0)
    expect(buildSurvivalState(account, 7, { boughtHealthPerWave: 0.9 }).state.boughtHealthPerWave).toBe(0.9)
  })

  it('says how much room each upgrade outside the model has left, and leaves out a full one', () => {
    const free = buildSurvivalState(account, 7).state.freeUpgrades
    /* Cash Bonus has 149 levels and Coins / Wave 149: 49 and 129 left. Coins / Kill Bonus is full. */
    expect(free.otherUtilityLevelsLeft).toEqual(expect.arrayContaining([49, 129]))
    expect(free.otherUtilityLevelsLeft!.every(left => left > 0)).toBe(true)
    expect(free.otherUtilityLevelsLeft).not.toContain(0)
    expect(free.otherUtilityTargets).toBe(free.otherUtilityLevelsLeft!.length)
    expect(free.otherDefenseTargets).toBe(free.otherDefenseLevelsLeft!.length)
  })

  it('holds Health to 6000 without an Infinity Threshold and carries the module\'s levels with one', () => {
    expect(buildSurvivalState(account, 7).state.inRunLevelsPastCeiling).toBe(0)
    expect(buildSurvivalState({ ...account, inRunLevelsPastCeiling: 2000 }, 7).state.inRunLevelsPastCeiling).toBe(2000)
  })
})

describe('a stored snapshot as the survival model reads it', () => {
  const snapshot = (modules: unknown[], current: Record<string, unknown>) => ({
    meta: { exportedAt: at(3) },
    readers: {
      readWorkshopFromSaveRoot: { active: { levels: { Health: 2000 } } },
      readModulesFromSaveRoot: { equipped: modules },
      readCurrentRunFromSaveRoot: current,
      readInRunLevelsFromSaveRoot: {
        rows: [{ category: 'defense', stat: 'Health', workshop: 2000, inRun: 3300, gained: 1300 }],
        categories: [{ category: 'defense', gained: 2100, fromFree: 900, bought: 1200, freeCount: 'exact' }],
      },
    },
    runs: [],
  })

  it('carries the run it caught part-way: tier, wave, in-run Health and free defense upgrades', () => {
    const read = readSurvivalAccount(snapshot([], { currentTier: 7, currentWave: 1500, roundActive: true }))!
    expect(read.runInProgress).toEqual({ tier: 7, wave: 1500, healthLevel: 3300, freeDefenseUpgrades: 900 })
    expect(readSurvivalAccount(snapshot([], { currentTier: 7, currentWave: 1500, roundActive: false }))!.runInProgress).toBeNull()
    expect(readSurvivalAccount(snapshot([], { currentTier: 7, currentWave: 0, roundActive: true }))!.runInProgress).toBeNull()
  })

  it('reads a primary Infinity Threshold by its rarity, and warns about one in an assist slot', () => {
    /* Module 53 is Infinity Threshold: 1000 levels at Epic, 2000 at Legendary, 3000 at Mythic, 4000 at Ancestral. */
    const worn = (role: string, rarityLabel: string) => [{ role, infoIndex: 53, rarityLabel }]
    const none = readSurvivalAccount(snapshot([{ role: 'primary', infoIndex: 25, rarityLabel: 'Mythic' }], {}))!
    expect(none.inRunLevelsPastCeiling).toBe(0)
    expect(readSurvivalAccount(snapshot(worn('primary', 'Mythic +'), {}))!.inRunLevelsPastCeiling).toBe(3000)
    expect(readSurvivalAccount(snapshot(worn('primary', 'Epic'), {}))!.inRunLevelsPastCeiling).toBe(1000)
    const assist = readSurvivalAccount(snapshot(worn('assist', 'Ancestral'), {}))!
    expect(assist.inRunLevelsPastCeiling).toBe(0)
    expect(assist.warnings.join(' ')).toMatch(/Infinity Threshold is in an assist slot/)
  })
})
