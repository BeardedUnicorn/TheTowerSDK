/**
 * The tournament survival model from a save: what it reads of an account, and that it refuses to
 * predict from nothing.
 */
import { describe, expect, it } from 'vitest'
import { inRunWorkshopStatValue } from '../../src/mechanics/effective-paths/workshop-values'
import {
  buildTournamentSurvivalState,
  calibrateTournamentFromHistory,
  readSurvivalRunFacts,
  readTournamentAccount,
  simulateTournamentRunFromSave,
  tournamentEffectiveDamage,
  tournamentHealthMultiplier,
  tournamentKillSplit,
  tournamentLeagueForTier,
  tournamentRunsBeforeLatest,
  tournamentRunStrength,
} from '../../src/save/survival'

const WORKSHOP = {
  'Damage': 2400, 'Health': 3700, 'Defense Percent': 99, 'Recovery Amount': 100, 'Max Recovery': 130,
  'Package Chance': 60, 'Lifesteal': 80, 'Death Defy': 75,
}
const card = (slug: string, level: number) => ({ slug, level })
const run = (battleDate: string, tier: number, wave: number, cellsEarned: number, over: object = {}) => ({
  battleDate, tier, wave, cellsEarned, isTournament: true, killedBy: 0, realTime: 800,
  damageTaken: 1.8e12, defensePercentBlocked: 4.3e12, recoveryPackages: 71, recoveryPackagesRegen: 7e11,
  wavesSkipped: Math.floor(wave / 10) * 9 - 10, taggedByDeathwave: 190, secondWindsUsed: 1, demonModesUsed: 1,
  totalBasic: 6269, totalFast: 1267, totalTank: 1287, totalRanged: 864, totalProtector: 48, totalEnemies: 9807,
  destroyedByProjectiles: 6223, projectilesDamage: 5.9e17, orbDamage: 4.2e17, thornDamage: 8.5e16, ...over,
})
const RUNS = [run('2026-12-16T22:22:06.218Z', 5, 936, 54.3), run('2026-12-19T02:54:41.942Z', 8, 634, 52.2)]

function snapshot(over: { runs?: object[], workshop?: object, readers?: object } = {}) {
  return {
    meta: { exportedAt: '2026-12-19T02:57:00.000Z' },
    runs: over.runs ?? RUNS,
    readers: {
      readWorkshopFromSaveRoot: over.workshop ?? { active: { levels: WORKSHOP, enhancementLevels: {} }, presets: [] },
      readCardsFromSaveRoot: {
        presetNames: ['Farm', 'Tournament'],
        equippedCards: [card('coins', 7)],
        cards: ['hp', 'def', 'rpc', 'coins'].map(slug => card(slug, 7)).concat([card('sw', 4), card('dm', 4)]),
        presetSlots: [card('hp', 7), card('def', 7), card('rpc', 7), card('sw', 4), card('dm', 4)]
          .map((slot, slotIndex) => ({ presetIndex: 1, slotIndex, card: slot })),
      },
      readLabsFromSaveRoot: { researches: [
        { slug: 'health', level: 38 }, { slug: 'defense', level: 18 }, { slug: 'death_wave_health', level: 18 },
        { slug: 'package_after_boss', level: 1 },
      ] },
      /* Six claimed relics worth 15% health, and one not claimed. */
      readRelicsFromSaveRoot: { relics: [
        ...[34, 74, 204, 264, 288].map(index => ({ index, stat: 'TowerHealth', benefit: 0.02, unlocked: true, state: 'unlocked' })),
        { index: 253, stat: 'TowerHealth', benefit: 0.05, unlocked: true, state: 'unlocked' },
        { index: 1, stat: 'TowerHealth', benefit: 0.05, unlocked: false, state: 'locked' },
      ] },
      readModulesFromSaveRoot: { equipped: [{ category: 'Armor', role: 'primary', rarityLabel: 'Legendary +', level: 100, effects: [], mappedName: 'Nano Intercept' }] },
      readCurrentRunFromSaveRoot: { cellsSoFar: 52 },
      readInRunLevelsFromSaveRoot: { rows: [
        { stat: 'Health', gained: 808 }, { stat: 'Max Recovery', gained: 279 }, { stat: 'Damage', gained: 531 },
      ] },
      ...over.readers,
    },
  }
}

