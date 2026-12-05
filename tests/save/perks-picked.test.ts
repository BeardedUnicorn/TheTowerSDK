import { describe, expect, it } from 'vitest'
import { readToolExportJson } from '../../src/save/access/json'
import { PLAYER_DATA_FIELDS_BY_DOMAIN } from '../../src/data/player-stats/fields.data'
import { readPerksPickedFromSaveRoot } from '../../src/save/perks/read'

/**
 * `PerksPicked`, the perks a run has taken, in the shape the game writes it.
 *
 * The tool export of build 1301 writes `"PerksPicked": [{ "Wave": 193, "Perk": 10 }, ...]` beside
 * `"PerksPickedCount"`, in pick order. The values below are this file's own, shaped like a real
 * run: the second and third Perk Wave Requirement picks (perk 10) shorten the interval, so the
 * thresholds already passed fall due on one wave and several picks share it.
 */
function exportOf(fields: Record<string, unknown>): Record<string, unknown> {
  const root = readToolExportJson(new TextEncoder().encode(JSON.stringify({
    ExportVersion: 1, UpgradeWorkshopLevel: [], ...fields,
  })))
  if (!root) throw new Error('not read as a tool export')
  return root
}

const RUN = [
  { Wave: 190, Perk: 10 },
  { Wave: 300, Perk: 41 },
  { Wave: 450, Perk: 10 },
  { Wave: 450, Perk: 0 },
  { Wave: 450, Perk: 10 },
  { Wave: 450, Perk: 3 },
  { Wave: 520, Perk: 11 },
]

describe('readPerksPickedFromSaveRoot', () => {
  it('reads a tool export\'s PerksPicked in pick order, with the wave of each', () => {
    const picked = readPerksPickedFromSaveRoot(exportOf({ PerksPicked: RUN, PerksPickedCount: RUN.length }))
    expect(picked).toEqual({
      picks: [
        { wave: 190, perk: 10 },
        { wave: 300, perk: 41 },
        { wave: 450, perk: 10 },
        { wave: 450, perk: 0 },
        { wave: 450, perk: 10 },
        { wave: 450, perk: 3 },
        { wave: 520, perk: 11 },
      ],
      count: 7,
      warnings: [],
    })
  })

  it('keeps every pick on a shared wave, rather than one per wave', () => {
    const picks = readPerksPickedFromSaveRoot(exportOf({ PerksPicked: RUN }))!.picks
    expect(picks.filter(pick => pick.wave === 450).map(pick => pick.perk)).toEqual([10, 0, 10, 3])
  })

  it('reads the game\'s own capitalised keys when nothing has normalised them', () => {
    const picked = readPerksPickedFromSaveRoot({ perksPicked: [{ Wave: 193, Perk: 10 }], perksPickedCount: 1 })
    expect(picked?.picks).toEqual([{ wave: 193, perk: 10 }])
  })

  it('reads a C# List<T> only as far as its size', () => {
    const picked = readPerksPickedFromSaveRoot({
      perksPicked: { _items: [{ wave: 190, perk: 10 }, { wave: 300, perk: 41 }, { wave: 999, perk: 7 }], _size: 2 },
      perksPickedCount: 2,
    })
    expect(picked?.picks).toEqual([{ wave: 190, perk: 10 }, { wave: 300, perk: 41 }])
    expect(picked?.warnings).toEqual([])
  })

  it('names an unreadable entry and a count that disagrees, instead of dropping them quietly', () => {
    const picked = readPerksPickedFromSaveRoot({
      perksPicked: [{ wave: 190, perk: 10 }, { wave: 300 }, null, { wave: -1, perk: 3 }],
      perksPickedCount: 4,
    })
    expect(picked?.picks).toEqual([{ wave: 190, perk: 10 }])
    expect(picked?.count).toBe(4)
    expect(picked?.warnings).toHaveLength(4)
    expect(picked?.warnings.join('\n')).toMatch(/perksPicked\[1\]/)
    expect(picked?.warnings.join('\n')).toMatch(/perksPickedCount is 4, but perksPicked holds 1/)
  })

  it('says so when the field is not a list at all', () => {
    for (const perksPicked of [3, 'picks', { _items: 'not an array', _size: 2 }]) {
      expect(readPerksPickedFromSaveRoot({ perksPicked })?.warnings, String(perksPicked))
        .toEqual(['perksPicked is not a list; no picks read.'])
    }
  })

  it('returns null when the save has no PerksPicked', () => {
    expect(readPerksPickedFromSaveRoot(exportOf({ PerksPickedCount: 0 }))).toBeNull()
    expect(readPerksPickedFromSaveRoot(null)).toBeNull()
  })

  it('reports the count as null when the save holds none', () => {
    expect(readPerksPickedFromSaveRoot({ perksPicked: [] })).toEqual({ picks: [], count: null, warnings: [] })
  })
})

describe('the field catalog describes PerksPicked\'s elements', () => {
  const fields = Object.values(PLAYER_DATA_FIELDS_BY_DOMAIN).flat() as readonly {
    name: string, type: string, element?: Record<string, string>, description?: string
  }[]

  it('gives each element as a wave and a perk index, both whole numbers', () => {
    const field = fields.find(entry => entry.name === 'perksPicked')
    expect(field?.type).toBe('list')
    expect(field?.element).toEqual({ wave: 'int', perk: 'int' })
    expect(field?.description).toMatch(/pick order/)
  })

  it('ties the count to the list', () => {
    expect(fields.find(entry => entry.name === 'perksPickedCount')?.description).toMatch(/perksPicked/)
  })
})
