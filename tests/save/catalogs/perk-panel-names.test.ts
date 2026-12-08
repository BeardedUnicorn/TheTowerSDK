import { describe, expect, it } from 'vitest'
import {
  findPerkCatalogRow,
  findPerkIndexByName,
  findPerkUnlockedUltimateWeapon,
  listPerkUnlockTexts,
  PERK_IMPORT_CATALOG,
  PERK_NAME_ALIASES,
} from '../../../src/save/catalogs/perks'
import { listUltimateWeaponCatalogRows } from '../../../src/save/catalogs/ultimate-weapons'
import { resolveIdsPerkIndex } from '../../../src/save/ids/import-collections'

/**
 * The names the game writes for a perk, against the catalog's.
 *
 * Both cases come from the Perks panel of build 1301 (2026-12-04), its Selected Perks list:
 *
 * - perk 11 is written as the weapon it gave, "Chrono Field unlocked", not as
 *   "Unlock a Random Ultimate Weapon", which is how the choice screen offers it;
 * - perk 9 is written "Defense percent +4.36%" at a 9% Standard Perks Bonus, with the "%" the
 *   catalog's name lacked.
 */

describe('the Perks panel names a weapon for perk 11', () => {
  it('resolves the line read on screen to perk 11, and names Chrono Field', () => {
    expect(findPerkIndexByName('Chrono Field unlocked')).toBe(11)
    expect(findPerkUnlockedUltimateWeapon('Chrono Field unlocked')?.name).toBe('Chrono Field')
  })

  it('resolves every weapon in the catalog the same way', () => {
    const weapons = listUltimateWeaponCatalogRows()
    expect(weapons).toHaveLength(10)
    for (const weapon of weapons) {
      const line = `${weapon.name} unlocked`
      expect(findPerkIndexByName(line), line).toBe(11)
      expect(findPerkUnlockedUltimateWeapon(line)?.index, line).toBe(weapon.index)
    }
  })

  it('ignores case and stray spaces, as a reader of the screen would', () => {
    expect(findPerkUnlockedUltimateWeapon('  chrono   field UNLOCKED ')?.name).toBe('Chrono Field')
    expect(findPerkIndexByName('death wave unlocked')).toBe(11)
  })

  it('names no weapon for the perk\'s own name, and nothing for a weapon that is not one', () => {
    expect(findPerkIndexByName('Unlock a Random Ultimate Weapon')).toBe(11)
    expect(findPerkUnlockedUltimateWeapon('Unlock a Random Ultimate Weapon')).toBeNull()
    expect(findPerkIndexByName('Land Mines unlocked')).toBeNull()
    expect(findPerkUnlockedUltimateWeapon('Chrono Field')).toBeNull()
    expect(findPerkIndexByName('unlocked')).toBeNull()
  })

  it('lists each line once, with the weapon it names', () => {
    const lines = listPerkUnlockTexts()
    expect(lines.map(line => line.text)).toContain('Chrono Field unlocked')
    expect(new Set(lines.map(line => line.ultimateWeaponIndex)).size).toBe(10)
    for (const line of lines) {
      expect(line.perkIndex).toBe(11)
      expect(findPerkUnlockedUltimateWeapon(line.text)?.index, line.text).toBe(line.ultimateWeaponIndex)
    }
  })

  it('does not let a weapon line shadow a catalog perk', () => {
    // "Chrono Field Duration +5s" is perk 26, a different perk that starts with a weapon's name.
    expect(findPerkIndexByName('Chrono Field Duration +5s')).toBe(26)
  })
})

describe('perk 9 carries the "%" the game writes', () => {
  it('names perk 9 with its %', () => {
    expect(findPerkCatalogRow(9)?.name).toBe('Defense Percent +4.00%')
    expect(findPerkIndexByName('Defense Percent +4.00%')).toBe(9)
  })

  it('still resolves the old name, so a caller holding it does not break', () => {
    expect(findPerkIndexByName('Defense Percent +4.00')).toBe(9)
    expect(PERK_NAME_ALIASES['Defense Percent +4.00']).toBe(9)
  })

  it('keeps every alias off the catalog\'s own names, pointing at a real perk', () => {
    const names = new Set(PERK_IMPORT_CATALOG.map(row => row.name))
    for (const [alias, index] of Object.entries(PERK_NAME_ALIASES)) {
      expect(names.has(alias), alias).toBe(false)
      expect(findPerkCatalogRow(index), alias).not.toBeNull()
    }
  })

  it('does not resolve a name off the prototype', () => {
    expect(findPerkIndexByName('constructor')).toBeNull()
    expect(findPerkIndexByName('toString')).toBeNull()
  })

  it('keeps the _IDS sheet\'s "Defense %" on perk 9', () => {
    expect(resolveIdsPerkIndex('Defense %')).toBe(9)
  })
})