describe('readTournamentAccount', () => {
  it('resolves max health to what the game showed: 9.13B at Health 3,700 with the Health lab at 38', () => {
    const account = readTournamentAccount(snapshot())!
    const maxHealth = inRunWorkshopStatValue('Health', 3700)! * tournamentHealthMultiplier(account)
    expect(maxHealth / 9.13e9).toBeGreaterThan(0.995)
    expect(maxHealth / 9.13e9).toBeLessThan(1.005)
  })

  it('takes the Tournament card preset over the cards now equipped', () => {
    expect(readTournamentAccount(snapshot())!.equippedCards.map(c => c.slug)).toEqual(['hp', 'def', 'rpc', 'sw', 'dm'])
  })

  it('counts the Tournament preset\'s Health card whatever is equipped when the reading is taken', () => {
    const equipped = (slug: string) => {
      const source = snapshot()
      source.readers.readCardsFromSaveRoot.equippedCards = [card(slug, 7)]
      return tournamentHealthMultiplier(readTournamentAccount(source)!)
    }
    expect(equipped('coins')).toBe(equipped('hp'))
  })

  it('falls back to the equipped cards and says so', () => {
    const account = readTournamentAccount(snapshot({ readers: {
      readCardsFromSaveRoot: { presetNames: ['Farm'], equippedCards: [card('hp', 3)], presetSlots: [] },
    } }))!
    expect(account.equippedCards).toEqual([card('hp', 3)])
    expect(account.warnings.join()).toContain('no card preset is named for tournaments')
  })

  it('does not take a Dissonant workshop preset for the one tournaments are played with', () => {
    const account = readTournamentAccount(snapshot({ workshop: {
      active: { levels: { ...WORKSHOP, 'Package Chance': 0, 'Health': 3450 }, enhancementLevels: {} },
      presets: [{ levels: { ...WORKSHOP, 'Package Chance': 0 } }, { levels: WORKSHOP, enhancementLevels: {} }],
    } }))!
    expect(account.workshopLevels.Health).toBe(3700)
    expect(account.warnings.join()).toContain('no Utility levels')
  })

  it('returns null without a workshop', () => {
    expect(readTournamentAccount({})).toBeNull()
    expect(readTournamentAccount(null)).toBeNull()
  })
})

describe('tournament state', () => {
  it('counts a Health lab level, and gives a tournament no perks', () => {
    const account = readTournamentAccount(snapshot())!
    const at = (health: number) =>
      buildTournamentSurvivalState({ ...account, labLevels: { ...account.labLevels, health } }, 'Platinum').state.bonuses.healthMultiplier
    expect(at(48) / at(38)).toBeCloseTo((1 + 0.03 * 48) / (1 + 0.03 * 38), 10)
  })

  it('counts an assist Cannon module in the tower\'s damage, and says what it leaves out', () => {
    const slot = { category: 'Cannon', role: 'assist', rarityLabel: 'Ancestral', level: 101, effects: [18], mappedName: null }
    const read = (levels: object) => readTournamentAccount(snapshot({ readers: { readModulesFromSaveRoot: { equipped: [{ ...slot, ...levels }] } } }))!
    const none = tournamentEffectiveDamage(readTournamentAccount(snapshot())!, null)
    const at = (stones: number) => read({ assistMainEfficiencyLevel: stones, assistSubstatEfficiencyLevel: 0 })
    expect(tournamentEffectiveDamage(at(0), null)).toBeGreaterThan(none)
    expect(tournamentEffectiveDamage(at(30), null)).toBeGreaterThan(tournamentEffectiveDamage(at(0), null))
    expect(at(0).warnings.join()).toContain('its unique effect is left out')
    expect(at(0).warnings.join()).not.toContain('not recorded')
    /* A reading stored before those levels were kept, or one that holds only one of them. */
    expect(tournamentEffectiveDamage(read({}), null)).toBe(none)
    expect(read({}).warnings.join()).toContain('efficiencies are not recorded')
    expect(read({ assistMainEfficiencyLevel: 5 }).warnings.join()).toContain('efficiencies are not recorded')
  })

  it('carries the saves of the card preset and names what it leaves out', () => {
    const built = buildTournamentSurvivalState(readTournamentAccount(snapshot())!, 'Platinum', { conditions: ['Orb Resistance', 'More Enemies'] })
    expect(built.state.tier).toBe(8)
    expect(built.state.tournament).toMatchObject({ league: 'Platinum', secondWindSeconds: 25, demonModeSeconds: 240 })
    expect(built.warnings.join()).toContain('conditions not modelled: Orb Resistance')
  })
})

