/**
 * What a run bought with cash, and how fast its free upgrades came, read back from its record.
 *
 * The account is the Tier 7 one of `fixtures/save/planning-t7.snapshots.json` with module levels made
 * up, as in `survival-kill-speed.test.ts`. The runs are made up too, from the levels they should give.
 */
import { describe, expect, it } from 'vitest'
import planningFixture from '../../fixtures/save/planning-t7.snapshots.json'
import { inRunWorkshopStatValue } from '../../src/mechanics/effective-paths'
import { deathWaveHealthCap } from '../../src/mechanics/survival'
import {
  buildSurvivalState,
  readSurvivalAccount,
  readSurvivalRunFacts,
  survivalBoughtHealthPerWave,
  survivalDefenseTargets,
  survivalFinalHealthLevel,
} from '../../src/save/survival'
import type { SurvivalAccountReading, SurvivalRunFacts } from '../../src/save/survival'

const snapshot = planningFixture.snapshots.at(-1) as unknown as { readers: Record<string, unknown> }
const trimmed = snapshot.readers.readModulesFromSaveRoot as { equipped: Record<string, unknown>[] }
const NAMES: Record<string, string> = { Cannon: 'Bounce Blitzer', Armor: 'Negative Mass Projector', Generator: 'Galaxy Compressor', Core: 'Harmony Conductor' }
const read = readSurvivalAccount({
  ...snapshot,
  readers: {
    ...snapshot.readers,
    readModulesFromSaveRoot: {
      equipped: trimmed.equipped.map(m => ({ ...m, level: 105, rarityLabel: 'Legendary +', mappedName: NAMES[m.category as string] })),
    },
  },
}) as SurvivalAccountReading
const account: SurvivalAccountReading = { ...read, dissonanceWaves: null, labLevels: { ...read.labLevels, death_wave_health: 18 } }
const start = account.workshopLevels.Health
const targets = survivalDefenseTargets(account)
const cap = deathWaveHealthCap(18) - 1

/* A Tier 7 run that ended with Health at `level`, holding `bonus` from Death Wave. */
function run(level: number, more: Record<string, unknown> = {}, bonus = cap): SurvivalRunFacts {
  const value = inRunWorkshopStatValue('Health', level) ?? 0
  return readSurvivalRunFacts({
    battleDate: '2026-12-10T10:00:00.000Z', tier: 7, wave: 4000, realTime: 10_000, damageTaken: 1e12, defensePercentBlocked: 4e12,
    killedBy: 0, totalEnemies: 240_000, totalBasic: 240_000, wavesSkipped: 800, freeDefenseUpgrades: 0,
    /* 0.05% a tagged kill, over the four waves in five that were played. */
    taggedByDeathwave: Math.round(bonus / (0.0005 / 0.8)),
    healthFromDeathWaveThisRound: value * (account.stats?.healthMultiplier ?? 0) * bonus,
    ...more,
  }) as SurvivalRunFacts
}

describe('the Health level a run ended on', () => {
  it.each([start, 2500, 5999, 6000])('reads %i back from the health Death Wave added', (level) => {
    expect(survivalFinalHealthLevel(run(level), account)).toBe(level)
  })

  it('counts the bonus so far when it had not reached its cap', () => {
    expect(survivalFinalHealthLevel(run(2500, {}, 4), account)).toBe(2500)
  })

  it('is null when the record or the account cannot say', () => {
    expect(survivalFinalHealthLevel(run(2500, { taggedByDeathwave: 0 }), account)).toBeNull()
    expect(survivalFinalHealthLevel(run(2500, { healthFromDeathWaveThisRound: 0 }), account)).toBeNull()
    expect(survivalFinalHealthLevel(run(2500), { ...account, stats: null })).toBeNull()
  })
})

describe('the Health a run bought', () => {
  it('is what free upgrades do not account for, spread over the waves', () => {
    const played = run(start + 2000, { freeDefenseUpgrades: 400 * targets })
    expect(survivalBoughtHealthPerWave(played, account, targets)).toBeCloseTo(1600 / 4000, 9)
    expect(survivalBoughtHealthPerWave(run(start), account, targets)).toBe(0)
  })

  it('goes into the state as the median run\'s, and a run that cannot say is not a zero', () => {
    const at = (level: number) => run(start + level)
    const silent = run(start, { healthFromDeathWaveThisRound: 0 })
    const { state } = buildSurvivalState(account, 7, { measureFrom: [at(400), at(1200), at(2000), silent] })
    expect(state.boughtHealthPerWave).toBeCloseTo(1200 / 4000, 9)
    expect(buildSurvivalState(account, 7, { measureFrom: [silent] }).state.boughtHealthPerWave).toBe(0)
  })

  it('takes the rate found with the run\'s own reading over today\'s levels', () => {
    const { state } = buildSurvivalState(account, 7, { measureFrom: [{ ...run(start), boughtHealthPerWave: 0.7 }] })
    expect(state.boughtHealthPerWave).toBe(0.7)
  })
})

describe('free utility upgrades on a run that filled the tab', () => {
  it('come at the defense rate, not at the count over the whole run', () => {
    const long = run(start, { freeDefenseUpgrades: 2800, freeUtilityUpgrades: 1600 })
    const { state } = buildSurvivalState(account, 7, { measureFrom: [long] })
    /* This account's two chances are the same: both upgrades are maxed. */
    expect(state.freeUpgrades.defenseChance).toBeCloseTo(0.7, 9)
    expect(state.freeUpgrades.utilityChance).toBeCloseTo(0.7, 9)
  })
})
