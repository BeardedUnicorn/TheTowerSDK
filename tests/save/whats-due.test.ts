/**
 * `readWhatIsDueFromSave` on a made-up account (`tests/helpers/whats-due-fixture.ts`), where every
 * expected time is worked out by hand in that file's header. Each test pins one of the ways a
 * check-in has been misread: a boosted lab's finish, an absent round flag, a tournament record
 * that is not a result.
 */
import { describe, expect, it } from 'vitest'
import { labCoinCostToReachLevel } from '../../src/mechanics'
import { readCurrenciesFromSaveRoot, readWhatIsDueFromSave, toExportSnapshot } from '../../src/save'
import { DUE_EXPORTED_AT, dueFarmRun, dueSave } from '../helpers/whats-due-fixture'

const ZONE = 'America/Denver'
const due = (overrides: Record<string, unknown> = {}, options: Record<string, unknown> = {}) =>
  readWhatIsDueFromSave({ save: dueSave(overrides), timeZone: ZONE, ...options })!
const kinds = (answer: ReturnType<typeof due>) => answer.due.map(item => item.kind)

describe('the export and the clock', () => {
  it('writes every moment as UTC, as local text and as hours from now', () => {
    const answer = due()
    expect(answer.export.at).toEqual({ utc: DUE_EXPORTED_AT, local: 'Thu, Nov 26, 5:00 PM MST', hoursFromNow: 0 })
    expect(answer.export.ageHours).toBeNull()
    expect(answer.export.gameBuild).toBe(1301)
    expect(answer.horizon).toEqual({ hours: 24, until: { utc: '2026-11-28T00:00:00.000Z', local: 'Fri, Nov 27, 5:00 PM MST', hoursFromNow: 24 } })
    expect(answer.timeZone).toBe(ZONE)
  })

  it('counts the export\'s age and every hour to `asOf`, and keeps what ran out in between', () => {
    const answer = due({}, { asOf: '2026-11-27T04:00:00.000Z' })
    expect(answer.export.ageHours).toBe(4)
    expect(answer.export.at.hoursFromNow).toBe(-4)
    expect(answer.now.utc).toBe('2026-11-27T04:00:00.000Z')
    // The horizon runs from `asOf`, so it ends four hours later than the export's own day.
    expect(answer.horizon.until.utc).toBe('2026-11-28T04:00:00.000Z')
    // The 2x boost ran out three hours after the export: an hour ago, and still listed.
    const lapse = answer.due.find(item => item.kind === 'boost-lapses' && item.slot === 1)
    expect(lapse?.at).toMatchObject({ utc: '2026-11-27T03:00:00.000Z', hoursFromNow: -1 })
    expect(answer.warnings.join(' ')).toMatch(/export is 4 hours old/)
  })

  it('says so when no time zone is given, and leaves local text out for one it does not know', () => {
    const utc = readWhatIsDueFromSave({ save: dueSave() })!
    expect(utc.timeZone).toBe('UTC')
    expect(utc.export.at.local).toBe('Fri, Nov 27, 12:00 AM UTC')
    expect(utc.warnings).toContain('no time zone was given, so local times are in UTC')
    const unknown = readWhatIsDueFromSave({ save: dueSave(), timeZone: 'Mars/Olympus' })!
    expect(unknown.export.at.local).toBeNull()
    expect(unknown.export.at.utc).toBe(DUE_EXPORTED_AT)
    expect(unknown.warnings.join(' ')).toMatch(/Mars\/Olympus.*not one this runtime knows/)
  })

  it('answers a shorter horizon with less, and refuses one it cannot answer by falling back', () => {
    const short = due({}, { horizonHours: 2 })
    // Only the round's likely end falls inside two hours; the boost lapses at three.
    expect(kinds(short)).toEqual(['lab-slot-idle', 'tournament-joined', 'run-likely-ends'])
    expect(due({}, { horizonHours: -5 }).horizon.hours).toBe(24)
    expect(due({}, { horizonHours: 5000 }).horizon.hours).toBe(168)
  })

  it('returns null for something that is not a save, and for a save with no export time', () => {
    expect(readWhatIsDueFromSave({ save: null })).toBeNull()
    expect(readWhatIsDueFromSave({ save: dueSave({ ExportedAt: undefined }) })).toBeNull()
  })
})

