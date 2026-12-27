/**
 * `perks.autoPickRuns` is the perk auto-pick simulation for a client that can send only JSON.
 *
 * `mechanics.simulatePerkAutoPicks` was declared, described and unreachable: its third parameter is
 * a `UnityRandom`, and nothing a client can put in `args` is one. So the checks here are made the
 * way a client makes them, through the tools: every parameter is a JSON kind, a save path fills the
 * save, and the same seed answers the same twice.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findLabResearchBySlug } from '@beardedunicorn/thetowersdk/data'
// @ts-expect-error — the MCP server is plain ESM JavaScript with no declarations.
import { TOOLS } from '../../mcp/server.mjs'

type Answer = Record<string, any>
const run = (tool: string, args: Record<string, unknown> = {}): Promise<Answer> =>
  Promise.resolve((TOOLS as Record<string, { run: (a: unknown) => unknown }>)[tool]!.run(args)) as Promise<Answer>

const ID = 'perks.autoPickRuns'
const JSON_KINDS = ['number', 'string', 'boolean', 'object']
const LABS: Record<string, number> = { unlock_perks: 1, auto_pick_perks: 1, auto_pick_ranking: 3, first_perk_choice: 1, perk_option_quantity: 2, waves_required: 8 }
const researchLevel = Array.from({ length: 260 }, () => 0)
for (const [slug, level] of Object.entries(LABS)) researchLevel[findLabResearchBySlug(slug)!.index] = level

/** An export holding what the calculator reads: perk choices, the perk labs and the weapons owned. */
const EXPORT = {
  ExportVersion: 1,
  ExportedAt: '2026-12-27T09:30:00.000Z',
  ResearchLevel: researchLevel,
  UltimateWeaponUnlocked: [true, true, true, false, true, true, false, false, true, false],
  AutoPickPerk: true,
  AutoPickOrder: [41, 10, 24, 3, 0, 9, 42],
  BannedPerksIndex: [45, 47, -1, -1],
  FirstPerkIndices: [10, -1, -1],
}

let directory: string
let savePath: string

beforeAll(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'perk-auto-pick-runs-'))
  savePath = path.join(directory, 'tool_export.json')
  fs.writeFileSync(savePath, JSON.stringify(EXPORT))
})

afterAll(() => {
  fs.rmSync(directory, { recursive: true, force: true })
})

describe('perks.autoPickRuns, as a client reaches it', () => {
  it('is listed, and every parameter is a value JSON can carry', async () => {
    const listed = await run('calc_list', { filter: 'autoPickRuns' })
    expect(listed.calculators.map((row: Answer) => row.id)).toContain(ID)
    const described = await run('calc_describe', { id: ID })
    expect(described.params.length).toBeGreaterThan(10)
    for (const param of described.params) {
      expect(JSON_KINDS, param.name).toContain(param.kind)
      expect(param.describes, param.name).not.toMatch(/UnityRandom/)
    }
    expect(described.params.filter((param: Answer) => !param.optional).map((param: Answer) => param.name)).toEqual(['untilWave'])
    expect(described.excludes.length).toBeGreaterThan(3)
  })

  it('still cannot run the function it wraps, which is why it exists', async () => {
    const described = await run('calc_describe', { id: 'mechanics.simulatePerkAutoPicks' })
    expect(described.params.find((param: Answer) => param.name === 'rng').describes).toMatch(/UnityRandom/)
  })

  it('runs from plain arguments, and answers the same twice for the same seed', async () => {
    const args = { untilWave: 3000, seeds: 50, baseSeed: 11, options: 4, bannedPerks: [45, 47], rankedPerks: [41, 10, 24], firstPerks: [10], ultimateWeaponPerks: [24], wavesRequiredLabLevel: 8, effectsAtWaves: [1000, 3000] }
    const first = await run('calc_run', { id: ID, args })
    const second = await run('calc_run', { id: ID, args })
    expect(first.error).toBeUndefined()
    expect(first.valueTooLarge).toBeUndefined()
    expect(second).toEqual(first)
    expect(first.value).toMatchObject({ seeds: 50, baseSeed: 11, untilWave: 3000, autoPickOn: null })
    expect(first.value.perks[0]).toMatchObject({ perk: 41, name: 'x1.80 Coins, but Tower Max Health -70%', rank: 1 })
    expect(first.value.effects.map((entry: Answer) => entry.wave)).toEqual([1000, 3000])
    const other = await run('calc_run', { id: ID, args: { ...args, baseSeed: 12 } })
    expect(other.value).not.toEqual(first.value)
  })

  it('reads the choices, labs and weapons from a save path, and takes a what-if over it', async () => {
    const fromSave = await run('calc_run', { id: ID, savePath, args: { untilWave: 3000, seeds: 50 } })
    expect(fromSave.error).toBeUndefined()
    expect(fromSave.value.plan).toMatchObject({
      options: 4, firstPerks: [10], closedPerks: [45, 47], rankedPerks: [41, 10, 24], ultimateWeaponPerks: [25, 20, 22, 23, 24, 28], wavesRequiredLabLevel: 8,
    })
    expect(fromSave.value.autoPickOn).toBe(true)
    const whatIf = await run('calc_run', { id: ID, savePath, args: { untilWave: 3000, seeds: 50, bannedPerks: [41], autoPickRankingLevel: 7 } })
    expect(whatIf.value.plan).toMatchObject({ closedPerks: [41], rankedPerks: [41, 10, 24, 3, 0, 9, 42] })
    expect(whatIf.value.warnings.join(' ')).toMatch(/ranked 1, perk 41 .* is banned, so it is never offered/)
  })

  it('refuses a value it cannot play, naming the field', async () => {
    const answer = await run('calc_run', { id: ID, args: { untilWave: 3000, rankedPerks: [41, 'ten'] } })
    expect(answer.error).toMatch(/rankedPerks\[1\] must be a whole number/)
    const missing = await run('calc_run', { id: ID, args: { rankedPerks: [41] } })
    expect(missing.error).toMatch(/needs "untilWave"/)
  })
})
