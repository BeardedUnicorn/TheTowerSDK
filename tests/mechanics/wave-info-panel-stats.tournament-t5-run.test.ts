import { describe, expect, it } from 'vitest'
import fixture from '../../fixtures/mechanics/wave-info-panel-tournament-t5-readings.fixtures.json'
import battle0207 from '../../fixtures/mechanics/wave-info-panel-tournament-t5-readings-2026-12-05T02-07-35.fixtures.json'
import battle0239 from '../../fixtures/mechanics/wave-info-panel-tournament-t5-readings-2026-12-05T02-39-55.fixtures.json'
import battle0357 from '../../fixtures/mechanics/wave-info-panel-tournament-t5-readings-2026-12-05T03-57-11.fixtures.json'
import campaign from '../../fixtures/mechanics/wave-info-panel-t5-readings.fixtures.json'
import { computeWaveInfoBossWaveInterval, eliteSpawnChanceAtWave, isBossSpawnWave, waveInfoEliteSpawnChancePct } from '../../src/mechanics/enemies/elite-spawn-chance'
import type { EnemyWaveEnemyType } from '../../src/mechanics/enemies/types'
import {
  computeWaveInfoPanelSummary,
  enemySpawnRateCap,
  waveInfoEnemyMass,
  waveInfoEnemySpeed,
  waveInfoSpawnChances,
} from '../../src/mechanics/waves/info-panel-stats'
import { WAVE_INFO_TOURNAMENT_STATE_ROWS, isWaveInfoTournamentMeasured } from '../../src/mechanics/waves/info-panel-tournament'
import { computeWaveBaseDamage, computeWaveBaseHealthRaw } from '../../src/mechanics/waves/reference/base-scaling-legacy'

/**
 * The game's own Wave Info panel in Tier 5+ tournaments (the Gold league), read over four battles
 * from wave 1 to 771, against what the SDK returns for a tournament in that league.
 *
 * In the Intro Sprint the game skips nine waves at a time and shows every tenth; after it, every
 * wave. Every value but the Boss row is the wave's alone: the battles agree wherever two read the
 * same wave.
 *
 * Every test pins something that holds at every reading; a failure is a regression. Do not loosen
 * one to make it pass — the fixtures are the game's output.
 */

const TIER = fixture.provenance.tier
const GOLD = { tournament: true, league: 'Gold' } as const
const BATTLES = [
  ['wave 1 to 761', fixture],
  ['wave 90 to 741', battle0239],
  ['wave 1 to 420', battle0357],
  ['wave 755 to 771', battle0207],
] as const
type Reading = (typeof fixture.readings)[number]
const ALL: readonly Reading[] = BATTLES.flatMap(([, battle]) => battle.readings as readonly Reading[])

const SUFFIX: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12, q: 1e15 }

/** "21.35B" → the mantissa in hundredths (2135) and the unit (1e9). */
function parsePanelNumber(text: string): { hundredths: number, unit: number } {
  const match = /^(\d+)\.(\d{2})([KMBTq]?)$/.exec(text)
  if (!match) throw new Error(`unreadable panel number: ${text}`)
  const unit = match[3] ? SUFFIX[match[3]] : 1
  if (!unit) throw new Error(`unknown suffix in: ${text}`)
  return { hundredths: Number(match[1]) * 100 + Number(match[2]), unit }
}

/** The panel cuts health and attack to two decimals; it does not round. */
function asPanelHundredths(value: number, unit: number): number {
  return Math.floor(value / (unit / 100))
}

/** Speed and mass as the panel writes them: single precision shown to seven digits, rounded to two decimals. */
function asPanel(value: number): number {
  return Math.round(Number((Number(value.toPrecision(7)) * 100).toPrecision(9))) / 100
}

const SPEED_COLUMNS = [
  ['Basic', 'basicSpeed'],
  ['Fast', 'fastSpeed'],
  ['Tank', 'tankSpeed'],
  ['Ranged', 'rangedSpeed'],
  ['Protector', 'protectorSpeed'],
  ['Boss', 'bossSpeed'],
  ['Vampire', 'vampireSpeed'],
  ['Scatter', 'scatterSpeed'],
  ['Ray', 'raySpeed'],
  ['Saboteur', 'saboteurSpeed'],
  ['Commander', 'commanderSpeed'],
  ['Overcharge', 'overchargeSpeed'],
] as const