describe('the tower', () => {
  it('reports a round in progress with its start, its earnings and its likely end', () => {
    const { tower } = due()
    expect(tower.state).toBe('running')
    expect(tower.run).toMatchObject({ tier: 7, wave: 850, realHours: 1, coinsSoFar: 4e8, cellsSoFar: 900, likelyEndRuns: 3 })
    // One real hour played, so it began an hour before the export at the latest.
    expect(tower.run?.beganAt?.utc).toBe('2026-11-26T23:00:00.000Z')
    // Each of the three full farm runs took three hours: start plus three.
    expect(tower.run?.likelyEndsAt).toEqual({ utc: '2026-11-27T02:00:00.000Z', local: 'Thu, Nov 26, 7:00 PM MST', hoursFromNow: 2 })
    expect(tower.hoursSinceLastRun).toBeNull()
    expect(tower.medianFarmRunHours).toBe(3)
  })

  it('takes the likely end from the median run, not the mean', () => {
    const runs = [
      dueFarmRun('2026-11-25T10:00:00.000Z', 2e9, 3000, 7200),
      dueFarmRun('2026-11-26T02:00:00.000Z', 2e9, 3000, 14_400),
      dueFarmRun('2026-11-26T20:00:00.000Z', 2e9, 3000, 36_000),
    ]
    // Two, four and ten hours: the median is four, the mean five and a third.
    expect(due({ BattleHistory: runs }).tower.run?.likelyEndsAt?.utc).toBe('2026-11-27T03:00:00.000Z')
  })

  it('reports a Dissonant round as one, and gives it no end dated from farm runs', () => {
    const answer = due({ DissonanceActive: true, DissonanceSelected: 3, CoinsEarnedThisRound: 300, CellsEarnedThisRound: 600 })
    expect(answer.tower.state).toBe('running')
    expect(answer.tower.run).toMatchObject({ dissonant: true, dissonanceDisables: 'utility', likelyEndsAt: null, likelyEndRuns: 0, coinsSoFar: 300 })
    expect(kinds(answer)).not.toContain('run-likely-ends')
    expect(answer.warnings.join(' ')).toMatch(/round in progress is a Dissonant run with Utility disabled: it is not a farm run/)
    // Its hour is not an hour of income: nine hours of farm runs that day, where an ordinary round makes it ten.
    expect(answer.tower.hoursPerDay).toBe(9)
    expect(answer.boosts.cellsPerDay?.median).toBeCloseTo(9900, 6)
    expect(due().tower.hoursPerDay).toBe(10)
    // The four tabs, by the number run records give them.
    const disabled = (selected: number) => due({ DissonanceActive: true, DissonanceSelected: selected }).tower.run?.dissonanceDisables
    expect([1, 2, 3, 4].map(disabled)).toEqual(['attack', 'defense', 'utility', 'uw'])
    expect(due({ DissonanceActive: true, DissonanceSelected: 0 }).tower.run).toMatchObject({ dissonant: true, dissonanceDisables: null, likelyEndsAt: null })
  })

  it('does not take the remembered Dissonance tab for a Dissonant round', () => {
    // The fixture's ordinary round carries DissonanceSelected 3 with the flag off, as the game writes it.
    const ordinary = due()
    expect(ordinary.tower.run).toMatchObject({ dissonant: false, dissonanceDisables: null })
    expect(ordinary.tower.run?.likelyEndsAt?.utc).toBe('2026-11-27T02:00:00.000Z')
    expect(ordinary.warnings.join(' ')).not.toMatch(/Dissonant/)
    // An export from before the flag does not say, and is dated as before.
    const silent = due({ DissonanceActive: undefined, DissonanceSelected: undefined })
    expect(silent.tower.run).toMatchObject({ dissonant: null, dissonanceDisables: null })
    expect(silent.tower.run?.likelyEndsAt?.utc).toBe('2026-11-27T02:00:00.000Z')
    // The flag stays set after a Dissonant run ends: with no round active it describes nothing.
    const ended = due({ RoundActiveBool: false, DissonanceActive: true })
    expect(ended.tower).toMatchObject({ state: 'idle', run: null, hoursPerDay: 9 })
    expect(ended.warnings.join(' ')).not.toMatch(/Dissonant/)
  })

  it('reports an idle tower with the hour the last run ended and the hours since', () => {
    const answer = due({ RoundActiveBool: false })
    expect(answer.tower.state).toBe('idle')
    expect(answer.tower.run).toBeNull()
    expect(answer.tower.lastRun).toMatchObject({ endedAt: { utc: '2026-11-26T20:00:00.000Z', hoursFromNow: -4 }, kind: 'farm', coins: 2.7e9, cells: 3600, realHours: 3 })
    expect(answer.tower.hoursSinceLastRun).toBe(4)
    expect(answer.due[0]).toMatchObject({ kind: 'tower-idle', at: null })
    expect(answer.due[0]!.what).toBe('No round is active: the last run ended Thu, Nov 26, 1:00 PM MST, 4 hours ago.')
    // Idle hours are counted to `asOf`, not to the export.
    expect(due({ RoundActiveBool: false }, { asOf: '2026-11-27T06:30:00.000Z' }).tower.hoursSinceLastRun).toBe(10.5)
  })

  it('does not call the tower idle when the export does not say', () => {
    const answer = due({ RoundActiveBool: undefined })
    expect(answer.tower.state).toBe('unknown')
    expect(answer.tower.roundActive).toBeNull()
    expect(answer.tower.run).toBeNull()
    expect(answer.tower.hoursSinceLastRun).toBe(4)
    expect(kinds(answer)).toContain('tower-unknown')
    expect(kinds(answer)).not.toContain('tower-idle')
    expect(answer.unknown.map(entry => entry.topic)).toContain('round-active')
    // With the flag present nothing about the round is unknown.
    expect(due().unknown.map(entry => entry.topic)).not.toContain('round-active')
  })

  it('lists what the last full farm runs earned, newest first', () => {
    expect(due().tower.recentFarmRuns.map(run => [run.endedAt.utc, run.coins, run.cells, run.realHours, run.coinsPerHour])).toEqual([
      ['2026-11-26T20:00:00.000Z', 2.7e9, 3600, 3, 0.9e9],
      ['2026-11-26T12:00:00.000Z', 3.0e9, 3300, 3, 1.0e9],
      ['2026-11-26T06:00:00.000Z', 2.4e9, 3000, 3, 0.8e9],
    ])
  })
})

