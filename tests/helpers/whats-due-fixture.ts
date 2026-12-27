/**
 * A made-up account for the `whats_due` tests, written as the game writes an export.
 *
 * Nothing here is a player's: the figures are round on purpose, so every expected time can be
 * worked out by hand. The export is written on a Friday at 00:00 UTC. Three lab slots are owned:
 *
 * - slot 1 researches Golden Tower Bonus 14 with 10 unboosted hours left and a 2x boost with 3
 *   hours to run. Three boosted hours do six hours of work, the other four run unboosted: it
 *   finishes 7 hours after the export, not 10.
 * - slot 2 researches Golden Tower Duration 5 with 36 unboosted hours left and a 1.5x boost with
 *   30 hours to run: 36 / 1.5 = 24 hours, all of it boosted.
 * - slot 3 is idle.
 *
 * Three full farm runs of exactly three hours ended in the day before, the last one four hours
 * before the export. An ordinary round on the same tier has been running for one hour.
 */
import { decodePlayerInfoSaveBytes } from '../../src/node'

const levels = (length: number, set: Record<number, number>) => Array.from({ length }, (_, index) => set[index] ?? 0)

const GOLDEN_TOWER_BONUS = 60
const GOLDEN_TOWER_DURATION = 61

/** One full farm run: three real hours on tier 7, killed by an enemy. */
export const dueFarmRun = (date: string, coins: number, cells: number, seconds = 10_800) => ({
  Tier: 7, Wave: 2000, BattleDate: date, RealTimeThisRound: seconds, GameplayTimeThisRound: seconds * 4.5,
  CoinsEarnedThisRound: coins, CellsEarnedThisRound: cells, KilledBy: 4,
})

/** When the made-up export is written. */
export const DUE_EXPORTED_AT = '2026-11-27T00:00:00.000Z'

/** The made-up export, with any top-level key replaced or, given `undefined`, left out. */
export function dueExport(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const finishDates = Array.from({ length: 260 }, () => '0001-01-01T00:00:00.000Z')
  finishDates[GOLDEN_TOWER_BONUS] = '2026-11-27T10:00:00.000Z'
  finishDates[GOLDEN_TOWER_DURATION] = '2026-11-28T12:00:00.000Z'
  const base: Record<string, unknown> = {
    ExportVersion: 1,
    ExportedAt: DUE_EXPORTED_AT,
    VersionNumber: 1301,
    DataVersion: 35,
    CurrentTier: 7,
    CurrentWave: 850,
    RoundActiveBool: true,
    /* An ordinary round: the game remembers the Dissonance tab last chosen, here Utility. */
    DissonanceActive: false,
    DissonanceSelected: 3,
    RealTimeThisRound: 3600,
    GameplayTimeThisRound: 16_200,
    CoinsEarnedThisRound: 4e8,
    CellsEarnedThisRound: 900,
    Coins: 5e9,
    Cells: 10_000,
    Medals: 320,
    CurrentWorkshopPreset: 1,
    UltimateWeaponUnlocked: Array.from({ length: 9 }, () => true),
    UpgradeWorkshopLevel: levels(20, { 0: 800 }),
    UpgradeWorkshopDefenseLevel: levels(20, { 0: 1300 }),
    UpgradeWorkshopUtilityLevel: levels(20, {}),
    ResearchLevel: levels(260, { [GOLDEN_TOWER_BONUS]: 13, [GOLDEN_TOWER_DURATION]: 4 }),
    ResearchPercentComplete: levels(260, {}),
    ResearchCompleteDate: finishDates,
    LabsUnlocked: 2,
    LabLevel: [0, 0, 0],
    LabResearchInt: [GOLDEN_TOWER_BONUS, GOLDEN_TOWER_DURATION, 0],
    LabActiveBool: [true, true, false],
    LabSpeedUpSpeed: [2, 1.5, 1],
    LabSpeedUpRemainingSeconds: [3 * 3600, 30 * 3600, 0],
    LeagueID: 3,
    HighestLeague: 3,
    TournamentJoined: true,
    Playing: false,
    TournamentRecords: [
      { TournamentNumber: 399, Date: '2026-11-18T00:00:00.000Z', LeagueID: 2, Wave: 640, Rank: 2 },
      { TournamentNumber: 400, Date: '2026-11-21T00:00:00.000Z', LeagueID: 3, Wave: 512, Rank: 9 },
      { TournamentNumber: 401, Date: '2026-11-25T00:00:00.000Z', LeagueID: 3, Wave: 1, Rank: 0 },
    ],
    LastEventNumber: 101,
    TotalMedalsCurrentEvent: 420,
    EventRecords: [
      { EventNumber: 101, Date: '2026-11-24T04:55:16.931Z', EventName: 'HOWLING_WOLF', Medals: 420, MedalsSpent: 0, RelicsUnlocked: [330] },
    ],
    RelicsUnlocked: levels(350, { 330: 2 }),
    BattleHistory: [
      dueFarmRun('2026-11-26T06:00:00.000Z', 2.4e9, 3000),
      dueFarmRun('2026-11-26T12:00:00.000Z', 3.0e9, 3300),
      dueFarmRun('2026-11-26T20:00:00.000Z', 2.7e9, 3600),
    ],
  }
  const merged = { ...base, ...overrides }
  for (const key of Object.keys(merged)) if (merged[key] === undefined) delete merged[key]
  return merged
}

/** The made-up export decoded, as the save readers take it. */
export function dueSave(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return decodePlayerInfoSaveBytes(Buffer.from(JSON.stringify(dueExport(overrides)))).parsedRoot
}
