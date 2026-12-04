import { beforeAll, describe, expect, it } from 'vitest'
import fixture from '../../fixtures/mechanics/wave-info-panel-t6-readings.fixtures.json'
import type { EnemyStatsPerkState, EnemyWaveEnemyType } from '../../src/mechanics/enemies/types'
import { computeEnemyWavePanel } from '../../src/mechanics/enemies/wave-panel'
import { computeWaveBaseDamage } from '../../src/mechanics/waves/reference/base-scaling-legacy'

/**
 * The game's own Wave Info panel, read at every wave the game showed of one Tier 6 run from 1 to
 * 3340, against `computeEnemyWavePanel` for the same tier, wave, skip counters and perks.
 *
 * The other tier files check Basic health and attack, Boss health and a few speeds. This one holds
 * all twelve rows, so it is the check on every type's health and attack, on the elite rows' chance
 * as the panel writes it, and on what the trade-off perks do to each row.
 *
 * Do not make a test pass by loosening it — the fixture is the game's output.
 */

const TIER = fixture.provenance.tier
const READINGS = fixture.readings
const TYPES = [
  'Basic', 'Fast', 'Tank', 'Ranged', 'Boss', 'Protector',
  'Vampire', 'Scatter', 'Ray', 'Saboteur', 'Commander', 'Overcharge',
] as const satisfies readonly EnemyWaveEnemyType[]

const [DAMAGE_PERK, HEALTH_PERK, RANGED_PERK] = fixture.perks.panelPerks.map(p => p.firstSeenAtWave) as [number, number, number]

/** The account's 'Improve Trade-off Perks' lab: the perks read -50.5%, which is level 1. */
const IMPROVE_TRADE_OFF_LAB_LEVEL = 1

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

/** A speed as the panel writes it: single precision, seven significant digits, two decimals. */
function asPanelSpeed(value: number): number {
  return Math.round(Number((Number(value.toPrecision(7)) * 100).toPrecision(9))) / 100
}

/** An elite row's chance as the panel writes it: two decimals below 2%, a whole percent from there. */
function asPanelEliteChance(pct: number): number {
  return pct < 2 ? Math.floor(pct * 100) / 100 : Math.floor(pct)
}

function perksAt(wave: number): EnemyStatsPerkState {
  return {
    perkEnemyHpMinus50: wave >= HEALTH_PERK,
    perkBossHpX8: false,
    perkBossHpMinus70: false,
    perkEnemyDmgMinus50: wave >= DAMAGE_PERK,
    perkEnemyDmgX25: false,
    perkRangedDmgX3: wave >= RANGED_PERK,
  }
}

const PANELS = new Map<number, ReturnType<typeof computePanelAt>>()

/** The SDK's panel for a reading, computed once: every test below walks all 2,650. */
function panelAt(r: (typeof READINGS)[number]) {
  let cached = PANELS.get(r.wave)
  if (!cached) {
    cached = computePanelAt(r)
    PANELS.set(r.wave, cached)
  }
  return cached
}

function computePanelAt(r: (typeof READINGS)[number]) {
  const panel = computeEnemyWavePanel({
    tier: TIER,
    wave: r.wave,
    perks: perksAt(r.wave),
    modifiers: {
      healthSkipCount: r.healthSkips,
      attackSkipCount: r.attackSkips,
      improveTradeOffLabLevel: IMPROVE_TRADE_OFF_LAB_LEVEL,
    },
  })
  return { panel, rows: new Map(panel.rows.map(row => [row.enemyType, row])) }
}

/**
 * How far the SDK's value is from the panel's, in hundredths of the panel's unit. The SDK works in
 * whole numbers, so below 1,000 only the whole part is compared.
 */
function hundredthsOff(sdk: number, text: string): number {
  const panel = parsePanelNumber(text)
  if (panel.unit === 1) return Math.floor(sdk) - Math.floor(panel.hundredths / 100)
  return asPanelHundredths(sdk, panel.unit) - panel.hundredths
}