describe('the lab slots', () => {
  it('counts the slots owned and names the idle one', () => {
    const { labs } = due()
    expect(labs).toMatchObject({ queueKnown: true, slotsOwned: 3, idleSlots: [3] })
    expect(labs.slots.map(slot => [slot.slot, slot.slotIndex, slot.state, slot.lab, slot.toLevel])).toEqual([
      [1, 0, 'researching', 'Golden Tower Bonus', 14],
      [2, 1, 'researching', 'Golden Tower Duration', 5],
      [3, 2, 'idle', null, null],
    ])
    expect(due().due[0]).toEqual({ kind: 'lab-slot-idle', at: null, slot: 3, what: 'Lab slot 3 is idle.' })
  })

  it('gives a boosted lab\'s finish with the boost counted, beside what the Labs screen shows', () => {
    const [first, second] = due().labs.slots
    // Ten unboosted hours, three of them at 2x: seven hours, not ten.
    expect(first!.finishesAt).toEqual({ utc: '2026-11-27T07:00:00.000Z', local: 'Fri, Nov 27, 12:00 AM MST', hoursFromNow: 7 })
    expect(first!.finishesAtUnboosted?.utc).toBe('2026-11-27T10:00:00.000Z')
    expect(first!.boost).toBe(2)
    // Thirty-six unboosted hours under a 1.5x boost that outlasts them: twenty-four.
    expect(second!.finishesAt?.utc).toBe('2026-11-28T00:00:00.000Z')
    expect(second!.finishesAtUnboosted?.utc).toBe('2026-11-28T12:00:00.000Z')
  })

  it('gives an unboosted lab the same finish both ways', () => {
    const [first] = due({ LabSpeedUpSpeed: [1, 1, 1], LabSpeedUpRemainingSeconds: [0, 0, 0] }).labs.slots
    expect(first!.finishesAt?.utc).toBe('2026-11-27T10:00:00.000Z')
    expect(first!.finishesAtUnboosted?.utc).toBe('2026-11-27T10:00:00.000Z')
    expect(first!.boost).toBe(1)
  })

  it('prices the next level after the Labs Coin Discount, and says research is permanent', () => {
    const plain = due().labs.slots[0]!
    expect(plain.nextLevel).toEqual({ level: 15, coins: labCoinCostToReachLevel('golden_tower_bonus', 15) })
    expect(plain.permanent).toBe(true)
    // Labs Coin Discount is research 35; ten levels of it lower the price.
    const levels = Array.from({ length: 260 }, (_, index) => ({ 35: 10, 60: 13, 61: 4 } as Record<number, number>)[index] ?? 0)
    const discounted = due({ ResearchLevel: levels }).labs.slots[0]!
    expect(discounted.nextLevel?.coins).toBe(labCoinCostToReachLevel('golden_tower_bonus', 15, { coinDiscountLabLevel: 10 }))
    expect(discounted.nextLevel!.coins).toBeLessThan(plain.nextLevel!.coins)
    const finish = due().due.find(item => item.kind === 'lab-finishes' && item.slot === 1)
    expect(finish?.what).toBe('Slot 1: Golden Tower Bonus 14 finishes. Level 15 costs 2.14B coins. Research is permanent.')
  })

  it('calls no slot idle when the export leaves the lab queue out', () => {
    const answer = due({ LabResearchInt: undefined, LabActiveBool: undefined })
    expect(answer.labs).toEqual({ queueKnown: false, slotsOwned: 3, idleSlots: [], slots: [] })
    expect(kinds(answer)).not.toContain('lab-slot-idle')
    expect(answer.unknown.map(entry => entry.topic)).toContain('lab-queue')
  })
})

