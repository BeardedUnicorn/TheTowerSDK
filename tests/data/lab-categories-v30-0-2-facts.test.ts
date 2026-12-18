import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { LAB_CATEGORY_BY_INDEX, LAB_CATEGORY_RESEARCH_COUNT } from '../../src/data/generated/labs-categories.generated'

/*
 * The lab screen sections against game data v30.0.2 (facts/v30.0.2/lab-categories.json). The generated table maps
 * every research outside Cards Researches and Battle Condition Researches, which the hand-owned catalog splits finer.
 */
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/lab-categories.json', import.meta.url), 'utf8')) as
  { gameVersion: string, researchCount: number, groups: Record<string, number[]>, categoryByIndex: Record<string, string> }
const LEFT_TO_THE_CATALOG = new Set(['Cards Researches', 'Battle Condition Researches'])

describe('lab categories, as game data v30.0.2 has them', () => {
  it('reads facts for the right build, with every research in one section', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(LAB_CATEGORY_RESEARCH_COUNT).toBe(facts.researchCount)
    expect(Object.values(facts.groups).flat().sort((a, b) => a - b)).toEqual([...Array(facts.researchCount).keys()])
  })

  it('maps every research the game lists outside Cards and Battle Conditions, and no other', () => {
    const expected = Object.entries(facts.categoryByIndex)
      .filter(([, section]) => !LEFT_TO_THE_CATALOG.has(section))
      .map(([index]) => Number(index))
    expect(Object.keys(LAB_CATEGORY_BY_INDEX).map(Number).sort((a, b) => a - b)).toEqual(expected)
  })

  it('lists the four labs new since v29 under Modules', () => {
    for (const index of [253, 254, 255, 256]) {
      expect(facts.categoryByIndex[String(index)], `lab ${index}`).toBe('Modules Researches')
      expect(LAB_CATEGORY_BY_INDEX[index], `lab ${index}`).toBe('Modules')
    }
  })
})
