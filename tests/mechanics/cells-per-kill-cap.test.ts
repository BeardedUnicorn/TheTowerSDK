import { describe, expect, it } from 'vitest'
import { computeWorkshopEnhancementMaxLevel, getWorkshopCostsByKey } from '../../src/data'
import { buildCellsPerKillBonusRoiRows, cellsPerKillBonusMult } from '../../src/mechanics'
import { buildCoinSimulationInputFromSnapshot, toExportSnapshot } from '../../src/save'
import { PLANNING_SAVE } from '../helpers/planning-fixture'

/**
 * The game sells 300 levels of Cells / Kill Bonus. The multiplier and the table of what each level
 * returns stopped at 200, the cap before the enhancement caps were raised.
 */
describe('the Cells / Kill Bonus past level 200', () => {
  const CAP = computeWorkshopEnhancementMaxLevel('WSP_CELLS_PER_KILL_BONUS')

  it('counts every level the game sells, and none past the last', () => {
    expect(CAP).toBe(300)
    expect(cellsPerKillBonusMult(0)).toBe(1)
    expect(cellsPerKillBonusMult(200)).toBe(3)
    expect(cellsPerKillBonusMult(250)).toBeCloseTo(3.5, 10)
    expect(cellsPerKillBonusMult(CAP)).toBe(4)
    expect(cellsPerKillBonusMult(CAP + 50)).toBe(4)
  })

  it('prices a return for each of them', () => {
    // Every row simulates the run twice, so a short one, on a tier that has elites by then.
    const { input } = buildCoinSimulationInputFromSnapshot(toExportSnapshot(PLANNING_SAVE)!, 20, 100)!
    const rows = buildCellsPerKillBonusRoiRows({ ...input, cellsPerKillBonusLevel: 198 })
    expect(rows.map(row => row.nextLevel).sort((a, b) => a - b)).toEqual(Array.from({ length: CAP - 198 }, (_, index) => 199 + index))
    expect(rows.every(row => row.marginalGain > 0 && row.costLabel !== '—')).toBe(true)
    expect(getWorkshopCostsByKey('WSP_CELLS_PER_KILL_BONUS')).toHaveLength(CAP)
  })
})