describe('the boosts', () => {
  it('lists each boost with when it lapses and what a renewal costs', () => {
    const { boosts } = due()
    expect(boosts.slots.map(slot => [slot.slot, slot.multiplier, slot.lapsesAt.utc, slot.lapsesInsideHorizon, slot.renewal])).toEqual([
      [1, 2, '2026-11-27T03:00:00.000Z', true, { cellsPerHour: 100, cellsPerDay: 2400 }],
      [2, 1.5, '2026-11-28T06:00:00.000Z', false, { cellsPerHour: 15, cellsPerDay: 360 }],
    ])
    expect(boosts.cellsPerDayToHoldAll).toBe(2760)
  })

  it('puts only the boost lapsing inside the horizon on the clock, with its price marked unverified', () => {
    const answer = due()
    const lapses = answer.due.filter(item => item.kind === 'boost-lapses')
    expect(lapses).toHaveLength(1)
    expect(lapses[0]).toMatchObject({ slot: 1, at: { utc: '2026-11-27T03:00:00.000Z', local: 'Thu, Nov 26, 8:00 PM MST', hoursFromNow: 3 } })
    expect(lapses[0]!.what).toBe('Slot 1: the 2x boost lapses. A day at 2x costs 2,400 cells (price not confirmed in game).')
    expect(answer.boosts).toMatchObject({ priceSource: 'default', pricesVerified: false })
    expect(answer.unknown.map(entry => entry.topic)).toEqual(expect.arrayContaining(['boost-prices', 'boost-auto-renew']))
    // A longer horizon reaches the second boost, thirty hours out.
    expect(due({}, { horizonHours: 36 }).due.filter(item => item.kind === 'boost-lapses').map(item => item.slot)).toEqual([1, 2])
  })

  it('sets the renewals due against the cell balance and a day\'s cell income from the runs', () => {
    const { boosts } = due()
    // 1,000, 1,100 and 1,200 cells an hour over ten hours in runs that day: 11,000 at the median.
    expect(boosts.cellsPerDay?.median).toBeCloseTo(11_000, 6)
    expect(boosts.cells).toBe(10_000)
    expect(boosts.renewalsDue).toEqual({ slots: [1], cellsForADay: 2400, coveredByBalance: true, coveredByDayIncome: true })
    const poor = due({ Cells: 500, LabSpeedUpSpeed: [3, 1.5, 1] }).boosts
    // A day at 3x is 20,160 cells: more than the 500 on hand and more than a day brings in.
    expect(poor.renewalsDue).toEqual({ slots: [1], cellsForADay: 20_160, coveredByBalance: false, coveredByDayIncome: false })
  })

  it('uses the prices the player read in game when given, and then calls them verified', () => {
    const { boosts, unknown, due: items } = due({}, { cellsPerHourByMultiplier: { '1.5': 12, '2': 80 } })
    expect(boosts).toMatchObject({ priceSource: 'given', pricesVerified: true })
    expect(boosts.slots.map(slot => slot.renewal)).toEqual([{ cellsPerHour: 80, cellsPerDay: 1920 }, { cellsPerHour: 12, cellsPerDay: 288 }])
    expect(items.find(item => item.kind === 'boost-lapses')?.what).toBe('Slot 1: the 2x boost lapses. A day at 2x costs 1,920 cells.')
    expect(unknown.map(entry => entry.topic)).not.toContain('boost-prices')
    // A multiplier the given table lacks has no price, and none is made up for it.
    expect(due({}, { cellsPerHourByMultiplier: { '1.5': 12 } }).boosts.slots[0]!.renewal).toBeNull()
  })

  it('does not read cell income from the cycle counter that counts boost spending', () => {
    // The cycle counter holds nine billion cells here. Were income read from it, a 3x renewal would be covered.
    const overrides = { Cells: 500, LabSpeedUpSpeed: [3, 1.5, 1], CurrencyEarnedThisCycle: { currencies: { cells: 9e9 } } }
    expect(readCurrenciesFromSaveRoot(dueSave(overrides))?.earnedThisCycle.cells).toBe(9e9)
    const answer = due(overrides)
    expect(answer.boosts.cellsPerDay?.median).toBeCloseTo(11_000, 6)
    expect(answer.boosts.renewalsDue.coveredByDayIncome).toBe(false)
  })
})