describe('Wave Info panel, Tier 6 run — the fixture itself', () => {
  it('holds one reading per wave shown, in order, with ordinary chances that sum to 100', () => {
    expect(READINGS.length).toBe(2650)
    expect(READINGS[0]!.wave).toBe(1)
    expect(READINGS.at(-1)!.wave).toBe(3340)
    const seen = new Set<number>()
    for (let i = 0; i < READINGS.length; i += 1) {
      const r = READINGS[i]!
      if (i > 0) expect(r.wave, `reading ${i}`).toBeGreaterThan(READINGS[i - 1]!.wave)
      seen.add(r.wave)
      const c = r.chance
      expect(c.Basic + c.Fast + c.Tank + c.Ranged + c.Protector, `wave ${r.wave}`).toBe(100)
    }
    const missing: number[] = []
    for (let wave = 1; wave <= 3340; wave += 1) if (!seen.has(wave)) missing.push(wave)
    expect(missing).toEqual(fixture.missingWaves)
  })

  it('has no reading between the last wave without each perk and the first wave with it', () => {
    for (const perk of fixture.perks.panelPerks) {
      const between = READINGS.filter(r => r.wave > perk.lastWaveWithout && r.wave < perk.firstSeenAtWave)
      expect(between, perk.text).toEqual([])
    }
  })
})

