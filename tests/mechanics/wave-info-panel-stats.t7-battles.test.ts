import { describe, expect, it } from 'vitest'
import battleA from '../../fixtures/mechanics/wave-info-panel-t7-readings-2026-12-05T12-13-20.fixtures.json'
import battleB from '../../fixtures/mechanics/wave-info-panel-t7-readings-2026-12-05T23-51-07.fixtures.json'
import battleC from '../../fixtures/mechanics/wave-info-panel-t7-readings-2026-12-06T03-43-18.fixtures.json'
import tier1 from '../../fixtures/mechanics/wave-info-panel-t1-readings.fixtures.json'
import handRead from '../../fixtures/mechanics/wave-info-panel-t7-readings.fixtures.json'
import { bossWaveIntervalForTier } from '../../src/data/enemies/data'
import { eliteSpawnChanceAtWave, isBossSpawnWave } from '../../src/mechanics/enemies/elite-spawn-chance'
import { waveInfoDisplayMultipliers } from '../../src/mechanics/enemies/stat-display'
import type { EnemyHeaderPerkToggles, EnemyWaveEnemyType } from '../../src/mechanics/enemies/types'
import {
  enemySpawnRateCap,
  waveInfoEnemyMass,
  waveInfoEnemySpeed,
  waveInfoSpawnChances,
} from '../../src/mechanics/waves/info-panel-stats'
import { newWaveProtectorChanceV29 } from '../../src/mechanics/waves/new-wave-spawn-type-chances'
import { computeWaveBaseDamage, computeWaveBaseHealthRaw } from '../../src/mechanics/waves/reference/base-scaling-legacy'

/**
 * The game's own Wave Info panel, read by TowerCollect at every wave the game showed of three Tier 7
 * battles of 2026-12-05 and -06, against what the SDK returns for the same tier and wave. Build
 * 1301, no enemy labs, no Wave Accelerator mastery; the Farm card preset (Wave Accelerator 2, Wave
 * Skip 6, Enemy Balance 7) throughout.
 *
 * Two trade-off perks show in the panel, and the SDK's own multiplier for them is applied from the
 * wave each first shows: "Enemies Have -50% Health" (battle A, wave 2857) and "Enemies Damage -50%"
 * (battle B, wave 2453). Both take a row to 0.495, not 0.5: the account's Improve Trade-off Perks
 * lab is level 1 (1%) in every export copy of the three battles.
 *
 * Every test pins what held at every reading. Do not make one pass by loosening it: the fixture is
 * the game's output. The waves where the SDK's base sits one hundredth from the panel's are listed by
 * name, so a change to the model that moves them shows.
 */

const TIER = 7
const IMPROVE_TRADE_OFF_LAB_PCT = 1

const SUFFIX: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12, q: 1e15 }

/** "21.35B" → the mantissa in hundredths (2135) and the unit (1e9). */
function parsePanelNumber(text: string): { hundredths: number, unit: number } {
  const match = /^(\d+)\.(\d{2})([KMBTq]?)$/.exec(text)
  if (!match) throw new Error(`unreadable panel number: ${text}`)
  const unit = match[3] ? SUFFIX[match[3]] : 1
  if (!unit) throw new Error(`unknown suffix in: ${text}`)
  return { hundredths: Number(match[1]) * 100 + Number(match[2]), unit }
}

/** The panel cuts to two decimals; it does not round. */
function asPanelHundredths(value: number, unit: number): number {
  return Math.floor(value / (unit / 100))
}