describe('Wave Info panel, Tier 5+ tournament — the fixtures themselves', () => {
  it('hold four Gold battles, in order, with ordinary chances that sum to 100', () => {
    expect(TIER).toBe(5)
    expect(BATTLES.map(([, battle]) => battle.readings.length)).toEqual([87, 71, 43, 17])
    for (const [name, battle] of BATTLES) {
      expect(battle.provenance.tournament, name).toBe(true)
      const readings = battle.readings as readonly Reading[]
      for (let i = 0; i < readings.length; i += 1) {
        const r = readings[i]!
        if (i > 0) expect(r.wave, `${name}, reading ${i}`).toBeGreaterThan(readings[i - 1]!.wave)
        const c = r.chance
        expect(c.Basic + c.Fast + c.Tank + c.Ranged + c.Protector, `${name}, wave ${r.wave}`).toBe(100)
      }
    }
  })

  it('agree wherever two battles read the same wave: chances, spawn rate, speed and mass', () => {
    // Not the Boss row (below), and not health and attack: those follow the battle's own level
    // skips, which differ (wave 170 had one attack skip in one battle and none in another).
    const panel = (r: Reading) => ({
      chance: r.chance, eliteEach: r.eliteEach, spawnRate: r.spawnRate, mass: r.mass,
      speeds: SPEED_COLUMNS.map(([, column]) => r[column]),
    })
    const first = new Map<number, Reading>()
    let shared = 0
    for (const r of ALL) {
      const seen = first.get(r.wave)
      if (!seen) {
        first.set(r.wave, r)
        continue
      }
      shared += 1
      expect(panel(r), `wave ${r.wave}`).toEqual(panel(seen))
    }
    expect(shared).toBeGreaterThan(90)
  })

  it('show a boss at every wave the Intro Sprint shows, and every eighth wave after it', () => {
    // In the longest battle the sprint went on to wave 750, and every tenth wave it showed had Boss
    // at 100%; from 751, one wave at a time, Boss is 100% on More Bosses' every eighth wave alone.
    const readings = fixture.readings as readonly Reading[]
    const sprint = readings.filter((r, i) => i > 0 && r.wave <= 750 && r.wave - readings[i - 1]!.wave === 10)
    expect(sprint.length).toBe(74)
    for (const r of sprint) expect(r.boss, `wave ${r.wave}`).toBe(100)
    const after = readings.filter(r => r.wave > 750)
    expect(after.map(r => r.wave)).toEqual([751, 752, 753, 754, 755, 756, 757, 758, 759, 760, 761])
    expect(after.filter(r => r.boss === 100).map(r => r.wave)).toEqual([752, 760])
  })
})

