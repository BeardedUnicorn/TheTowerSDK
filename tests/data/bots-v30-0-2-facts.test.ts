import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  BOT_BASE_UNLOCK_COSTS, BOT_PLUS_BASE_BENEFIT_V29, BOT_PLUS_BENEFIT_PER_LEVEL_V29, BOT_PLUS_MAX_LEVEL_V29,
  BOT_PLUS_UNLOCK_COST, BOT_SYNC_SLOT_UPGRADE_COSTS, BOT_SYNC_UNLOCK_COST, BOT_UPGRADES_DATA,
} from '../../src/data/bots/data'

/*
 * The bot catalog against game data v30.0.2 (facts/v30.0.2/bots.json). The game tables are the same
 * as v29.0.0's (facts/v29.0.0/bots.json); this pins the catalog to the newest build's.
 *
 * The catalog writes stats in display units and order: a percentage stat stores 0.2 in the game and
 * 20 here with unit '%'. Everything else is compared as the game stores it.
 */
interface FactStat { slot: number, statName: string, maxLevel: number, baseBenefit: number, benefitPerLevel: number }
interface FactBot {
  botType: number, name: string, stats: FactStat[]
  plus: { maxLevel: number, baseBenefit: number, benefitPerLevel: number, upgradeCosts: number[] }
}
const facts: {
  gameVersion: string, levelUpCost: { costs: number[] }, unlockCostsByOwned: number[]
  botPlus: { unlockCost: number }, synchronicity: { unlockCost: number, upgradeCosts: number[] }, bots: FactBot[]
} = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/bots.json', import.meta.url), 'utf8'))

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b))
const asDisplayed = (game: number, unit: string | undefined) => (unit === '%' ? game * 100 : game)

describe('bots, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, and the v29 tables are unchanged', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    const v29 = JSON.parse(readFileSync(new URL('../../facts/v29.0.0/bots.json', import.meta.url), 'utf8'))
    expect(facts.bots).toEqual(v29.bots)
  })

  it('prices unlocks, Bot+ and Synchronicity as the game does', () => {
    expect(BOT_BASE_UNLOCK_COSTS.slice(1)).toEqual(facts.unlockCostsByOwned)
    expect(BOT_PLUS_UNLOCK_COST).toBe(facts.botPlus.unlockCost)
    expect(BOT_SYNC_UNLOCK_COST).toBe(facts.synchronicity.unlockCost)
    expect([...BOT_SYNC_SLOT_UPGRADE_COSTS]).toEqual(facts.synchronicity.upgradeCosts)
  })

  it('has the game\'s Bot+ tables by bot type', () => {
    expect([...BOT_PLUS_MAX_LEVEL_V29]).toEqual(facts.bots.map(bot => bot.plus.maxLevel))
    facts.bots.forEach((bot, i) => {
      expect(near(BOT_PLUS_BASE_BENEFIT_V29[i], bot.plus.baseBenefit), `${bot.name} Bot+ base`).toBe(true)
      expect(near(BOT_PLUS_BENEFIT_PER_LEVEL_V29[i], bot.plus.benefitPerLevel), `${bot.name} Bot+ step`).toBe(true)
    })
  })

  it.each(facts.bots.map(bot => [bot.name, bot] as const))('%s: every stat, level cost and Bot+ cost', (name, bot) => {
    const row = BOT_UPGRADES_DATA.find(entry => entry.name === name)
    expect(row, name).toBeDefined()
    expect(row!.costs.slice(1)).toEqual(facts.levelUpCost.costs.slice(0, row!.costs.length - 1))
    expect([...row!.statOrder].sort()).toEqual(bot.stats.map(stat => stat.statName).sort())
    for (const stat of bot.stats) {
      const ours = row!.stats[stat.statName]
      expect(ours.maxLevel, `${name} ${stat.statName} max`).toBe(stat.maxLevel)
      expect(near(ours.base, asDisplayed(stat.baseBenefit, ours.unit)), `${name} ${stat.statName} base`).toBe(true)
      expect(near(ours.perLevel, asDisplayed(stat.benefitPerLevel, ours.unit)), `${name} ${stat.statName} step`).toBe(true)
    }
    const plus = row!.plus!
    const plusStat = Object.values(plus.stats)[0]
    expect(plusStat.maxLevel).toBe(bot.plus.maxLevel)
    expect(plus.costs.slice(1, bot.plus.maxLevel + 1)).toEqual(bot.plus.upgradeCosts)
    expect(near(plusStat.base, asDisplayed(bot.plus.baseBenefit, plusStat.unit))).toBe(true)
    expect(near(plusStat.perLevel, asDisplayed(bot.plus.benefitPerLevel, plusStat.unit))).toBe(true)
  })
})
