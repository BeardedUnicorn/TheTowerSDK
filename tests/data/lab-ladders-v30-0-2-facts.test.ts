import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { computeLabValueAtLevel, findToolLabBySlug } from '../../src/data'
import { LAB_CATALOG } from '../../src/data/labs/catalog.data'
import { findLabResearchRecord } from '../../src/data/labs/research'
import { costIsWrittenFrom, timeIsWrittenFrom } from '../helpers/lab-ladder-written'

/*
 * Every LAB_CATALOG ladder against game data v30.0.2 (facts/v30.0.2/lab-ladders.json), with no
 * cost or time modifier. A level may differ from the game only by how it is written
 * (tests/helpers/lab-ladder-written.ts).
 *
 * v30 added levels to three labs: Presets 6 (Perk Presets, 350T coins as the patch notes say),
 * First Perk Choice 2 and 3, and Ban Perks 9. Their cost and time were not known before this
 * build was read (facts/v30.0.0/announced-not-read.json).
 *
 * The v29.2.1 facts held no ladder for the card masteries, the effect-ban labs or the
 * battle-condition labs; these do, and every catalog level of them agrees. One did not, and now
 * carries the game's value: Generator Effect Bans L2 took 3000 h, not 3900 h.
 */
interface FactLevel { level: number, cost: number, seconds: number, benefit: number }
interface FactLab { index: number, levelMax: number, levels: FactLevel[] }
const facts: { gameVersion: string, build: number, labs: FactLab[] }
  = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/lab-ladders.json', import.meta.url), 'utf8'))

const factByIndex = new Map(facts.labs.map(lab => [lab.index, lab]))
const indexOf = (slug: string) => findLabResearchRecord(slug)?.index


describe('lab ladders, as game data v30.0.2 has them', () => {
  it('reads facts for the right build', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(facts.build).toBe(1330)
  })

  const compared = LAB_CATALOG.filter(row => factByIndex.has(indexOf(row.slug) ?? -1))

  it.each(compared.map(row => [row.slug, row] as const))('%s costs and takes what the game asks at every level', (_slug, row) => {
    const lab = factByIndex.get(indexOf(row.slug)!)!
    const levels = row.levels.filter(level => level.level > 0)
    expect(levels.map(level => level.level)).toEqual(lab.levels.map(level => level.level))
    const wrong: string[] = []
    for (const [i, level] of levels.entries()) {
      const game = lab.levels[i]
      if (!costIsWrittenFrom(level.cost, game.cost)) wrong.push(`L${level.level} cost ${level.cost}, game ${game.cost}`)
      if (!timeIsWrittenFrom(level.duration, game.seconds)) wrong.push(`L${level.level} time ${level.duration}, game ${game.seconds} s`)
    }
    expect(wrong).toEqual([])
  })

  it.each([
    // [slug, level, coins, seconds]: the levels v30 added, and the one the catalog had wrong.
    ['card_presets', 6, 350e12, 1_555_200],
    ['first_perk_choice', 2, 1e12, 1_728_000],
    ['first_perk_choice', 3, 1e15, 6_912_000],
    ['ban_perks', 9, 1e16, 57_643_200],
    ['generator_effect_bans', 2, 5e14, 10_800_000],
  ] as const)('%s L%d is in the catalog at the game value', (slug, level, cost, seconds) => {
    const row = LAB_CATALOG.find(entry => entry.slug === slug)
    expect(row?.levels.length).toBe(factByIndex.get(indexOf(slug)!)?.levelMax)
    const at = row?.levels.find(entry => entry.level === level)
    expect(at, `${slug} L${level}`).toBeDefined()
    expect(costIsWrittenFrom(at!.cost, cost)).toBe(true)
    expect(timeIsWrittenFrom(at!.duration, seconds)).toBe(true)
  })

  it.each([
    ['recovery_package_amount', 1], ['max_interest', 1], ['battle_condition_reduction', 100],
  ] as const)('%s gives what the game gives at every level', (slug, scale) => {
    // The catalog holds the last one in percent, the game as a fraction.
    const lab = findToolLabBySlug(slug)!
    for (const { level, benefit } of factByIndex.get(indexOf(slug)!)!.levels) {
      expect(computeLabValueAtLevel(lab, level), `L${level}`).toBeCloseTo(benefit * scale, 4)
    }
  })
})
