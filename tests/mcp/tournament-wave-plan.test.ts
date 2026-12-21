/**
 * `tournament_wave_plan` answers from a save: it fits the save's own tournaments and returns a list
 * for each wave with the fit beside it, or says what is missing. Nothing is planned from a guess.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error — the MCP server is plain ESM JavaScript with no declarations.
import { TOOLS } from '../../mcp/server.mjs'

type Answer = Record<string, any>
const run = (args: Record<string, unknown> = {}): Promise<Answer> =>
  Promise.resolve((TOOLS as Record<string, { run: (a: unknown) => unknown }>).tournament_wave_plan!.run(args)) as Promise<Answer>

const levels = (length: number, set: Record<number, number>) => Array.from({ length }, (_, index) => set[index] ?? 0)
const tournament = (day: string, wave: number, skipped: number) => ({
  Tier: 5, Wave: wave, BattleDate: `${day}T10:00:00.000Z`, IsTournament: true, KilledBy: 0, RealTimeThisRound: 600,
  DamageTaken: 4e9, DefensePercentBlocked: 6e9, RecoveryPackagesThisRound: 50, RecoveryPackagesRegen: 3e9, WavesSkippedThisRound: skipped,
  TotalEnemiesDestroyedThisRound: 5000, TotalBasic: 3000, TotalFast: 800, TotalTank: 700, TotalRanged: 500, TotalBoss: 40,
  ProjectilesDamage: 5e17, OrbDamage: 4e17, ThornDamage: 1e17,
})
const EXPORT = {
  ExportVersion: 1,
  ExportedAt: '2026-11-24T09:30:00.000Z',
  VersionNumber: 1296,
  DataVersion: 35,
  CurrentTier: 3,
  LeagueID: 2,
  UpgradeWorkshopLevel: levels(20, { 0: 300, 1: 50, 2: 40, 3: 40 }),
  UpgradeWorkshopDefenseLevel: levels(20, { 0: 500, 2: 40 }),
  UpgradeWorkshopUtilityLevel: levels(20, { 8: 20, 9: 20, 10: 30 }),
  BattleHistory: [tournament('2026-11-18', 450, 395), tournament('2026-11-21', 470, 413)],
}

let directory: string
let savePath: string
let emptyPath: string

beforeAll(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tournament-wave-plan-'))
  savePath = path.join(directory, 'tool_export.json')
  emptyPath = path.join(directory, 'no-tournaments.json')
  fs.writeFileSync(savePath, JSON.stringify(EXPORT))
  fs.writeFileSync(emptyPath, JSON.stringify({ ...EXPORT, BattleHistory: [] }))
})
afterAll(() => fs.rmSync(directory, { recursive: true, force: true }))

describe('tournament_wave_plan', () => {
  it('plans for the league the save is in, nearer waves first, with the fit beside it', async () => {
    const answer = await run({ path: savePath, wave: 600, coinsPerDay: 1e9 })
    expect(answer.error).toBeUndefined()
    expect(answer.league).toBe('Gold')
    expect(answer.plans.map((plan: Answer) => plan.targetWave)).toEqual([500, 550, 600])
    const [near, , far] = answer.plans
    expect(near.days).toBeLessThanOrEqual(far.days)
    for (const plan of answer.plans) {
      if (plan.reachable) expect(plan.chance).toBeGreaterThanOrEqual(0.5)
      expect(plan.medianRange.low).toBeLessThanOrEqual(plan.medianRange.high)
      for (const purchase of plan.purchases) expect(purchase.toLevel).toBeGreaterThan(purchase.fromLevel)
    }
    for (const plan of answer.plans) {
      expect(plan.secondOpinion.days).toBeGreaterThanOrEqual(0)
      expect(typeof plan.secondMedian).toBe('number')
    }
    expect(typeof answer.fit.secondHeldOutError).toBe('number')
    expect(answer.fit.runsUsed).toBe(2)
    expect(typeof answer.fit.heldOutError).toBe('number')
    expect(answer.fit.anchor).toMatchObject({ league: 'Gold', runs: 1 })
    expect(answer.excluded.map((row: Answer) => row.name)).toContain('Perk labs')
    expect(answer.excluded).toContainEqual({ name: 'Assist Module Bonus - Cannon lab', reason: 'no assist Cannon module is equipped' })
    expect(answer.notes.join(' ')).toContain('No conditions were named')
  /* Fits and plans three waves; beside the rest of `pnpm verify` it has passed the default five seconds. */
  }, 60_000)

  it('measures from recorded waves, and says so', async () => {
    const recorded = (day: string, endWave: number) => ({
      endedAt: `${day}T10:00:05.000Z`, endWave, conditions: ['Orb Resistance'],
      /* A film every ten waves: damage thrown grows with the wave, as enemies outlive more shots. */
      waves: Array.from({ length: endWave / 10 }, (_, i) => ({ wave: 10 * (i + 1), enemies: 180 * (i + 1), damageTaken: 1.2 ** (i + 1), damageBlocked: 2 * 1.2 ** (i + 1) })),
    })
    const file = path.join(directory, 'recordings.json')
    fs.writeFileSync(file, JSON.stringify({ recordings: [recorded('2026-11-18', 450), recorded('2026-11-21', 470)] }))
    const answer = await run({ path: savePath, wave: 500, nearerWaves: [], coinsPerDay: 1e9, recordingsPath: file })
    expect(answer.error).toBeUndefined()
    expect(answer.fit.recorded).toMatchObject({ runs: 2, tournaments: 2 })
    expect(answer.notes.join(' ')).toContain('measured from 2 recorded runs')

    fs.writeFileSync(file, JSON.stringify({ recordings: [{ ...recorded('2026-11-18', 450), conditions: ['Nope'] }] }))
    expect((await run({ path: savePath, wave: 500, recordingsPath: file })).error).toContain('"Nope"')
    expect((await run({ path: savePath, wave: 500, recordingsPath: path.join(directory, 'none.json') })).error).toContain('could not read recordings')
    expect((await run({ path: savePath, wave: 500, recordingsPath: 5 })).error).toContain('recordingsPath')
    fs.writeFileSync(file, '[]')
    expect((await run({ path: savePath, wave: 500, recordingsPath: file })).error).toContain('no usable recording')
  }, 60_000)

  it('says what is missing instead of planning from a placeholder', async () => {
    expect((await run({ path: emptyPath, wave: 600, coinsPerDay: 1e9 })).error).toContain('a finished tournament run')
    /* No farm run to take an income from, and none given. */
    expect((await run({ path: savePath, wave: 600 })).error).toContain('coinsPerDay')
  })

  it('refuses arguments it cannot use, by name', async () => {
    expect((await run({ path: savePath, wave: 10 })).error).toContain('wave must be')
    expect((await run({ path: savePath, wave: 600, chance: 50 })).error).toContain('chance')
    expect((await run({ path: savePath, wave: 600, nearerWaves: [700] })).error).toContain('nearerWaves')
    expect((await run({ path: savePath, wave: 600, tier: 5 })).error).toContain('does not read "tier"')
    const condition = await run({ path: savePath, wave: 600, conditions: ['Faster Enemies'] })
    expect(condition.error).toContain('"Faster Enemies"')
    expect(condition.conditions).toContain('Enemy Attack Speed')
    expect((await run({ path: savePath, wave: 600, pastConditions: { '2026-11-18': ['Nope'] } })).error).toContain('"Nope"')
  })
})
