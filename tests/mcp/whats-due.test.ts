/**
 * `whats_due` answers a check-in from one export. Checked against the SDK called directly, on the
 * made-up account in `tests/helpers/whats-due-fixture.ts`, with a clock handed in so "now" is a
 * moment the test chose.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { decodePlayerInfoSaveBytes } from '@beardedunicorn/thetowersdk/node'
import { readWhatIsDueFromSave } from '@beardedunicorn/thetowersdk/save'
// @ts-expect-error — the MCP server is plain ESM JavaScript with no declarations.
import { TOOLS } from '../../mcp/server.mjs'
// @ts-expect-error — plain ESM JavaScript with no declarations.
import { OUTPUT_SCHEMAS } from '../../mcp/output-schemas.mjs'
// @ts-expect-error — plain ESM JavaScript with no declarations.
import { schemaProblems } from '../../mcp/schema-problems.mjs'
import { dueExport } from '../helpers/whats-due-fixture'

type Answer = Record<string, any>
const tools = TOOLS as Record<string, { description: string, inputSchema: { properties: Record<string, unknown> }, run: (a: unknown) => unknown }>
const run = (args: Record<string, unknown> = {}): Promise<Answer> => Promise.resolve(tools.whats_due!.run(args)) as Promise<Answer>

/** Ninety minutes after the made-up export was written. */
const AS_OF = '2026-11-27T01:30:00.000Z'

let directory: string
let savePath: string
let idlePath: string
let silentPath: string
let snapshotsDir: string

beforeAll(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'whats-due-'))
  const write = (name: string, overrides: Record<string, unknown> = {}) => {
    const file = path.join(directory, name)
    fs.writeFileSync(file, JSON.stringify(dueExport(overrides)))
    return file
  }
  savePath = write('tool_export.json')
  idlePath = write('idle.json', { RoundActiveBool: false })
  silentPath = write('silent.json', { RoundActiveBool: undefined })
  snapshotsDir = path.join(directory, 'snapshots')
  fs.mkdirSync(snapshotsDir)
  fs.writeFileSync(path.join(snapshotsDir, 'earlier.json'), JSON.stringify(dueExport({ ExportedAt: '2026-11-26T21:00:00.000Z', CurrentWorkshopPreset: 0 })))
})

afterAll(() => {
  fs.rmSync(directory, { recursive: true, force: true })
})