describe('Wave Info panel, Tier 5+ tournament — what the SDK reproduces, given the league', () => {
  it('the ordinary chances: Protector one point above the tier\'s, and Basic one below', () => {
    for (const r of ALL) {
      expect(waveInfoSpawnChances(TIER, r.wave, GOLD), `wave ${r.wave}`).toEqual(r.chance)
      const tier = waveInfoSpawnChances(TIER, r.wave)
      expect([r.chance.Protector - tier.Protector, r.chance.Basic - tier.Basic], `wave ${r.wave}`).toEqual([1, -1])
    }
  })

  it('the spawn rate, across every state the panel showed', () => {
    for (const r of ALL) {
      expect(enemySpawnRateCap(r.wave, TIER, GOLD), `wave ${r.wave}`).toBe(r.spawnRate)
      expect(computeWaveInfoPanelSummary(TIER, r.wave, GOLD).spawnRateCap, `wave ${r.wave}`).toBe(r.spawnRate)
    }
    // The sprint shows every tenth wave, so a state that begins and ends between two of them is never shown.
    const rates = new Set(WAVE_INFO_TOURNAMENT_STATE_ROWS.map(row => row.spawnRate))
    expect([...new Set(ALL.map(r => r.spawnRate))].filter(rate => !rates.has(rate))).toEqual([])
  })

  it('the speed of all twelve rows', () => {
    for (const [enemyType, column] of SPEED_COLUMNS) {
      const differing: number[] = []
      for (const r of ALL) {
        if (asPanel(waveInfoEnemySpeed({ tier: TIER, wave: r.wave, enemyType, ...GOLD })) !== r[column]) differing.push(r.wave)
      }
      expect(differing, enemyType).toEqual([])
    }
  })

  it('the mass of all twelve rows, growing from wave 1', () => {
    let compared = 0
    for (const r of ALL) {
      for (const [enemyType, panel] of Object.entries(r.mass)) {
        compared += 1
        const sdk = waveInfoEnemyMass({ tier: TIER, wave: r.wave, enemyType: enemyType as EnemyWaveEnemyType, ...GOLD })
        expect(asPanel(sdk), `${enemyType} at wave ${r.wave}`).toBe(panel)
      }
    }
    expect(compared).toBe(ALL.length * 12)
  })

  it('Basic health and attack: the tournament base at the wave less the skips', () => {
    // Below 1,000 the panel writes the attack to the hundredth and the SDK's base is a whole
    // number, as on the tier: the hundredths are missing, nothing more.
    const wholeOnly = new Set<number>()
    for (const r of ALL) {
      const health = parsePanelNumber(r.basicHealth)
      const attack = parsePanelNumber(r.basicAttack)
      const sdkHealth = computeWaveBaseHealthRaw({ tier: TIER, wave: r.wave - r.healthSkips, tournament: true })
      const sdkAttack = computeWaveBaseDamage({ tier: TIER, wave: r.wave - r.attackSkips, tournament: true })
      expect(asPanelHundredths(sdkHealth, health.unit) - health.hundredths, `health at wave ${r.wave}`).toBe(0)
      const difference = asPanelHundredths(sdkAttack, attack.unit) - attack.hundredths
      if (attack.unit === 1 && Math.floor(attack.hundredths / 100) === sdkAttack && difference < 0) wholeOnly.add(r.wave)
      else expect(difference, `attack at wave ${r.wave}`).toBe(0)
    }
    expect([...wholeOnly].sort((a, b) => a - b)).toEqual([1])
  })

  it('the elite chance per row: a third of the tier\'s chance, not the league\'s', () => {
    // The panel reads the tier's setup in a tournament too; the elites that spawn follow the league's
    // (game data v30.0.2). So the league's chance is above what these readings show.
    let above = 0
    for (const r of ALL) {
      const shown = waveInfoEliteSpawnChancePct(TIER, r.wave, GOLD)
      expect(Math.abs(shown - r.eliteEach), `wave ${r.wave}`).toBeLessThan(0.01)
      if (eliteSpawnChanceAtWave(TIER, r.wave, GOLD).singleSpawnPct / 3 > r.eliteEach + 0.01) above += 1
    }
    expect(above).toBeGreaterThan(100)
  })

  it('the boss waves after the Intro Sprint: More Bosses\' eight', () => {
    const interval = computeWaveInfoBossWaveInterval({ tier: TIER, wave: 1, ...GOLD })
    expect(interval).toBe(8)
    let compared = 0
    for (const [, battle] of BATTLES) {
      const readings = battle.readings as readonly Reading[]
      for (let i = 1; i < readings.length; i += 1) {
        const r = readings[i]!
        if (r.wave - readings[i - 1]!.wave !== 1) continue
        compared += 1
        expect(isBossSpawnWave(r.wave, interval) ? 100 : 0, `wave ${r.wave}`).toBe(r.boss)
      }
    }
    expect(compared).toBeGreaterThan(30)
  })
})

describe('Wave Info panel, Tier 5+ tournament — what the league decides', () => {
  it('needs a tournament and its league: with either missing, the panel functions give the tier\'s', () => {
    expect(isWaveInfoTournamentMeasured(GOLD)).toBe(true)
    for (const other of [{ tournament: true }, { tournament: true, league: null }, { tournament: false, league: 'Gold' }] as const) {
      expect(isWaveInfoTournamentMeasured(other)).toBe(false)
      expect(enemySpawnRateCap(250, TIER, other)).toBe(enemySpawnRateCap(250, TIER))
      expect(waveInfoSpawnChances(TIER, 250, other)).toEqual(waveInfoSpawnChances(TIER, 250))
      expect(waveInfoEnemySpeed({ tier: TIER, wave: 250, enemyType: 'Basic', ...other })).toBe(waveInfoEnemySpeed({ tier: TIER, wave: 250, enemyType: 'Basic' }))
      expect(waveInfoEnemyMass({ tier: TIER, wave: 250, enemyType: 'Basic', ...other })).toBe(waveInfoEnemyMass({ tier: TIER, wave: 250, enemyType: 'Basic' }))
    }
  })

  it('a Gold tournament runs above its tier at the same wave: spawn rate, speed and mass', () => {
    const tier = new Map(campaign.readings.map(r => [r.wave, r]))
    let compared = 0
    for (const r of ALL) {
      const same = tier.get(r.wave)
      if (!same || r.wave < 100) continue
      compared += 1
      expect(r.spawnRate, `wave ${r.wave}`).toBeGreaterThan(same.spawnRate)
      expect(r.basicSpeed, `wave ${r.wave}`).toBeGreaterThan(same.basicSpeed * 1.5)
      expect(r.mass.Basic, `wave ${r.wave}`).toBeGreaterThan(campaign.mass.Basic)
    }
    expect(compared).toBeGreaterThan(80)
  })
})