describe('the tournament and the event', () => {
  it('reports an open tournament as open, and the last result in the present league', () => {
    const { tournament } = due()
    expect(tournament).toMatchObject({ league: 'Platinum', joined: true, playing: false, promotesAtOrAbove: 4, demotesAtOrBelow: 25 })
    // Tournament 401 reads wave 1, rank 0: it is open, and neither figure is passed on.
    expect(tournament!.open).toEqual({ number: 401, date: expect.objectContaining({ utc: '2026-11-25T00:00:00.000Z' }), league: 'Platinum' })
    // The newest ended one in Platinum, not the Gold result before it and not the open one.
    expect(tournament!.lastResult).toMatchObject({ number: 400, league: 'Platinum', wave: 512, rank: 9 })
    expect(due().due.find(item => item.kind === 'tournament-joined')?.at).toBeNull()
  })

  it('finds the newest tournaments by date, whatever order the save lists them in', () => {
    const records = [
      { TournamentNumber: 401, Date: '2026-11-25T00:00:00.000Z', LeagueID: 3, Wave: 1, Rank: 0 },
      { TournamentNumber: 400, Date: '2026-11-21T00:00:00.000Z', LeagueID: 3, Wave: 512, Rank: 9 },
      { TournamentNumber: 398, Date: '2026-11-14T00:00:00.000Z', LeagueID: 3, Wave: 480, Rank: 14 },
    ]
    const { tournament } = due({ TournamentRecords: records })
    expect(tournament!.open?.number).toBe(401)
    expect(tournament!.lastResult).toMatchObject({ number: 400, rank: 9 })
  })

  it('dates the last and the next tournament start from the game\'s schedule', () => {
    // The export is written on a Friday: Wednesday the 25th before it, Saturday the 28th after.
    const { tournament } = due({}, { asOf: '2026-11-27T12:00:00.000Z' })
    expect(tournament!.lastOpenedAt).toMatchObject({ utc: '2026-11-25T00:00:00.000Z', hoursFromNow: -60 })
    expect(tournament!.nextOpensAt).toMatchObject({ utc: '2026-11-28T00:00:00.000Z', hoursFromNow: 12 })
    expect(kinds(due({}, { asOf: '2026-11-27T12:00:00.000Z' }))).toContain('tournament-opens')
    expect(kinds(due({}, { horizonHours: 6 }))).not.toContain('tournament-opens')
  })

  it('has no last result in a league never finished in, and asks about entry when not joined', () => {
    const answer = due({ LeagueID: 4, TournamentJoined: false })
    expect(answer.tournament).toMatchObject({ league: 'Champion', joined: false, lastResult: null })
    expect(kinds(answer)).not.toContain('tournament-joined')
    expect(answer.unknown.map(entry => entry.topic)).toEqual(expect.arrayContaining(['tournament-cutoffs', 'tournament-entry']))
  })

  it('gives the event\'s medals and open relics', () => {
    const { event } = due()
    expect(event).toMatchObject({ name: 'Howling Wolf', number: 101, medalsThisEvent: 420, medalsUnspent: 320 })
    // Wolf Paw (350) is held. 420 medals earned leave 130, 280 and 680 to the other three.
    expect(event!.earnTrackOpen.map(relic => [relic.relic, relic.medals, relic.medalsShort, relic.needsEventPass])).toEqual([
      ['Fang Amulet', 550, 130, true],
      ['Midnight Forest', 700, 280, false],
      ['Lycan Essence', 1100, 680, true],
    ])
    expect(event!.earnTrackOpen.every(relic => !relic.reached)).toBe(true)
  })

  it('dates the event from its number, and puts its end on the clock when the horizon reaches it', () => {
    // Event 101 runs from 2026-11-24 to 2026-12-08: eleven days after the export, 264 hours.
    const answer = due()
    expect(answer.event!.startedAt).toMatchObject({ utc: '2026-11-24T00:00:00.000Z', hoursFromNow: -72 })
    expect(answer.event!.endsAt).toEqual({ utc: '2026-12-08T00:00:00.000Z', local: 'Mon, Dec 7, 5:00 PM MST', hoursFromNow: 264 })
    expect(kinds(answer)).not.toContain('event-ends')
    expect(answer.unknown.map(entry => entry.topic)).not.toContain('event-end')
    // Read eighteen hours before the end, a day's horizon reaches it.
    const near = due({}, { asOf: '2026-12-07T06:00:00.000Z' })
    expect(near.due.filter(item => item.kind === 'event-ends')).toEqual([{
      kind: 'event-ends',
      at: { utc: '2026-12-08T00:00:00.000Z', local: 'Mon, Dec 7, 5:00 PM MST', hoursFromNow: 18 },
      what: 'The Howling Wolf event ends, going by its number (101): medals earned after that count toward the next event\'s relics.',
    }])
  })

  it('gives the event no end, and asks, when its record does not fit its number', () => {
    // Numbered 99, whose fortnight closed on 2026-11-10, with a record updated two weeks later.
    const answer = due({
      EventRecords: [{ EventNumber: 99, Date: '2026-11-24T04:55:16.931Z', EventName: 'HOWLING_WOLF', Medals: 420, MedalsSpent: 0, RelicsUnlocked: [330] }],
    })
    expect(answer.event).toMatchObject({ number: 99, startedAt: null, endsAt: null })
    expect(kinds(answer)).not.toContain('event-ends')
    expect(answer.unknown.map(entry => entry.topic)).toContain('event-end')
  })

  it('puts a relic that is reached and not held on the list, as waiting to be claimed', () => {
    // Wolf Paw takes 350 medals; 420 are earned, and here neither the relic list nor the event's record holds it.
    const unclaimed = {
      RelicsUnlocked: Array.from({ length: 350 }, () => 0),
      EventRecords: [{ EventNumber: 101, Date: '2026-11-24T04:55:16.931Z', EventName: 'HOWLING_WOLF', Medals: 420, MedalsSpent: 0, RelicsUnlocked: [] }],
    }
    const answer = due(unclaimed)
    expect(answer.event!.earnTrackOpen.map(relic => [relic.relic, relic.medalsShort, relic.reached])).toEqual([
      ['Wolf Paw', 0, true], ['Fang Amulet', 130, false], ['Midnight Forest', 280, false], ['Lycan Essence', 680, false],
    ])
    expect(answer.due.filter(item => item.kind === 'relic-reached')).toEqual([{
      kind: 'relic-reached',
      at: null,
      what: 'Wolf Paw is reached in the Howling Wolf event (350 medals earned in it) and the export does not show it as held: it is waiting to be claimed.',
    }])
    // Already so, hence before anything on the clock.
    expect(kinds(answer).indexOf('relic-reached')).toBeLessThan(kinds(answer).indexOf('run-likely-ends'))
    // Held, as in the fixture: nothing to claim.
    expect(kinds(due())).not.toContain('relic-reached')
  })

  it('lists a reached relic that needs the event pass only when the export shows the pass is held', () => {
    // 600 medals reach Fang Amulet (550), which is given only with the event pass. The event is number 101.
    const reached = { relic: 'Fang Amulet', reached: true, needsEventPass: true, medalsShort: 0 }
    const held = due({ TotalMedalsCurrentEvent: 600, EventBoostEventNumbers: [101] })
    expect(held.event).toMatchObject({ eventPassHeld: true })
    expect(held.event!.earnTrackOpen[0]).toMatchObject(reached)
    expect(held.due.filter(item => item.kind === 'relic-reached').map(item => item.what)).toEqual([
      'Fang Amulet is reached in the Howling Wolf event (550 medals earned in it) and the export does not show it as held: it is waiting to be claimed.',
    ])
    // The boost of an earlier event is not this event's pass.
    const earlier = due({ TotalMedalsCurrentEvent: 600, EventBoostEventNumbers: [100] })
    expect(earlier.event).toMatchObject({ eventPassHeld: false })
    expect(earlier.event!.earnTrackOpen[0]).toMatchObject(reached)
    expect(kinds(earlier)).not.toContain('relic-reached')
    // An export without the list does not say, and the relic stays off the list.
    const silent = due({ TotalMedalsCurrentEvent: 600 })
    expect(silent.event).toMatchObject({ eventPassHeld: null })
    expect(kinds(silent)).not.toContain('relic-reached')
    // With the pass, a relic not yet reached is still not due.
    expect(kinds(due({ EventBoostEventNumbers: [101] }))).not.toContain('relic-reached')
  })

  it('does not pass on an earn track that is another run\'s of the event', () => {
    // The event's own record unlocked relic 334, which no event's earn track holds: the Howling Wolf
    // track on hand (330 to 333) cannot be the run this record belongs to.
    const answer = due({
      RelicsUnlocked: Array.from({ length: 350 }, (_, index) => (index === 334 ? 2 : 0)),
      EventRecords: [{ EventNumber: 101, Date: '2026-11-24T04:55:16.931Z', EventName: 'HOWLING_WOLF', Medals: 420, MedalsSpent: 0, RelicsUnlocked: [334] }],
    })
    expect(answer.event).toMatchObject({ earnTrackKnown: false, earnTrackOpen: [], medalsThisEvent: 420 })
    expect(kinds(answer)).not.toContain('relic-reached')
    expect(answer.warnings.join(' ')).toMatch(/Howling Wolf event's own record lists a relic this version does not have on that event's earn track/)
    expect(due().event!.earnTrackKnown).toBe(true)
    expect(due().warnings.join(' ')).not.toMatch(/earn track/)
  })

  it('is null for a save with no tournament or event fields', () => {
    const answer = due({ LeagueID: undefined, HighestLeague: undefined, TournamentRecords: undefined, LastEventNumber: undefined, EventRecords: undefined })
    expect(answer.tournament).toBeNull()
    expect(answer.event).toBeNull()
  })
})

