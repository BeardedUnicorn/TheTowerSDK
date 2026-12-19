import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  computeWaveCombatDurationSeconds,
  computeWaveInterCooldownSeconds,
  UPTIME_WAVE_INTER_COOLDOWN_AT_MAX_WA_SECONDS,
} from '../../src/mechanics/uptime/compute'
import { WAVE_SPAWN_TIMER_QUANTUM_SECONDS_V29 } from '../../src/mechanics/waves/spawn-gate-constants'
import { expectedSpawnedOrdinaryEnemiesPerWave, spawnRollsPerWave } from '../../src/mechanics/waves/spawn-loop'
import { waveUpdateFixedIntGatePassRate } from '../../src/mechanics/waves/update-spawn-gate-pass'

/*
 * How long a wave is and how it spawns its ordinary enemies, against game data v30.0.2
 * (facts/v30.0.2/spawn-loop.json, with the chances of wave-spawns.json and tournament-waves.json).
 */
const read = (name: string) => JSON.parse(readFileSync(new URL(`../../facts/v30.0.2/${name}.json`, import.meta.url), 'utf8'))
interface Row { fromWave: number, spawnChance: number, doubleSpawnChance: number }
const facts = read('spawn-loop') as {
  gameVersion: string
  lengthSeconds: number
  cooldownSeconds: number
  cooldownTournamentFactor: number
  rollSeconds: number
  enemyBalancePercent: number
  rollsPerWave: { frameSeconds: number, cooldownSeconds: number, rolls: number[] }[]
}
const campaign = read('wave-spawns').tiers as Record<string, { rows: Row[] }>
const leagues = read('tournament-waves').leagues as Record<string, { tier: number, rows: Row[] }>
const accelerator = (read('cards').cards as { cardId: string, levelValues: number[] }[]).find(card => card.cardId === 'WaveAccelerator')!

const rowAt = (rows: Row[], wave: number) => rows.filter(row => row.fromWave <= wave).at(-1)!
/* A draw from 0 to 99 is below the spawn chance, and at or below the double-spawn chance. */
const perRoll = (row: Row, extra: number) =>
  Math.ceil(row.spawnChance) / 100 * (1 + extra + (Math.floor(row.doubleSpawnChance) + 1) / 100)

describe('a wave\'s length and spawn loop, as game data v30.0.2 has them', () => {
  it('spawns for 26 s in every mode, then cools down for 9 s, halved in a tournament', () => {
    expect(facts.gameVersion).toBe('v30.0.2')
    expect(computeWaveCombatDurationSeconds(false)).toBe(facts.lengthSeconds)
    expect(computeWaveCombatDurationSeconds(true)).toBe(facts.lengthSeconds)
    expect(computeWaveInterCooldownSeconds(0)).toBe(facts.cooldownSeconds)
    expect(computeWaveInterCooldownSeconds(0, { tournament: true })).toBe(facts.cooldownSeconds * facts.cooldownTournamentFactor)
  })

  it('gives Wave Accelerator its card value at every level', () => {
    accelerator.levelValues.forEach((value, i) => {
      expect(computeWaveInterCooldownSeconds(i + 1), `level ${i + 1}`).toBeCloseTo(facts.cooldownSeconds * value, 5)
    })
    expect(UPTIME_WAVE_INTER_COOLDOWN_AT_MAX_WA_SECONDS).toBeCloseTo(facts.cooldownSeconds * accelerator.levelValues[6]!, 6)
  })

  it('rolls as often as whole waves the game played did, at every frame time', () => {
    expect(WAVE_SPAWN_TIMER_QUANTUM_SECONDS_V29).toBe(facts.rollSeconds)
    for (const row of facts.rollsPerWave) {
      const frame = { tournament: row.cooldownSeconds < facts.cooldownSeconds, gameSpeed: 4, framesPerSecond: 4 / row.frameSeconds }
      row.rolls.forEach((rolls, i) => {
        const sdk = spawnRollsPerWave({ ...frame, firstWave: i === 0 })
        expect(Math.abs(sdk - rolls), `${row.frameSeconds} s frames, wave ${i + 1}: ${sdk} against ${rolls}`).toBeLessThanOrEqual(1)
      })
    }
  })

  it('expects the spawns of those rolls on every tier, with and without Enemy Balance', () => {
    expect(waveUpdateFixedIntGatePassRate()).toBe(facts.enemyBalancePercent / 100)
    for (const [key, { rows }] of Object.entries(campaign)) {
      for (const wave of [2, 6, 20, 99, 700, 1000, 2500, 6500, 9000]) {
        const tier = Number(key)
        expect(expectedSpawnedOrdinaryEnemiesPerWave({ tier, wave }), `tier ${key} wave ${wave}`)
          .toBeCloseTo(280 * perRoll(rowAt(rows, wave), 0), 6)
        expect(expectedSpawnedOrdinaryEnemiesPerWave({ tier, wave, enemyBalance: true }), `tier ${key} wave ${wave}, card`)
          .toBeCloseTo(280 * perRoll(rowAt(rows, wave), 0.8), 6)
      }
    }
  })

  it('expects a tournament\'s spawns, and adds More Enemies at its percentage', () => {
    for (const { tier, rows } of Object.values(leagues)) {
      for (const wave of [2, 250, 1000, 6500]) {
        expect(expectedSpawnedOrdinaryEnemiesPerWave({ tier, wave, tournament: true, moreEnemiesPercent: 12 }))
          .toBeCloseTo(244 * perRoll(rowAt(rows, wave), 0.12), 6)
      }
    }
  })
})