/** A speed as the panel writes it: single precision shown to seven digits, rounded to two decimals. */
function asPanelSpeed(value: number): number {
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

const NO_PERKS: EnemyHeaderPerkToggles = {
  perkEnemyHpMinus50: false,
  perkBossHpX8: false,
  perkBossHpMinus70: false,
  perkEnemyDmgMinus50: false,
  perkEnemyDmgX25: false,
  perkRangedDmgX3: false,
}

/** The SDK's Basic-row multiplier for the perks in effect at a wave. */
function basicPerkMultipliers(perks: Partial<EnemyHeaderPerkToggles>): { hp: number, damage: number } {
  return waveInfoDisplayMultipliers({ enemyType: 'Basic', toggles: { ...NO_PERKS, ...perks }, improveTradeOffLabPct: IMPROVE_TRADE_OFF_LAB_PCT })
}

type Reading = (typeof battleC.readings)[number]

const BATTLES = [
  {
    name: 'A (waves 1 to 2984, three capture runs)',
    fixture: battleA,
    readings: 2203,
    missing: 286,
    healthPerkFrom: 2857,
    attackPerkFrom: Infinity,
    health: { oneAbove: [292], oneBelow: [] },
    attack: { oneAbove: [903, 1144, 1145, 1246, 1247], oneBelow: [] },
  },
  {
    name: 'B (waves 539 to 2527)',
    fixture: battleB,
    readings: 1576,
    missing: 1,
    healthPerkFrom: Infinity,
    attackPerkFrom: 2453,
    health: { oneAbove: [], oneBelow: [] },
    attack: { oneAbove: [1133, 1227], oneBelow: [570] },
  },
  {
    name: 'C (waves 1 to 2831)',
    fixture: battleC,
    readings: 2259,
    missing: 2,
    healthPerkFrom: Infinity,
    attackPerkFrom: Infinity,
    health: { oneAbove: [292], oneBelow: [] },
    attack: { oneAbove: [1137, 1139, 1235, 1241], oneBelow: [571] },
  },
] as const

it('the trade-off perks take a Basic row to 0.495 with Improve Trade-off Perks at 1%', () => {
  expect(basicPerkMultipliers({ perkEnemyHpMinus50: true }).hp).toBeCloseTo(0.495, 12)
  expect(basicPerkMultipliers({ perkEnemyDmgMinus50: true }).damage).toBeCloseTo(0.495, 12)
  expect(basicPerkMultipliers({})).toEqual({ hp: 1, damage: 1 })
})

for (const battle of BATTLES) {
  const { fixture } = battle
  const READINGS = fixture.readings as readonly Reading[]
  const MASTERY = fixture.account.waveAcceleratorMastery

  describe(`Wave Info panel, Tier 7 battle ${battle.name} — the fixture itself`, () => {
    it('is the battle and account its provenance names, with every reading it was written with', () => {
      expect(fixture.provenance.tier).toBe(TIER)
      expect(fixture.provenance.tournament).toBe(false)
      expect(fixture.provenance.gameBuild).toBe(1301)
      expect(fixture.account.enemyStatLabsResearched).toBe(false)
      expect(MASTERY).toBeNull()
      expect(READINGS.length).toBe(battle.readings)
      expect(fixture.missingWaves.length).toBe(battle.missing)
    })

    it('has waves that rise, and ordinary chances that sum to 100', () => {
      for (let i = 0; i < READINGS.length; i += 1) {
        const r = READINGS[i]!
        if (i > 0) expect(r.wave, `after wave ${READINGS[i - 1]!.wave}`).toBeGreaterThan(READINGS[i - 1]!.wave)
        const c = r.chance
        expect(c.Basic + c.Fast + c.Tank + c.Ranged + c.Protector, `wave ${r.wave}`).toBe(100)
      }
    })

    it('has the same mass in every row as Tier 1', () => {
      expect({ ...fixture.mass, note: '' }).toEqual({ ...tier1.mass, note: '' })
    })

    it('agrees with the hand-read Tier 7 readings at every wave both have', () => {
      const byWave = new Map(READINGS.map(r => [r.wave, r]))
      let shared = 0
      for (const hand of handRead.readings) {
        const r = byWave.get(hand.wave)
        if (!r) continue
        shared += 1
        expect({ chance: r.chance, eliteEach: r.eliteEach, boss: r.boss, basicSpeed: r.basicSpeed, spawnRate: r.spawnRate }, `wave ${hand.wave}`)
          .toEqual({ chance: hand.chance, eliteEach: hand.eliteEach, boss: hand.boss, basicSpeed: hand.basicSpeed, spawnRate: hand.spawnRate })
        if (r.healthSkips === hand.healthSkips) expect(r.basicHealth, `wave ${hand.wave}`).toBe(hand.basicHealth)
        if (r.attackSkips === hand.attackSkips) expect(r.basicAttack, `wave ${hand.wave}`).toBe(hand.basicAttack)
      }
      expect(shared).toBeGreaterThan(20)
    })
  })

  describe(`Wave Info panel, Tier 7 battle ${battle.name} — what the SDK reproduces`, () => {
    it('ordinary spawn chances match the panel, Protector by the wave-initialization formula', () => {
      for (const r of READINGS) {
        const sdk = waveInfoSpawnChances(TIER, r.wave)
        expect({ Basic: sdk.Basic, Fast: sdk.Fast, Tank: sdk.Tank, Ranged: sdk.Ranged }, `wave ${r.wave}`).toEqual({
          Basic: r.chance.Basic,
          Fast: r.chance.Fast,
          Tank: r.chance.Tank,
          Ranged: r.chance.Ranged,
        })
        expect(newWaveProtectorChanceV29(TIER, r.wave), `wave ${r.wave}`).toBe(r.chance.Protector)
      }
    })

    it('spawn rate matches the panel, across its states', () => {
      for (const r of READINGS) {
        expect(enemySpawnRateCap(r.wave, TIER, { waveAcceleratorMastery: MASTERY }), `wave ${r.wave}`).toBe(r.spawnRate)
      }
      expect(new Set(READINGS.map(r => r.spawnRate)).size).toBeGreaterThan(5)
    })

    it('the speed of all twelve rows matches the panel', () => {
      for (const [enemyType, column] of SPEED_COLUMNS) {
        const differing: string[] = []
        for (const r of READINGS) {
          const sdk = asPanelSpeed(waveInfoEnemySpeed({ tier: TIER, wave: r.wave, enemyType }))
          if (sdk !== r[column]) differing.push(`${r.wave}: ${sdk} for ${r[column]}`)
        }
        expect(differing, enemyType).toEqual([])
      }
    })

    it('mass matches the panel', () => {
      const wave = READINGS[0]!.wave
      let compared = 0
      for (const [enemyType, panel] of Object.entries(fixture.mass)) {
        if (typeof panel !== 'number') continue
        compared += 1
        const sdk = waveInfoEnemyMass({ tier: TIER, wave, enemyType: enemyType as EnemyWaveEnemyType })
        expect(Math.abs(sdk - panel), enemyType).toBeLessThan(0.01)
      }
      expect(compared).toBe(12)
    })

    it('Basic health is the base at the wave less the health skips, times the health perk from its wave', () => {
      const oneAbove: number[] = []
      const oneBelow: number[] = []
      let withPerk = 0
      for (const r of READINGS) {
        const perk = r.wave >= battle.healthPerkFrom
        if (perk) withPerk += 1
        const panel = parsePanelNumber(r.basicHealth)
        const sdk = computeWaveBaseHealthRaw({ tier: TIER, wave: r.wave - r.healthSkips })
          * basicPerkMultipliers({ perkEnemyHpMinus50: perk }).hp
        const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
        if (difference === 1) oneAbove.push(r.wave)
        else if (difference === -1) oneBelow.push(r.wave)
        else expect(difference, `wave ${r.wave}`).toBe(0)
      }
      expect({ oneAbove, oneBelow }).toEqual(battle.health)
      expect(withPerk > 0).toBe(battle.healthPerkFrom !== Infinity)
    })

    it('Basic attack is the base at the wave less the attack skips, times the attack perk from its wave', () => {
      const oneAbove: number[] = []
      const oneBelow: number[] = []
      let withPerk = 0
      for (const r of READINGS) {
        const perk = r.wave >= battle.attackPerkFrom
        if (perk) withPerk += 1
        const panel = parsePanelNumber(r.basicAttack)
        const sdk = computeWaveBaseDamage({ tier: TIER, wave: r.wave - r.attackSkips })
          * basicPerkMultipliers({ perkEnemyDmgMinus50: perk }).damage
        const difference = asPanelHundredths(sdk, panel.unit) - panel.hundredths
        if (difference === 1) oneAbove.push(r.wave)
        else if (difference === -1) oneBelow.push(r.wave)
        else expect(difference, `wave ${r.wave}`).toBe(0)
      }
      expect({ oneAbove, oneBelow }).toEqual(battle.attack)
      expect(withPerk > 0).toBe(battle.attackPerkFrom !== Infinity)
    })

    it('elite chance per row is a third of the chart value', () => {
      const totals = new Set<number>()
      for (const r of READINGS) {
        const total = eliteSpawnChanceAtWave(TIER, r.wave).singleSpawnPct
        totals.add(total)
        expect(Math.floor(total / 3), `wave ${r.wave}`).toBe(Math.floor(r.eliteEach))
      }
      expect(totals.size).toBeGreaterThan(4)
    })

    it('Boss chance is 100 on a boss wave and 0 otherwise', () => {
      const interval = bossWaveIntervalForTier(TIER)
      expect(interval).toBe(10)
      expect(READINGS.filter(r => r.boss === 100).length).toBeGreaterThan(150)
      for (const r of READINGS) {
        expect(isBossSpawnWave(r.wave, interval) ? 100 : 0, `wave ${r.wave}`).toBe(r.boss)
      }
    })
  })
}