describe('whats_due', () => {
  it('is listed with a description, its parameters and an output schema', () => {
    expect(tools.whats_due!.description).toMatch(/never recommends a purchase/)
    expect(Object.keys(tools.whats_due!.inputSchema.properties)).toEqual(['path', 'snapshotsDir', 'timeZone', 'horizonHours', 'boostPrices', 'asOf'])
    expect(OUTPUT_SCHEMAS.whats_due.required).toEqual(expect.arrayContaining(['export', 'tower', 'labs', 'boosts', 'coins', 'due', 'unknown']))
  })

  it('returns what the SDK returns, with the path it read and its notes', async () => {
    const answer = await run({ path: savePath, timeZone: 'America/Denver', asOf: AS_OF })
    expect(answer.error).toBeUndefined()
    const root = decodePlayerInfoSaveBytes(fs.readFileSync(savePath)).parsedRoot
    const direct = JSON.parse(JSON.stringify(readWhatIsDueFromSave({ save: root, timeZone: 'America/Denver', asOf: AS_OF })))
    const { path: read, notes, ...rest } = answer
    expect(read).toBe(savePath)
    expect(rest).toEqual(direct)
    expect(notes.join(' ')).toMatch(/never recommended/)
    expect(schemaProblems(OUTPUT_SCHEMAS.whats_due, answer)).toEqual([])
  })

  it('answers a run in progress: the export\'s age, the boosted finish and the lapse inside the day', async () => {
    const answer = await run({ path: savePath, timeZone: 'America/Denver', asOf: AS_OF })
    expect(answer.export).toMatchObject({ at: { utc: '2026-11-27T00:00:00.000Z', local: 'Thu, Nov 26, 5:00 PM MST', hoursFromNow: -1.5 }, ageHours: 1.5 })
    expect(answer.tower).toMatchObject({ state: 'running', run: { tier: 7, wave: 850, likelyEndsAt: { utc: '2026-11-27T02:00:00.000Z', hoursFromNow: 0.5 } } })
    expect(answer.labs.idleSlots).toEqual([3])
    // Ten unboosted hours with three at 2x: seven hours after the export, 5.5 from now.
    expect(answer.labs.slots[0]).toMatchObject({ lab: 'Golden Tower Bonus', finishesAt: { utc: '2026-11-27T07:00:00.000Z', hoursFromNow: 5.5 }, finishesAtUnboosted: { utc: '2026-11-27T10:00:00.000Z' }, permanent: true })
    expect(answer.boosts.renewalsDue).toEqual({ slots: [1], cellsForADay: 2400, coveredByBalance: true, coveredByDayIncome: true })
    expect(answer.due.map((item: Answer) => item.kind)).toEqual([
      'lab-slot-idle', 'tournament-joined', 'run-likely-ends', 'boost-lapses', 'lab-finishes', 'lab-finishes', 'tournament-opens',
    ])
  })

  it('answers an idle tower, and does not call it idle when the export does not say', async () => {
    const idle = await run({ path: idlePath, asOf: AS_OF })
    expect(idle.tower).toMatchObject({ state: 'idle', hoursSinceLastRun: 5.5, lastRun: { endedAt: { utc: '2026-11-26T20:00:00.000Z' } } })
    expect(idle.due[0].kind).toBe('tower-idle')
    const silent = await run({ path: silentPath, asOf: AS_OF })
    expect(silent.tower).toMatchObject({ state: 'unknown', roundActive: null, hoursSinceLastRun: 5.5 })
    expect(silent.due[0].kind).toBe('tower-unknown')
    expect(silent.unknown.map((entry: Answer) => entry.topic)).toContain('round-active')
  })

  it('reads now from the clock when no asOf is given', async () => {
    const before = Date.now()
    const answer = await run({ path: savePath })
    const now = Date.parse(answer.now.utc)
    expect(now).toBeGreaterThanOrEqual(before)
    expect(now).toBeLessThanOrEqual(Date.now())
    expect(answer.export.ageHours).toBeGreaterThan(24)
    expect(answer.warnings.join(' ')).toMatch(/hours old/)
  })

  it('takes boost prices read in game, and stored readings for the preset last in use', async () => {
    const priced = await run({ path: savePath, asOf: AS_OF, boostPrices: { 1.5: 12, 2: 80 } })
    expect(priced.boosts).toMatchObject({ priceSource: 'given', pricesVerified: true, renewalsDue: { cellsForADay: 1920 } })
    const withHistory = await run({ path: savePath, asOf: AS_OF, snapshotsDir })
    expect(withHistory.coins.workshopPreset).toMatchObject({ inUse: 2, lastSeen: 1, switched: true })
    expect(withHistory.warnings.join(' ')).toMatch(/coin balance moved with the switch/)
  })

  it('refuses arguments it cannot read, each with a sentence', async () => {
    expect((await run({ path: savePath, zone: 'America/Denver' })).error).toMatch(/does not read "zone"/)
    expect((await run({ path: savePath, timeZone: 7 })).error).toMatch(/timeZone must be text/)
    expect((await run({ path: savePath, horizonHours: 0 })).error).toMatch(/horizonHours must be/)
    expect((await run({ path: savePath, asOf: 'yesterday-ish' })).error).toMatch(/asOf must be a date/)
    expect((await run({ path: savePath, boostPrices: { 1: 5 } })).error).toMatch(/boostPrices must map/)
    expect((await run({ path: savePath, snapshotsDir: path.join(directory, 'nothing-here') })).error).toMatch(/no usable readings/)
    expect((await run({ path: path.join(directory, 'absent.json') })).error).toMatch(/no file at/)
  })
})
