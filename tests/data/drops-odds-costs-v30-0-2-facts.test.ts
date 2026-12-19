import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  ASSIST_MODULE_MULTIPLIER_STONE_COSTS,
  ASSIST_MODULE_SUBSTAT_STONE_COSTS,
  CARD_TEMPLATES,
  computeLabValueAtLevel,
  findToolLabBySlug,
  getModuleCoinUpgradeCost,
  getModuleRerollCost,
  getModuleShardUpgradeCost,
  MODULE_MERGE_RECIPES,
  MODULE_RARITY_STEP_COSTS,
  PERK_POOL_RATES,
  RARITY_CHANCES,
} from '../../src/data'
import {
  BOSS_REROLL_SHARDS_PROC,
  computeCardDrawOdds,
  FETCH_LOOT_DAILY_CAPS,
  FETCH_LOOT_OUTCOME_WEIGHTS,
  FETCH_MODULE_SHARDS_PER_FIND,
  FLEET_MODULE_SHARD_PROC,
  fleetModuleShardsForSpawnWave,
  getBossRerollShardCount,
  getCommonModuleDropChance,
  getFetchRerollShardCount,
  getFleetRewardRow,
  getRareModuleDropChance,
  getShatterShards,
  MODULE_BANNER_RULES,
} from '../../src/mechanics'

