import { describe, expect, it } from 'vitest'
import { findBotByName } from '../../src/data/bots/data'
import { compareMasteriesAtFromLabLevels, computeEffectiveEconomy, zeroEffectiveEconomyConfig } from '../../src/mechanics/effective-paths/eecon-compute'
import { moduleCoinsInvested, modulePresetCoinsInvested } from '../../src/mechanics/effective-paths/eecon-discount'
import { ZERO_EFFECTIVE_ECONOMY_LEVELS } from '../../src/mechanics/effective-paths/eecon-levels'
import { planEffectiveEconomyPath } from '../../src/mechanics/effective-paths/eecon-plan'
import type { EffectiveEconomyConfig } from '../../src/mechanics/effective-paths/types'

const base = zeroEffectiveEconomyConfig()
const profile: EffectiveEconomyConfig = {
  ...base,
  generator: { ...base.generator, hasAssist: true, coreHasAssist: true },
  coinsPerKill: { ...base.coinsPerKill, value: 1 },
}

function assisted(
  unique: 'blackHoleDigestor' | 'galaxyCompressor' | 'multiverseNexus',
  value: number,
  config: EffectiveEconomyConfig = profile,
): EffectiveEconomyConfig {
  return { ...config, uniques: { ...config.uniques, [unique]: { primary: 0, assist: value } } }
}

function plan(id: string, config: EffectiveEconomyConfig, steps = 1) {
  return planEffectiveEconomyPath({
    variant: 'stone', config, steps,
    levels: {
      ...ZERO_EFFECTIVE_ECONOMY_LEVELS,
      stone: { ...ZERO_EFFECTIVE_ECONOMY_LEVELS.stone, goldenComboStone: -1 },
    },
    available: (_, candidate) => candidate === `stone:stone.${id}AssistRarity`,
  })
}

describe('Effective Paths revision 88427 economy source formulas', () => {
  it('separates the mastery lab sum from the population of unlocked cards', () => {
    // EPG_AVERAGE_MASTERY_LEVEL uses SUMIF(*Mastery) / COUNTIF(AH, TRUE).
    const allLabRanks = [8, 4, 0, 0, 0, 0]
    expect(compareMasteriesAtFromLabLevels(allLabRanks, 3)).toBe(4)
    expect(compareMasteriesAtFromLabLevels(allLabRanks, 4)).toBe(3)
    expect(compareMasteriesAtFromLabLevels(allLabRanks, 0)).toBe(0)
    expect(compareMasteriesAtFromLabLevels([10, 10], 2)).toBe(0)
    expect(compareMasteriesAtFromLabLevels([8, 4, 0])).toBe(4)
  })

  it('uses the cost to reach the selected primary and account-wide assist levels', () => {
    // DVT_Modules N4/N5/N6 are 10,000. MOD_TOTAL_COINS_INVESTED
    // uses rows 1..(level-1). EPC_MOD_DISCOUNT includes row level.
    expect(modulePresetCoinsInvested([0, 0, 0, 0], [0, 0, 0, 0])).toBe(0)
    expect(modulePresetCoinsInvested([1, 0, 0, 0], [3, 0, 0, 0])).toBe(20_000)
    expect(modulePresetCoinsInvested([4, 0, 0, 0], [3, 0, 0, 0])).toBe(50_000)
    expect(moduleCoinsInvested([4, 0, 0, 0, 3, 0, 0, 0])).toBe(130_000)
  })

  it('combines the four factors without a new multiplier', () => {
    // The current cached eEcon DV5 and eEcon Stones DO5 share this raw example.
    const result = computeEffectiveEconomy({
      ...profile, coinsPerKill: { ...profile.coinsPerKill, value: 1.8025 },
    }, ZERO_EFFECTIVE_ECONOMY_LEVELS)
    expect([result.base, result.sync, result.spotlight, result.waveBoost, result.effectiveEconomy])
      .toEqual([1.8025, 1, 1, 1, 1.8025])
  })

  it('keeps Golden Bot base and plus costs on their native schedules', () => {
    const bot = findBotByName('Golden Bot')
    // DVT_Bot AR/AT/AV/AX versus AZ, level 1 and 4 after the base row.
    expect([bot?.costs[1], bot?.costs[4], bot?.plus?.costs[1], bot?.plus?.costs[4]])
      .toEqual([100, 220, 100, 250])
  })

  it('ranks BHD through Ancestral and only buys Mythic on the next step', () => {
    const config = assisted('blackHoleDigestor', 0.05, {
      ...profile, freeUpgradeAttack: { ...profile.freeUpgradeAttack, value: 0.6 },
    })
    const result = plan('blackHoleDigestor', config, 3)
    // EF5 uses 1 + 0.6 * rarity effect and E6 charges each individual rarity.
    expect(result.steps.map(({ level, cost }) => [level, cost])).toEqual([[3, 1200], [4, 1400]])
    expect(result.startingEffectiveEconomy).toBeCloseTo(1.03, 14)
    expect(result.steps[0].rankingScore).toBeCloseTo(0.0000112023898431665, 16)
    expect(result.steps[0].value).toBeCloseTo(1.042, 14)
    expect(result.steps[0].gain).toBeCloseTo(0.012, 14)
    expect(result.steps[0].roi).toBeCloseTo(0.000010, 15)
    expect(result.finalEffectiveEconomy).toBeCloseTo(1.06, 14)
  })

  it('uses independent one-weapon sync goldens for GC and MVN', () => {
    const config: EffectiveEconomyConfig = {
      ...profile,
      recoveryPackageChance: { ...profile.recoveryPackageChance, value: 0.7 },
      weapons: { ...profile.weapons, goldenTower: { ...profile.weapons.goldenTower, unlocked: true, goldenCombo: -1 } },
    }
    const compressor = plan('galaxyCompressor', assisted('galaxyCompressor', -10, config))
    const nexus = plan('multiverseNexus', assisted('multiverseNexus', 20, config))
    // GT 5x for 15 s. EG uses round(300*35/(35+0.7*GC),1); the
    // cycle has floor(cooldown) entries and its threshold keeps the fraction.
    // EH uses 300+MVN. No other weapons or Golden Combo are active.
    expect(compressor.steps[0].rankingScore).toBeCloseTo(0.0000106518680220402, 16)
    expect(compressor.steps[0].value).toBeCloseTo(1.252100840336134, 13)
    expect(nexus.steps[0].rankingScore).toBeCloseTo(0.00000509337860780985, 16)
    expect(nexus.steps[0].value).toBeCloseTo(1.193548387096774, 13)
    expect(compressor.steps[0].cost).toBe(1000)
    expect(nexus.steps[0].cost).toBe(1000)
  })

  it('does not invent a rarity purchase with no assist, a matching primary, or a capped or zero-effect assist', () => {
    const digestor = assisted('blackHoleDigestor', 0.03)
    expect(plan('blackHoleDigestor', digestor).steps).toEqual([])
    expect(plan('blackHoleDigestor', assisted('blackHoleDigestor', 0.1)).steps).toEqual([])
    expect(plan('blackHoleDigestor', {
      ...digestor, generator: { ...digestor.generator, hasAssist: false },
    }).steps).toEqual([])
    expect(plan('blackHoleDigestor', {
      ...digestor,
      uniques: { ...digestor.uniques, blackHoleDigestor: { primary: 0.05, assist: 0.03 } },
    }).steps).toEqual([])
  })
})
