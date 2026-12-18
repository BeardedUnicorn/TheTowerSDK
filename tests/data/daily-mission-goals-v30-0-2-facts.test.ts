import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { DAILY_MISSION_GOALS } from '../../src/data/generated/daily-mission-goals.generated'

/*
 * The daily mission pool against game data v30.0.2 (facts/v30.0.2/daily-mission-goals.json): every mission's text,
 * type, goals per tier and what it needs.
 */
interface Mission { index: number, text: string, missionType: string, goalValues: number[], requiredTier?: number, requirementIndex?: number }
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.2/daily-mission-goals.json', import.meta.url), 'utf8')) as
  { gameVersion: string, missions: Mission[] }

describe('daily missions, as game data v30.0.2 has them', () => {
  it('reads facts for the right build', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(DAILY_MISSION_GOALS).toHaveLength(facts.missions.length)
  })

  it('ships every mission as the game has it', () => {
    for (const m of facts.missions) {
      const shipped = DAILY_MISSION_GOALS[m.index]!
      expect(shipped, `mission ${m.index}`).toEqual({
        index: m.index,
        missionType: m.missionType,
        text: m.text,
        goals: m.goalValues,
        ...(m.requiredTier ? { requiredTier: m.requiredTier } : {}),
        ...(m.requirementIndex != null ? { requirementIndex: m.requirementIndex } : {}),
      })
    }
  })

  it('names the workshop missions by the category they need', () => {
    // Bounce Shot and Super Crit are attack upgrades; knockback, orbs and land mines defense upgrades.
    expect(DAILY_MISSION_GOALS.slice(10, 15).map(m => m.missionType)).toEqual(
      ['AtkUpgrade', 'AtkUpgrade', 'DefUpgrade', 'DefUpgrade', 'DefUpgrade'])
  })
})