/** Drops, odds and module prices against game data v30.0.2 (`facts/v30.0.2/`). */
const read = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../../facts/v30.0.2/${name}.json`, import.meta.url), 'utf8')) as T
const drops = read<{
  bossModule: { common: number, rare: number, perLabValue: number }
  rerollShards: { bossChance: number, byTier: number[], fleetByTier: number[], fetchByTier: number[] }
  fleet: { moduleShardChance: number, from: number, wavesPerStep: number, to: number }
  fetch: { shares: Record<string, number>, moduleShardsPerFind: number, perDay: Record<string, number> }
}>('drop-rules')
const odds = read<{
  cards: { rarityChance: number[], rows: { maxed: string[], pull: number[], panel: number[] }[] }
  perks: { shares: Record<string, number> }
  modules: { pityPulls: number, maxedMultiplier: number }
}>('draw-odds')
const costs = read<{
  rerollByLocked: number[], levelShards: number[], levelCoins: number[], shatter: Record<string, number>
  merge: { rarity: string, fodderRarity: string, fodder: number, sameModule: boolean }[]
  assist: { uniqueEffect: number[], mainEffect: number[], subEffects: number[] }
}>('module-costs')
const tiers = Array.from({ length: 24 }, (_, i) => i + 1)

describe('drops of game data v30.0.2', () => {
  it('give a boss its module and reroll shard chances', () => {
    expect(getCommonModuleDropChance(0)).toBeCloseTo(drops.bossModule.common, 9)
    expect(getRareModuleDropChance(0)).toBeCloseTo(drops.bossModule.rare, 9)
    expect(getCommonModuleDropChance(1) - getCommonModuleDropChance(0)).toBeCloseTo(drops.bossModule.perLabValue, 9)
    expect(getCommonModuleDropChance(0, 0.03)).toBeCloseTo(drops.bossModule.common + 0.03, 9)
    expect(BOSS_REROLL_SHARDS_PROC).toBe(drops.rerollShards.bossChance)
  })

  it('pay reroll shards by tier for a boss, a fleet and Fetch', () => {
    expect(tiers.map(tier => getBossRerollShardCount(tier, 0))).toEqual(drops.rerollShards.byTier)
    expect(tiers.map(tier => getFleetRewardRow(tier)!.rerollShards)).toEqual(drops.rerollShards.fleetByTier)
    expect(tiers.map(getFetchRerollShardCount)).toEqual(drops.rerollShards.fetchByTier)
  })

  it('pay fleet module shards by wave', () => {
    const { moduleShardChance, from, wavesPerStep, to } = drops.fleet
    expect(FLEET_MODULE_SHARD_PROC).toBe(moduleShardChance)
    for (const wave of [1, 249, 250, 2500, 4999, 5000, 9000]) {
      expect(fleetModuleShardsForSpawnWave(wave), `wave ${wave}`).toBe(Math.min(to, from + Math.floor(wave / wavesPerStep)))
    }
  })

  it('split a Fetch find the way the SDK does', () => {
    const w = FETCH_LOOT_OUTCOME_WEIGHTS
    expect({
      coins: w.coins, gem: w.gems, medal: w.medals, rerollShards: w.rerollShards,
      moduleShards: w.cannonShard + w.armorShard + w.generatorShard + w.coreShard,
      commonModule: w.commonModule, rareModule: w.rareModule,
    }).toEqual(drops.fetch.shares)
    expect(FETCH_MODULE_SHARDS_PER_FIND).toBe(drops.fetch.moduleShardsPerFind)
    const { gems, medals, commonModule, rareModule } = FETCH_LOOT_DAILY_CAPS
    expect({ gem: gems, medal: medals, commonModule, rareModule }).toEqual(drops.fetch.perDay)
  })
})

describe('odds of game data v30.0.2', () => {
  it.each(odds.cards.rows.map(row => [row.maxed.join(' and ') || 'nothing', row] as const))('with %s maxed, a pull and the panel', (_name, row) => {
    const result = computeCardDrawOdds(CARD_TEMPLATES.map(card => ({ card: card.id, rarity: card.rarity, drawable: !row.maxed.includes(card.rarity) })))
    const list = (shares: typeof result.rarities) => [shares.common, shares.rare, shares.epic]
    list(result.rarities).forEach((share, i) => expect(share).toBeCloseTo(row.pull[i], 6))
    list(result.panelRarities).forEach((share, i) => expect(share).toBeCloseTo(row.panel[i], 6))
    expect(result.cards.reduce((sum, card) => sum + card.chance, 0)).toBeCloseTo(1, 9)
  })

  it('pick a rarity, a perk kind and a pity Epic', () => {
    expect([RARITY_CHANCES.common, RARITY_CHANCES.rare, RARITY_CHANCES.epic]).toEqual(odds.cards.rarityChance)
    const rate = Object.fromEntries(PERK_POOL_RATES.map(row => [row.pool, row.chancePercent / 100]))
    expect({ ultimateWeapon: rate.ultimate_weapon, tradeOff: rate.trade_off, standard: rate.standard }).toEqual(odds.perks.shares)
    expect(MODULE_BANNER_RULES.epicPity).toBe(odds.modules.pityPulls)
    expect(MODULE_BANNER_RULES.maxedChanceMultiplier).toBe(odds.modules.maxedMultiplier)
  })
})

describe('module prices of game data v30.0.2', () => {
  it('match for rerolls, levels and assist modules', () => {
    expect(costs.rerollByLocked.map((_, locked) => getModuleRerollCost(locked))).toEqual(costs.rerollByLocked)
    expect(costs.levelShards.map((_, i) => getModuleShardUpgradeCost(i + 2))).toEqual(costs.levelShards)
    expect(costs.levelCoins.map((_, i) => getModuleCoinUpgradeCost(i + 2))).toEqual(costs.levelCoins)
    expect(ASSIST_MODULE_MULTIPLIER_STONE_COSTS).toEqual(costs.assist.mainEffect)
    expect(ASSIST_MODULE_SUBSTAT_STONE_COSTS).toEqual(costs.assist.subEffects)
    expect(MODULE_RARITY_STEP_COSTS).toEqual(costs.assist.uniqueEffect)
  })

  it('return the same shards from shattering, with the lab\'s 20% a level', () => {
    const lab = findToolLabBySlug('shatter_shards')!
    const rarities = [['common', 'Common'], ['rare', 'Rare'], ['rarePlus', 'Rare +'], ['epic', 'Epic']] as const
    for (const [rarity, name] of rarities) {
      for (const level of [0, 1, 5]) {
        const benefit = level === 0 ? 0 : computeLabValueAtLevel(lab, level)
        expect(getShatterShards(rarity, benefit), `${name} L${level}`)
          .toBe(costs.shatter[name] + Math.floor(costs.shatter[name] * level * 0.2 + 1e-9))
      }
    }
  })

  it('merge by the same recipes', () => {
    const grade = (rarity: string, plus: boolean) => `${rarity}${plus ? ' +' : ''}`
    for (const row of costs.merge) {
      const star = row.rarity.startsWith('Ancestral')
      const recipe = MODULE_MERGE_RECIPES.find(entry => star ? entry.addsStar : !entry.addsStar && grade(entry.baseRarity, entry.basePlus) === row.rarity)!
      expect({ fodderRarity: grade(recipe.fodderRarity, recipe.fodderPlus), fodder: recipe.fodderCount, sameModule: recipe.matchMode === 'template' }, row.rarity)
        .toEqual({ fodderRarity: row.fodderRarity, fodder: row.fodder, sameModule: row.sameModule })
    }
  })
})