describe('the coins', () => {
  it('sets the lab levels starting inside the horizon against the balance', () => {
    const { coins } = due()
    const bonus = labCoinCostToReachLevel('golden_tower_bonus', 15)!
    const duration = labCoinCostToReachLevel('golden_tower_duration', 6)!
    expect(coins.labStarts.map(start => [start.slot, start.lab, start.toLevel, start.startsAt.utc, start.coins, start.cumulativeCoins, start.coveredByBalance])).toEqual([
      [1, 'Golden Tower Bonus', 15, '2026-11-27T07:00:00.000Z', bonus, bonus, true],
      [2, 'Golden Tower Duration', 6, '2026-11-28T00:00:00.000Z', duration, bonus + duration, true],
    ])
    expect(coins).toMatchObject({ balance: 5e9, needed: bonus + duration, shortBy: 0 })
  })

  it('says which start goes short, and whether the income up to it makes the difference', () => {
    const bonus = labCoinCostToReachLevel('golden_tower_bonus', 15)!
    const duration = labCoinCostToReachLevel('golden_tower_duration', 6)!
    // Enough for the first start and ten million short of the second.
    const { coins } = due({ Coins: bonus + duration - 1e7 })
    expect(coins.shortBy).toBe(1e7)
    expect(coins.labStarts.map(start => [start.coveredByBalance, start.coveredWithIncome])).toEqual([[true, true], [false, true]])
    // With nothing on hand the balance covers neither; seven hours at 9B a day bring in 2.6B, which covers the first.
    const broke = due({ Coins: 0 }).coins
    expect(broke.coinsPerDay?.median).toBeCloseTo(9e9, 0)
    expect(broke.labStarts.map(start => [start.coveredByBalance, start.coveredWithIncome])).toEqual([[false, true], [false, true]])
    expect(due({ Coins: 0, BattleHistory: [] }).coins.labStarts.map(start => start.coveredWithIncome)).toEqual([null, null])
  })

  it('says the balance moved with the switch when another Workshop preset is in use', () => {
    const earlier = dueSave({ ExportedAt: '2026-11-26T21:00:00.000Z', CurrentWorkshopPreset: 0, Coins: 9e9 })
    const answer = due({}, { snapshots: [earlier] })
    expect(answer.coins.workshopPreset).toMatchObject({ inUse: 2, lastSeen: 1, switched: true, lastSeenAt: { utc: '2026-11-26T21:00:00.000Z', hoursFromNow: -3 } })
    expect(answer.warnings.join(' ')).toMatch(/Workshop preset 2 is in use where the last export had preset 1: the coin balance moved with the switch/)
    const same = due({}, { snapshots: [dueSave({ ExportedAt: '2026-11-26T21:00:00.000Z' })] })
    expect(same.coins.workshopPreset).toMatchObject({ inUse: 2, lastSeen: 2, switched: false })
    expect(same.warnings.join(' ')).not.toMatch(/preset/)
    expect(due().coins.workshopPreset).toMatchObject({ inUse: 2, lastSeen: null, switched: false })
  })
})

