import { describe, expect, it } from 'vitest'
import { BOT_UPGRADES_DATA } from '../../src/data/bots/data'
import { readBotsMedalAllocationFromSave, readBotsMedalsSpentFromSave } from '../../src/save/bots'
import type { BotsSaveExtract } from '../../src/save/bots'

const extract = (rows: Record<string, { statLevels?: number[], unlocked?: boolean }>) => ({
  labLevels: {},
  bots: BOT_UPGRADES_DATA.map((bot, index) => ({
    index, label: bot.label, name: bot.label, active: true, plusUnlocked: false, plusLevel: 0,
    unlocked: rows[bot.label]?.unlocked ?? false,
    statLevels: rows[bot.label]?.statLevels ?? [],
  })),
}) as unknown as BotsSaveExtract

describe('medals spent, by bot', () => {
  it('charges a stat upgrade to its own bot and keeps the unlocks apart', () => {
    const before = readBotsMedalAllocationFromSave(extract({ 'Golden Bot': { unlocked: true }, 'Flame Bot': { unlocked: true } }))
    const after = readBotsMedalAllocationFromSave(extract({ 'Golden Bot': { unlocked: true, statLevels: [2] }, 'Flame Bot': { unlocked: true } }))

    // The first bot costs 150 medals and the second 300, whichever they were.
    expect(before).toMatchObject({ unlocks: 450, total: 450 })
    expect(before.bots.every(bot => bot.upgrades === 0)).toBe(true)
    // 100 medals for level 1 and 140 for level 2 (facts/v29.0.0/bots.json).
    expect(after.unlocks).toBe(450)
    expect(after.bots.filter(bot => bot.upgrades > 0)).toEqual([{ label: 'Golden Bot', upgrades: 240 }])
  })

  it('charges for the first level of a stat and of a plus', () => {
    const one = extract({ 'Golden Bot': { unlocked: true, statLevels: [1] } })
    expect(readBotsMedalsSpentFromSave(one)).toBe(150 + 100)
    const golden = one.bots.find(bot => bot.label === 'Golden Bot')!
    Object.assign(golden, { statLevels: [], plusUnlocked: true, plusLevel: 1 })
    expect(readBotsMedalsSpentFromSave(one)).toBe(150 + 100)
  })

  it('adds up to the total the other reader gives', () => {
    const all = extract(Object.fromEntries(BOT_UPGRADES_DATA.map((bot, index) =>
      [bot.label, { unlocked: index < 3, statLevels: [index, 2, 1, 3] }])))
    const { unlocks, bots, total } = readBotsMedalAllocationFromSave(all)
    expect(unlocks).toBe(150 + 300 + 600)
    expect(total).toBe(unlocks + bots.reduce((sum, bot) => sum + bot.upgrades, 0))
    expect(readBotsMedalsSpentFromSave(all)).toBe(total)
  })
})
