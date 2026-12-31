import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { readToolExportJson } from '../../src/save/access/json'
import { readExportInfoFromSaveRoot, NEWEST_CHECKED_EXPORT } from '../../src/save/export-info/read'
import { readPerkChoicesFromSaveRoot, readPerkPresetsFromSaveRoot } from '../../src/save/perks/read'
import { readGlobalPresetsFromSaveRoot } from '../../src/save/presets/read'
import { buildUltimateWeaponSaveRows, readUltimateWeaponsFromSaveRoot } from '../../src/save/ultimate-weapons/read'
import { buildBattleReportStatFields } from '../../src/save/battle/report-fields'
import { listImportableBattleRuns } from '../../src/save/battle/history'

/*
 * A synthetic official export shaped like a game v30 one (build 1320, data version 37): the key
 * names, list lengths and layouts a build 1320 export has that a build 1301 one does not, none of
 * a real player's values. The shape is recorded in facts/v30.0.0/export-fields.json.
 */
const facts = JSON.parse(readFileSync(new URL('../../facts/v30.0.0/export-fields.json', import.meta.url), 'utf8')) as {
  build: number
  dataVersion: number
  newTopLevelFields: Array<{ name: string }>
  grownLists: Array<{ name: string, to: number }>
  newNestedKeys: Array<{ path: string }>
}
const grown = Object.fromEntries(facts.grownLists.map(list => [list.name, list.to]))

const AUTO_PICK_ORDER = [29, 10, 41, 24, 3, 0, 9, 42, 8, 12, 1, 4, 6, 7, 11, 13, 20, 21, 22, 23, 25, 26, 27, 28, 43, 44, 46, 5, 14, 40, 49, 48, 2, 47, 45]
const preset = (name: string, first: number[], banned: number[]) => ({
  PresetName: name,
  FirstPerkIndices: first,
  FirstPerkIndex: first[0],
  BannedPerkIndices: [...banned, ...Array.from({ length: 9 - banned.length }, () => -1)],
  AutoPickOrder: AUTO_PICK_ORDER,
})
const owned = [true, true, true, false, true, true, false, false, true, false]

const EXPORT = {
  ExportVersion: 1,
  ExportedAt: '2026-12-08T02:24:12.693Z',
  VersionNumber: 1320,
  DataVersion: 37,
  ResearchLevel: [0, 0, 0],
  UltimateWeaponsSystemUnlocked: true,
  UltimateWeaponUnlocked: owned,
  UltimateWeaponOn: owned,
  UltimateWeaponPlusUnlocked: Array.from({ length: 10 }, () => false),
  UltimateWeaponPlusOn: Array.from({ length: 10 }, () => false),
  UltimateWeaponPlusLevel: Array.from({ length: 10 }, () => 0),
  UltimateWeaponLevel: Array.from({ length: 30 }, (_, index) => (index === 15 ? 10 : index === 16 ? 6 : index === 17 ? 3 : 0)),
  UltimateWeaponSelectedLevel: Array.from({ length: 30 }, () => 0),
  FirstPerkIndex: 10,
  FirstPerkIndices: [10, -1, -1],
  FirstTradeOffPerkIndex: -1,
  BannedPerksIndex: [47, 45, -1, -1, -1, -1, -1, -1, -1],
  AutoPickPerk: true,
  AutoPickOrder: AUTO_PICK_ORDER,
  CurrentPerkPreset: 1,
  PerkPresets: [
    preset('Preset 1', [10, -1, -1], [47, 45]),
    preset('Farming', [10, 3, -1], [47, 45, 43]),
    preset('Preset 3', [-1, -1, -1], []),
    preset('Preset 4', [-1, -1, -1], []),
    preset('Preset 5', [-1, -1, -1], []),
  ],
  TotalDamageBySmiteThisRound: 0,
  GlobalPresets: [
    { PresetName: 'Preset 1', WorkshopIndex: 0, CardsIndex: 0, BotsIndex: 0, ModulesIndex: 0, GuardiansIndex: 0, PerksIndex: 1 },
  ],
  CurrentGlobalPreset: 0,
}

const root = readToolExportJson(new TextEncoder().encode(JSON.stringify(EXPORT)))!