describe('Wave Info panel, Tier 6 run — what the SDK reproduces', () => {
  // 2,650 whole panels take a few seconds; computed once here so no single test carries the cost.
  beforeAll(() => {
    for (const r of READINGS) panelAt(r)
  }, 120_000)

  it('spawn chances, boss column and spawn rate at every reading', () => {
    for (const r of READINGS) {
      const { panel, rows } = panelAt(r)
      expect({
        Basic: rows.get('Basic')!.spawnChancePct,
        Fast: rows.get('Fast')!.spawnChancePct,
        Tank: rows.get('Tank')!.spawnChancePct,
        Ranged: rows.get('Ranged')!.spawnChancePct,
        Protector: rows.get('Protector')!.spawnChancePct,
      }, `wave ${r.wave}`).toEqual(r.chance)
      expect(rows.get('Boss')!.spawnChancePct, `wave ${r.wave}`).toBe(r.boss)
      expect(panel.footer.spawnRateCap, `wave ${r.wave}`).toBe(r.spawnRate)
      for (const fleet of ['Saboteur', 'Commander', 'Overcharge'] as const) {
        expect(rows.get(fleet)!.spawnChancePct, `wave ${r.wave} ${fleet}`).toBe(0)
      }
    }
  })

  it('each elite row shows a third of the elite chance, as the panel writes it', () => {
    // 0.33% from wave 295, 1.33% from 590, then 3%, 5%, 8%, 12% and 16% from 886, 1181, 1771, 2362
    // and 2952: the total of 1, 4, 9, 16, 25, 36 and 49 shared between Vampire, Scatter and Ray.
    const firstWaveOf = new Map<number, number>()
    for (const r of READINGS) {
      const { rows } = panelAt(r)
      for (const elite of ['Vampire', 'Scatter', 'Ray'] as const) {
        expect(asPanelEliteChance(rows.get(elite)!.spawnChancePct), `wave ${r.wave} ${elite}`).toBe(r.eliteEach)
      }
      if (!firstWaveOf.has(r.eliteEach)) firstWaveOf.set(r.eliteEach, r.wave)
    }
    expect([...firstWaveOf]).toEqual([[0, 1], [0.33, 295], [1.33, 590], [3, 886], [5, 1181], [8, 1771], [12, 2362], [16, 2952]])
  })

  it('speed and mass of all twelve rows at every reading', () => {
    for (const r of READINGS) {
      const { rows } = panelAt(r)
      for (const type of TYPES) {
        const row = rows.get(type)!
        expect(asPanelSpeed(row.speed), `wave ${r.wave} ${type} speed`).toBe(r.speed[type])
        expect(Math.round(row.mass * 100) / 100, `wave ${r.wave} ${type} mass`).toBe(fixture.mass[type])
      }
    }
  })

  it('health of all twelve rows, through the health perk', () => {
    // Within one hundredth of the panel's unit at every cell. The SDK multiplies a whole number by
    // the perk, the game does not, so a cell on the boundary can land one hundredth away.
    const off: Record<string, number> = {}
    let cells = 0
    for (const r of READINGS) {
      const { rows } = panelAt(r)
      for (const type of TYPES) {
        const difference = hundredthsOff(rows.get(type)!.adjustedHp, r.health[type])
        expect(Math.abs(difference), `wave ${r.wave} ${type} health ${r.health[type]}`).toBeLessThanOrEqual(1)
        cells += 1
        if (difference !== 0) off[type] = (off[type] ?? 0) + 1
      }
    }
    expect(cells).toBe(2650 * 12)
    expect(off).toEqual(HEALTH_CELLS_ONE_HUNDREDTH_OFF)
  })

  it('attack of all twelve rows, through the damage and ranged perks', () => {
    const off: Record<string, number> = {}
    for (const r of READINGS) {
      const { rows } = panelAt(r)
      for (const type of TYPES) {
        const difference = hundredthsOff(rows.get(type)!.adjustedDamage, r.attack[type])
        expect(Math.abs(difference), `wave ${r.wave} ${type} attack ${r.attack[type]}`).toBeLessThanOrEqual(1)
        if (difference !== 0) off[type] = (off[type] ?? 0) + 1
      }
    }
    expect(off).toEqual(ATTACK_CELLS_ONE_HUNDREDTH_OFF)
  })

  it('Overcharge attack is the Basic attack of wave 1 at every wave, less the damage perk', () => {
    const waveOne = computeWaveBaseDamage({ tier: TIER, wave: 1 })
    expect(waveOne).toBe(540)
    const shown = new Map<string, number>()
    for (const r of READINGS) if (!shown.has(r.attack.Overcharge)) shown.set(r.attack.Overcharge, r.wave)
    expect([...shown]).toEqual([['540.43', 1], ['267.51', DAMAGE_PERK]])
    // 540.43 x 0.495 = 267.51: the perk applies to the row like any other.
    expect(Math.floor(540.43 * 0.495 * 100) / 100).toBe(267.51)
  })

  it('the health perk leaves every attack alone, and the damage perk every health', () => {
    const before = READINGS.find(r => r.wave === fixture.perks.panelPerks[1]!.lastWaveWithout)!
    const after = READINGS.find(r => r.wave === HEALTH_PERK)!
    expect(after.attackSkips).toBe(before.attackSkips)
    const ratio = (a: string, b: string) => {
      const x = parsePanelNumber(a)
      const y = parsePanelNumber(b)
      return (x.hundredths * x.unit) / (y.hundredths * y.unit)
    }
    // One wave on, attack grows by a fraction of a percent; health drops to 0.495 of itself.
    expect(ratio(after.attack.Basic, before.attack.Basic)).toBeGreaterThan(1)
    expect(ratio(after.attack.Basic, before.attack.Basic)).toBeLessThan(1.01)
    expect(ratio(after.health.Basic, before.health.Basic)).toBeCloseTo(0.495, 2)
  })
})

/** Cells where the SDK is one hundredth from the panel, by row. Counted, so a drift shows. */
const HEALTH_CELLS_ONE_HUNDREDTH_OFF: Record<string, number> = {
  Basic: 2, Fast: 2, Tank: 3, Ranged: 2, Boss: 14, Protector: 2, Ray: 2, Saboteur: 14, Commander: 14, Overcharge: 14,
}
const ATTACK_CELLS_ONE_HUNDREDTH_OFF: Record<string, number> = {
  Basic: 5, Fast: 5, Tank: 5, Ranged: 5, Boss: 5, Protector: 5, Vampire: 5, Ray: 5,
}