describe('an old export', () => {
  it('follows the lab slots for a week after it and says so', () => {
    const answer = due({}, { asOf: '2026-12-27T00:00:00.000Z' })
    expect(answer.export.ageHours).toBe(720)
    expect(answer.warnings.join(' ')).toMatch(/lab starts are followed for 168 hours after the export and no further/)
    const last = answer.coins.labStarts.at(-1)!
    expect(Date.parse(last.startsAt.utc)).toBeLessThanOrEqual(Date.parse('2026-12-04T00:00:01.000Z'))
    // A fresh export gets no such warning.
    expect(due().warnings.join(' ')).not.toMatch(/followed for/)
  })
})

describe('the clock order and what is left to ask', () => {
  it('lists what is already so first, then everything inside the horizon by the clock', () => {
    const answer = due({ RoundActiveBool: false })
    expect(answer.due.map(item => [item.kind, item.at?.utc ?? null, item.slot ?? null])).toEqual([
      ['tower-idle', null, null],
      ['lab-slot-idle', null, 3],
      ['tournament-joined', null, null],
      ['boost-lapses', '2026-11-27T03:00:00.000Z', 1],
      ['lab-finishes', '2026-11-27T07:00:00.000Z', 1],
      ['lab-finishes', '2026-11-28T00:00:00.000Z', 2],
      ['tournament-opens', '2026-11-28T00:00:00.000Z', null],
    ])
  })

  it('asks which slots have Auto Research on, since the export does not show it', () => {
    const entry = due().unknown.find(item => item.topic === 'auto-research')
    expect(entry?.ask).toBe('Which lab slots have Auto Research switched on?')
    expect(entry?.what).toMatch(/starts its next level by itself and takes the coins/)
  })

  it('never tells the player to buy anything', () => {
    for (const answer of [due(), due({ RoundActiveBool: false, Coins: 0, Cells: 0 })]) {
      const text = JSON.stringify([answer.due, answer.unknown, answer.warnings])
      expect(text).not.toMatch(/\b(buy|should|recommend|worth)\b/i)
    }
  })

  it('reads a stored reading too, and says what such a reading does not keep', () => {
    const answer = readWhatIsDueFromSave({ save: toExportSnapshot(dueSave()), timeZone: ZONE })!
    expect(answer.labs.idleSlots).toEqual([3])
    expect(answer.labs.slots[0]!.finishesAt?.utc).toBe('2026-11-27T07:00:00.000Z')
    expect(answer.tower.state).toBe('running')
    expect(answer.tournament).toBeNull()
    expect(answer.event).toBeNull()
    expect(answer.warnings.join(' ')).toMatch(/stored reading, which does not keep the tournament or event fields/)
  })
})