describe('a game v30 official export', () => {
  it('is a build this SDK was checked against, with no field it does not know', () => {
    // v30.0.1 (1326) and v30.0.2 (1330) kept data version 37 and these fields; 1330 is now the newest.
    expect(NEWEST_CHECKED_EXPORT).toMatchObject({ versionNumber: 1330, dataVersion: facts.dataVersion, gameVersion: 'v30.0.2' })
    expect(readExportInfoFromSaveRoot(root)).toMatchObject({
      versionNumber: 1320, dataVersion: 37, checked: true, unknownKeys: [], warnings: [],
    })
  })

  it('has the shape the facts record, so the test cannot drift from what was read', () => {
    for (const field of facts.newTopLevelFields) expect(EXPORT, field.name).toHaveProperty(field.name)
    for (const [name, length] of Object.entries(grown)) {
      expect((EXPORT as Record<string, unknown[]>)[name], name).toHaveLength(length)
    }
    expect(facts.newNestedKeys.map(key => key.path)).toEqual([
      'GlobalPresets[].PerksIndex', 'BattleHistory[].SmiteDamage', 'BattleHistory[].TheDomeBlocked',
    ])
  })

  it('reads ten weapon slots without a warning, The Dome in the tenth', () => {
    const weapons = readUltimateWeaponsFromSaveRoot(root)!
    expect(weapons.warnings).toEqual([])
    expect(weapons.slots).toHaveLength(10)
    expect(weapons.baseStatChunkingPlausible).toBe(true)
    expect(weapons).toMatchObject({ ownedCount: 6, nextUnlockStoneCost: 1750, allWeaponsOwned: false })
    expect(weapons.slots[9]).toMatchObject({ slotIndex: 9, unlocked: false, plusLevel: 0, baseStatLevels: [0, 0, 0] })
    // Golden Tower is still slot 5: the new slot was appended, nothing moved.
    expect(weapons.slots[5].baseStatLevels).toEqual([10, 6, 3])
    const rows = buildUltimateWeaponSaveRows(weapons)
    expect(rows.map(row => row.name)).toContain('The Dome')
  })

  it('reads the nine slots of a save from before v30 without a warning', () => {
    const older = {
      ...root,
      ...Object.fromEntries(
        ['ultimateWeaponUnlocked', 'ultimateWeaponOn', 'ultimateWeaponPlusUnlocked', 'ultimateWeaponPlusOn', 'ultimateWeaponPlusLevel']
          .map(key => [key, (root[key] as unknown[]).slice(0, 9)]),
      ),
      ultimateWeaponLevel: (root.ultimateWeaponLevel as unknown[]).slice(0, 27),
    }
    const weapons = readUltimateWeaponsFromSaveRoot(older)!
    expect(weapons.warnings).toEqual([])
    expect(weapons.slots).toHaveLength(9)
    expect(weapons.slots[5].baseStatLevels).toEqual([10, 6, 3])
    // Eight is neither game's count, so it still warns.
    const short = { ...older, ultimateWeaponUnlocked: (root.ultimateWeaponUnlocked as unknown[]).slice(0, 8), ultimateWeaponOn: undefined, ultimateWeaponPlusUnlocked: undefined, ultimateWeaponPlusOn: undefined, ultimateWeaponPlusLevel: undefined }
    expect(readUltimateWeaponsFromSaveRoot(short)!.warnings.join(' ')).toMatch(/save has 8/)
  })

  it('reads the three first-perk slots and the ninth ban slot', () => {
    const choices = readPerkChoicesFromSaveRoot(root)!
    expect(choices.firstPerkIndex).toBe(10)
    expect(choices.firstPerkIndices).toEqual([10, null, null])
    expect(choices.bannedIndices).toEqual([45, 47])
    expect(choices.autoPickOrder).toHaveLength(35)
    // Perk 29 is new in build 1320 and not in the catalog; it still reads.
    expect(choices.autoPickOrder[0]).toBe(29)
  })

  it('gives a save from before v30 its one first perk as the first slot', () => {
    const { firstPerkIndices: _dropped, ...older } = root
    expect(readPerkChoicesFromSaveRoot(older)!.firstPerkIndices).toEqual([10])
    expect(readPerkChoicesFromSaveRoot({ ...older, firstPerkIndex: -1 })!.firstPerkIndices).toEqual([null])
    expect(readPerkPresetsFromSaveRoot({ ...older, perkPresets: undefined })).toBeNull()
  })

  it('reads the five perk presets and the one in use', () => {
    const presets = readPerkPresetsFromSaveRoot(root)!
    expect(presets.warnings).toEqual([])
    expect(presets.currentPreset).toBe(1)
    expect(presets.presets.map(entry => entry.name)).toEqual(['Preset 1', 'Farming', 'Preset 3', 'Preset 4', 'Preset 5'])
    expect(presets.presets[1]).toMatchObject({
      index: 1, firstPerkIndices: [10, 3, null], bannedIndices: [43, 45, 47],
    })
    expect(presets.presets[1].autoPickOrder).toHaveLength(35)
    expect(presets.presets[2]).toMatchObject({ firstPerkIndices: [null, null, null], bannedIndices: [] })
  })

  it('says so when the preset in use is not one the save holds', () => {
    expect(readPerkPresetsFromSaveRoot({ ...root, currentPerkPreset: 7 })!.warnings.join(' ')).toMatch(/currentPerkPreset is 7/)
  })

  it('reads which perk preset a Global Preset switches to', () => {
    expect(readGlobalPresetsFromSaveRoot(root)!.presets[0]).toMatchObject({ guardians: 0, perks: 1 })
  })

  it('keeps the two battle-history numbers v30 added', () => {
    const withHistory = readToolExportJson(new TextEncoder().encode(JSON.stringify({
      ...EXPORT,
      BattleHistory: [{ BattleDate: '2026-12-07T20:00:00.000Z', Tier: 7, Wave: 2230, CoinsEarned: 1e9, RealTime: 3600, SmiteDamage: 5e12, TheDomeBlocked: 7e9 }],
    })))!
    expect(listImportableBattleRuns(withHistory)[0]).toMatchObject({ smiteDamage: 5e12, theDomeBlocked: 7e9 })
    expect(buildBattleReportStatFields(listImportableBattleRuns(withHistory)[0] as unknown as Record<string, unknown>))
      .toMatchObject({ smiteDamage: '5T', theDomeBlocked: '7B' })
  })
})
