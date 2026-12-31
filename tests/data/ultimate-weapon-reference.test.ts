import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EFFECTIVE_PATHS_SOURCE } from '../../src/mechanics/effective-paths/credits'
import { DOME_EHP_UPGRADES } from '../../src/mechanics/effective-paths/ehp-dome'
import { uwStoneChartData } from '../../src/data/ultimate-weapons/stones.data'

interface UwReference {
  capture: { version: string; driveVersion: string; sha256: string }
  weapons: Array<{
    name: string
    stats: Array<{
      stat: string
      levels: Array<{ level: number; display: string; value?: number; cost: number }>
    }>
  }>
}

const reference = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'fixtures', 'data', 'effective-paths-ultimate-weapons.json'), 'utf8'),
) as UwReference

/** Compare the displayed number independently of units and thousands separators. */
function normalizeValue(raw: string | number): string {
  const text = String(raw ?? '').trim().toLowerCase().replace(/,/g, '')
  if (!text) return ''
  const match = text.match(/^[x#]?\s*(-?[\d.]+)\s*(?:[x°]|s|%)?$/)
  return match ? String(Number.parseFloat(match[1])) : text
}

const ourWeapons = Object.values(uwStoneChartData)

describe('ultimate weapons against the Effective Paths reference', () => {
  it('pins the captured revision and matches all ten weapons', () => {
    const { version, driveVersion, sha256 } = EFFECTIVE_PATHS_SOURCE
    expect(reference.capture).toEqual({ version, driveVersion, sha256 })
    expect(reference.weapons).toHaveLength(10)
    expect(reference.weapons.map(weapon => weapon.name).sort()).toEqual(ourWeapons.map(weapon => weapon.name).sort())
  })

  it.each(reference.weapons)('agrees on every $name upgrade value and cost', (weapon) => {
    const ours = ourWeapons.find(entry => entry.name === weapon.name)
    if (!ours) throw new Error(`Missing chart weapon "${weapon.name}"`)
    expect(weapon.stats).toHaveLength(4)
    expect(ours.stats).toHaveLength(weapon.stats.length)
    for (const [index, theirStat] of weapon.stats.entries()) {
      const ourStat = ours.stats[index]
      const expected = theirStat.levels.map(({ level, display, cost }) => ({
        level, value: normalizeValue(display), cost,
      }))
      const actual = ourStat.levels.map(({ level, value, cost }) => ({
        level: Number(level), value: normalizeValue(value), cost: cost === 'Unlock' ? 0 : Number(cost),
      }))
      expect(actual, `${weapon.name} ${theirStat.stat}`).toEqual(expected)
    }
  })

  it('checks all 93 raw Dome entries against the planner\'s ladder', () => {
    const dome = reference.weapons.find(weapon => weapon.name === 'The Dome')
    if (!dome) throw new Error('Missing Dome workbook reference')
    expect(dome.stats.map(stat => [stat.stat, stat.levels.length])).toEqual([
      ['Block', 36], ['Amplification', 20], ['Cooldown', 26], ['Preservation', 11],
    ])
    // The planner reads its ladder out of the stone table, so this is the workbook against both.
    const ladders = [
      DOME_EHP_UPGRADES.domeBlock, DOME_EHP_UPGRADES.domeAmplification,
      DOME_EHP_UPGRADES.domeCooldown, DOME_EHP_UPGRADES.domePreservation,
    ]
    for (const [index, ladder] of ladders.entries()) {
      const { levels } = dome.stats[index]
      expect(ladder.maxLevel, ladder.name).toBe(levels.length - 1)
      expect(ladder.costs, ladder.name).toEqual(levels.slice(1).map(level => level.cost))
      for (const [level, value] of ladder.values.entries()) expect(value, ladder.name).toBeCloseTo(levels[level].value ?? Number.NaN, 12)
    }
  })

  it('keeps Death Wave damage costs on their own progression', () => {
    // Level 30 once read 4081 here where the workbook said 3406; past the early levels the cost
    // deltas rise by a constant 75, which is how the fault was found without leaving the repo.
    const damage = ourWeapons.find(weapon => weapon.name === 'Death Wave')?.stats[0]
    const costs = (damage?.levels ?? []).map(level => Number(level.cost))
    const deltas = costs.slice(1).map((cost, index) => cost - costs[index])
    const tail = deltas.slice(-4)
    for (let index = 1; index < tail.length; index += 1) {
      expect(tail[index] - tail[index - 1]).toBe(75)
    }
  })
})
