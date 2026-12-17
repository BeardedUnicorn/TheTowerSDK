import { describe, expect, it } from 'vitest'
import {
  PATCH_NOTES,
  PATCH_NOTES_SOURCE,
  patchNoteVersions,
  patchNotesBetween,
  patchNotesForVersion,
  recentPatchNotes,
  searchPatchNotes,
  whenIntroduced,
} from '../../src/knowledge/history/patch-notes'

/**
 * The patch-note archive, and the two ways reading it went wrong.
 *
 * Both produced a confident wrong answer rather than a visible failure, which is the only kind
 * of bug this dataset can really have: nobody checks a date they were told.
 */

describe('the patch-note archive', () => {
  it('spans the real history, not the day it was forwarded', () => {
    /*
     * 176 of these were forwarded into the channel on one afternoon in 2025. Dating by the
     * message timestamp collapsed four years onto that day; the snapshot carries the original.
     */
    expect(PATCH_NOTES.length).toBeGreaterThan(200)
    expect(PATCH_NOTES[0].postedAt.slice(0, 4)).toBe('2021')
    expect(PATCH_NOTES_SOURCE.earliest < PATCH_NOTES_SOURCE.latest).toBe(true)
  })

  it('is ordered oldest first', () => {
    const dates = PATCH_NOTES.map(note => note.postedAt)
    expect([...dates].sort()).toEqual(dates)
  })

  it('never files a note under a version that does not exist', () => {
    /*
     * `\bv?(\d+\.\d+…)` is case-sensitive, so "V26.1.2" did not match at the capital V, and with
     * no word boundary between `V` and `2` the match began mid-number and returned `1.2`. Real
     * versions here are 0.x through 30.x.
     */
    const impossible = PATCH_NOTES
      .filter(note => note.version)
      .filter(note => !/^(0|[1-9]|[12][0-9]|30)(\.|$)/.test(note.version!))
    expect(
      impossible.map(note => `${note.version} — ${note.title}`),
      'a version outside 0.x–30.x means the number was cut out of the middle of something',
    ).toEqual([])
  })

  it('does not mistake a multiplier for a version', () => {
    // "x1.05" in the opening of a note about a new card filed it under v1.05.
    const cells = PATCH_NOTES.find(note => note.body.startsWith('# New Card - Cells'))
    expect(cells, 'the note this was found on').toBeDefined()
    expect(cells!.version, 'it states no version, so it has none').toBeNull()
  })

  it('reads a capitalised version out of a heading', () => {
    const versions = patchNoteVersions()
    expect(versions).toContain('26.1.2')
    expect(versions).toContain('27.1.4')
  })

  it('does not file a continuation under the next release mentioned in its look-ahead', () => {
    const continuation = PATCH_NOTES.find(note => note.id === '1545083801062088766')
    expect(continuation?.body).toContain('## A Look Ahead')
    expect(continuation?.body).toContain('(v29.1)')
    expect(continuation?.version).toBeNull()
  })

  it('keeps each official source post once, including the separately dated v29.1 announcements', () => {
    expect(new Set(PATCH_NOTES.map(note => note.id)).size).toBe(PATCH_NOTES.length)
    const announcements = patchNotesForVersion('29.1').filter(note => [
      '1559665187181826149',
      '1560299053789749419',
    ].includes(note.id))
    expect(announcements.map(note => note.id)).toEqual([
      '1559665187181826149',
      '1560299053789749419',
    ])
    expect(announcements.map(note => note.postedAt.slice(0, 10))).toEqual([
      '2026-10-13',
      '2026-10-15',
    ])
    expect(PATCH_NOTES_SOURCE.latest >= '2026-10-15T14:31:36.955000+00:00').toBe(true)
    expect(PATCH_NOTES_SOURCE.notes).toBe(PATCH_NOTES.length)
  })

  it('reaches v29.2.3, with the v29.2 preview and release kept as separate posts', () => {
    expect(patchNotesForVersion('29.1.1').map(note => note.id)).toEqual(['1560678214764994651'])
    expect(patchNotesForVersion('29.1.2').map(note => note.id)).toEqual(['1561019100359032976'])
    expect(patchNotesForVersion('29.1.3').map(note => note.id)).toEqual(['1562512032803201145'])
    expect(patchNotesForVersion('29.1.4').map(note => note.id)).toEqual(['1566858291710136333'])
    expect(patchNotesForVersion('29.2').map(note => [note.id, note.postedAt.slice(0, 10)])).toEqual([
      ['1570892731163615483', '2026-11-13'],
      ['1571908549376872459', '2026-11-16'],
    ])
    expect(patchNotesForVersion('29.2.1').map(note => note.id)).toEqual(['1572999340027420755'])
    expect(patchNotesForVersion('29.2.2').map(note => note.id)).toEqual(['1573850127008014367'])
    expect(patchNotesForVersion('29.2.3').map(note => [note.id, note.postedAt.slice(0, 10)])).toEqual([
      ['1574821572844200137', '2026-11-24'],
    ])
    expect(PATCH_NOTES_SOURCE.latest >= '2026-11-24T16:18:41.736000+00:00').toBe(true)
  })

  it('reaches the v30 preview: three messages, the first one carrying the version', () => {
    expect(patchNotesForVersion('30').map(note => [note.id, note.postedAt.slice(0, 10)])).toEqual([
      ['1578514616563007539', '2026-12-04'],
    ])
    const continuations = PATCH_NOTES.filter(note => [
      '1578514617842278462',
      '1578514619566391398',
    ].includes(note.id))
    expect(continuations.map(note => note.version)).toEqual([null, null])
    expect(whenIntroduced('The Dome')?.id).toBe('1578514616563007539')
    expect(PATCH_NOTES_SOURCE.latest >= '2026-12-04T20:53:32.688000+00:00').toBe(true)
  })

  it('reaches v30.0.2: the hotfix that fixed, and the hotfix that restored, Super Tower Mastery on Chain Lightning', () => {
    expect(patchNotesForVersion('30.0.1').map(note => [note.id, note.postedAt.slice(0, 10)])).toEqual([
      ['1582058240991035502', '2026-12-14'],
    ])
    expect(patchNotesForVersion('30.0.2').map(note => [note.id, note.postedAt.slice(0, 10)])).toEqual([
      ['1583145641465479279', '2026-12-17'],
    ])
    // Read either note alone and the Chain Lightning answer is wrong: 30.0.2 reverts 30.0.1.
    expect(patchNotesForVersion('30.0.1')[0].body).toContain('Super Tower Mastery bonus twice')
    expect(patchNotesForVersion('30.0.2')[0].body).toContain('Reverted a change')
    expect(patchNotesForVersion('30.0.1')[0].body).toContain('it applies before Defense Absolute, not after')
    expect(PATCH_NOTES_SOURCE.latest >= '2026-12-17T15:35:34.349000+00:00').toBe(true)
  })

  it('reads a major release that states no minor version', () => {
    // "v30 Patch Notes", "v29 Patch Notes", "v28 Update", "V27 Update": the heading opens with it.
    expect(patchNoteVersions()).toEqual(expect.arrayContaining(['27', '28', '29', '30']))
  })

  it('answers when something was introduced, from the developers own words', () => {
    const shockwave = whenIntroduced('shockwave')
    expect(shockwave?.postedAt.slice(0, 10)).toBe('2021-07-15')
    expect(shockwave?.version).toBe('0.1.29')
    expect(shockwave?.body).toContain('Shockwave')
  })

  it('returns null for something never mentioned, rather than a nearest guess', () => {
    expect(whenIntroduced('kumquat trebuchet')).toBeNull()
    expect(searchPatchNotes('kumquat trebuchet')).toEqual([])
  })

  it('searches newest first and finds a term however it was capitalised', () => {
    const hits = searchPatchNotes('GOLDEN TOWER')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0].postedAt >= hits[hits.length - 1].postedAt).toBe(true)
  })

  it('selects by version and by date range', () => {
    const version = patchNoteVersions().find(v => patchNotesForVersion(v).length > 0)!
    expect(patchNotesForVersion(version).every(note => note.version === version)).toBe(true)
    // The `v` prefix a player would type is accepted.
    expect(patchNotesForVersion(`v${version}`)).toEqual(patchNotesForVersion(version))

    const ranged = patchNotesBetween('2024-01-01', '2024-12-31')
    expect(ranged.length).toBeGreaterThan(0)
    expect(ranged.every(note => note.postedAt >= '2024' && note.postedAt < '2025')).toBe(true)
  })

  it('every note is traceable back to the post it came from', () => {
    expect(PATCH_NOTES.every(note => /^\d{17,20}$/.test(note.id))).toBe(true)
    expect(PATCH_NOTES_SOURCE.channelId).toMatch(/^\d+$/)
  })

  it('recent notes are the newest ones', () => {
    const recent = recentPatchNotes(3)
    expect(recent).toHaveLength(3)
    expect(recent[0].postedAt).toBe(PATCH_NOTES[PATCH_NOTES.length - 1].postedAt)
  })
})
