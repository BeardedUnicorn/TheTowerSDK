import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  CHAMPION_TOURNAMENT_PRIZES_V29,
  COPPER_TOURNAMENT_PRIZES_V29,
  GOLD_TOURNAMENT_PRIZES_V29,
  GRAND_CHAMPION_TOURNAMENT_PRIZES_V29,
  MYTHIC_TOURNAMENT_PRIZES_V29,
  PLATINUM_TOURNAMENT_PRIZES_V29,
  SILVER_TOURNAMENT_PRIZES_V29,
} from '../../src/data/generated/tournament-prizes-v29.generated'
import {
  getTournamentRewardsForLeague,
  TOURNAMENT_PROMOTION_RULES,
  TOURNAMENT_SMALL_BRACKET_FROM_LEAGUE,
  TOURNAMENT_SMALL_BRACKET_PRIZE_MULTIPLIERS,
  tournamentBracketPrizeMultiplier,
} from '../../src/data/tournaments/data'
import type { TournamentLeague } from '../../src/data/tournaments/types'

/*
 * Tournament prizes and league changes against game data v30.0.2 (facts/v30.0.2/tournament-prizes.json).
 * Every league's prizes are as v29.2.0 had them. A small bracket pays a share of each prize from Platinum up.
 */
interface Band { startRank: number, endRank: number, gems: number, stones: number, keys: number }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/tournament-prizes.json', import.meta.url), 'utf8')) as {
  gameVersion: string
  leagues: Record<TournamentLeague, Band[]>
  leagueChange: { promoteThroughRank: number, noPromotionLeague: string, demoteFromRank: number, demoteLeagues: string[] }
  bracketMultiplier: { fromLeague: TournamentLeague, byPlayerCount: Record<string, number> }
}
const TABLES = {
  Copper: COPPER_TOURNAMENT_PRIZES_V29,
  Silver: SILVER_TOURNAMENT_PRIZES_V29,
  Gold: GOLD_TOURNAMENT_PRIZES_V29,
  Platinum: PLATINUM_TOURNAMENT_PRIZES_V29,
  Champion: CHAMPION_TOURNAMENT_PRIZES_V29,
  Legend: GRAND_CHAMPION_TOURNAMENT_PRIZES_V29,
  Mythic: MYTHIC_TOURNAMENT_PRIZES_V29,
} as const
const LEAGUES = Object.keys(TABLES) as TournamentLeague[]

describe('tournament prizes, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, with the seven leagues in order', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(Object.keys(facts.leagues)).toEqual(LEAGUES)
  })

  it.each(LEAGUES)('%s prize table matches the game', (league) => {
    expect(TABLES[league]).toEqual(facts.leagues[league])
  })

  it.each(LEAGUES)('%s reward rows match the game', (league) => {
    const rows = getTournamentRewardsForLeague(league).map(row => ({ rank: row.rank, gems: row.gems, stones: row.stones, keys: row.keys }))
    const want = facts.leagues[league].map(band => ({
      rank: band.startRank === band.endRank ? `${band.startRank}` : `${band.startRank} - ${band.endRank}`,
      gems: band.gems,
      stones: band.stones,
      keys: band.keys,
    }))
    expect(rows).toEqual(want)
  })

  it('promotes and demotes at the game\'s ranks', () => {
    const change = facts.leagueChange
    for (const rule of TOURNAMENT_PROMOTION_RULES) {
      expect(rule.promotedRankMax, rule.league).toBe(change.promoteThroughRank)
      expect(rule.promotesTo === null, rule.league).toBe(rule.league === change.noPromotionLeague)
      expect(rule.demotedRankMin, rule.league).toBe(change.demoteLeagues.includes(rule.league) ? change.demoteFromRank : null)
    }
  })

  it('pays the game\'s share of each prize in a small bracket', () => {
    const cut = facts.bracketMultiplier
    expect(TOURNAMENT_SMALL_BRACKET_FROM_LEAGUE).toBe(cut.fromLeague)
    expect(Object.fromEntries(Object.entries(TOURNAMENT_SMALL_BRACKET_PRIZE_MULTIPLIERS).map(([k, v]) => [k, v]))).toEqual(
      Object.fromEntries(Object.entries(cut.byPlayerCount).map(([k, v]) => [Number(k), v])))
    for (const [index, league] of LEAGUES.entries()) {
      const small = index >= LEAGUES.indexOf(cut.fromLeague)
      for (const players of [1, 2, 3, 4, 5, 6, 7, 8, 9, 30]) {
        const share = small ? (cut.byPlayerCount[String(players)] ?? 1) : 1
        expect(tournamentBracketPrizeMultiplier(league, players), `${league} ${players}`).toBe(share)
        const rows = getTournamentRewardsForLeague(league, { playerCount: players })
        for (const [i, band] of facts.leagues[league].entries()) {
          const pay = (prize: number) => Math.floor(Math.fround(Math.fround(share) * prize))
          expect(rows[i], `${league} ${players} players`).toMatchObject({ gems: pay(band.gems), stones: pay(band.stones), keys: pay(band.keys) })
        }
      }
    }
  })

  it('pays a one-player Mythic bracket a tenth of first place, rounded down', () => {
    expect(getTournamentRewardsForLeague('Mythic', { playerCount: 1 })[0]).toMatchObject({ gems: 90, stones: 47, keys: 5 })
  })
})