describe('readSurvivalRunFacts', () => {
  it('reads a tournament only when asked for one', () => {
    expect(readSurvivalRunFacts(RUNS[0]!)).toBeNull()
    expect(readSurvivalRunFacts(RUNS[0]!, 'tournament')?.wave).toBe(936)
    expect(readSurvivalRunFacts({ ...RUNS[0]!, isTournament: false }, 'tournament')).toBeNull()
  })
})

describe('calibrateTournamentFromHistory', () => {
  it('fits both leagues together and carries the levels the last run gained', () => {
    const save = snapshot()
    const fit = calibrateTournamentFromHistory({ save, seeds: 4 })!
    expect(fit.runsUsed).toBe(2)
    expect(fit.perRun.map(r => r.league)).toEqual(['Gold', 'Platinum'])
    expect(fit.growth?.runDate).toBe('2026-12-19T02:54:41.942Z')
    expect(fit.growth?.perWave.Health).toBeCloseTo(808 / 634, 10)
    expect(fit.calibration.healthScale).toBe(1)

    const predicted = simulateTournamentRunFromSave({ save, league: 'Platinum', fit, seeds: 20 })!
    expect(predicted.league).toBe('Platinum')
    expect(predicted.deathWave.median).toBeGreaterThan(300)
    expect(predicted.warnings.join()).toContain('kill speed is the tower\'s own shots')
  })

  it('gives a second opinion only when asked, and only when the runs record damage by source', () => {
    const save = snapshot()
    expect(calibrateTournamentFromHistory({ save, seeds: 2 })!.second).toBeNull()
    const fit = calibrateTournamentFromHistory({ save, seeds: 2, secondOpinion: true })!
    expect(fit.second!.perRun).toHaveLength(2)
    expect(Object.keys(fit.second!.strengthByRun)).toEqual(['2026-12-16T22:22:06.218Z', '2026-12-19T02:54:41.942Z'])

    const plain = snapshot({ runs: RUNS.map(({ orbDamage, ...rest }) => { void orbDamage; return rest }) })
    const without = calibrateTournamentFromHistory({ save: plain, seeds: 2, secondOpinion: true })!
    expect(without.second).toBeNull()
    expect(without.warnings.join()).toContain('no second opinion')
  })

  it('refuses to fit without a finished tournament run', () => {
    expect(calibrateTournamentFromHistory({ save: snapshot({ runs: [] }) })).toBeNull()
    expect(calibrateTournamentFromHistory({ save: snapshot({ runs: [{ ...RUNS[0]!, killedBy: 99 }] }) })).toBeNull()
    expect(calibrateTournamentFromHistory({ save: null })).toBeNull()
  })
})

describe('tournamentKillSplit', () => {
  const facts = RUNS.map(record => readSurvivalRunFacts(record, 'tournament')!)
  const split = (strength: number, atEnd: number) =>
    tournamentKillSplit(facts, strength, Object.fromEntries(facts.map(run => [run.runDate, atEnd])), tournamentLeagueForTier)

  it('scales what follows Damage with the tower, and leaves what takes shares of health alone', () => {
    const now = split(100, 100)!
    const stronger = split(200, 100)!
    expect(stronger.effectiveDamage / now.effectiveDamage).toBeCloseTo(2, 10)
    expect(stronger.healthShareKillRate).toBe(now.healthShareKillRate)
  })

  it('takes a run as played by the tower it had become, not the one it began with', () => {
    expect(split(100, 1000)!.effectiveDamage).toBeCloseTo(split(100, 100)!.effectiveDamage / 10, 0)
    const account = readTournamentAccount(snapshot())!
    const growth = { runDate: '', perWave: { Damage: 1 } }
    expect(tournamentRunStrength(account, growth, 600)).toBeGreaterThan(tournamentRunStrength(account, growth, 1))
    expect(tournamentRunStrength(account, null, 600)).toBe(tournamentRunStrength(account, growth, 1))
  })

  it('is null when most runs do not split their damage', () => {
    expect(tournamentKillSplit(facts.map(run => ({ ...run, damageBySource: null })), 1, {}, tournamentLeagueForTier)).toBeNull()
  })

  it('measures a plan from every tournament but the league\'s latest, which the fit starts from', () => {
    expect(tournamentRunsBeforeLatest(facts, 'Platinum').map(run => run.wave)).toEqual([936])
    expect(tournamentRunsBeforeLatest(facts, 'Champion')).toHaveLength(2)
    expect(tournamentRunsBeforeLatest(facts.slice(1), 'Platinum')).toHaveLength(1)
  })
})
