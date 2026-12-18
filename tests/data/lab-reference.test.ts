import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CANONICAL_LAB_SLUG_BY_ALIAS } from '../../src/data/labs/categories'
import { LAB_CATALOG } from '../../src/data/labs/catalog.data'
import { findLabResearchRecord } from '../../src/data/labs/research'

/**
 * Checks our lab cost and duration tables against an independent authority.
 *
 * The reference is the DVT_Laboratory tab of the community Effective Paths
 * spreadsheet, pinned under fixtures/ and refreshed by
 * `node scripts/refresh-effective-paths-reference.mjs`. Its author gets the numbers from
 * the developers, so it is the best cross-check available without re-extracting
 * the game -- and it earns its keep: it caught 25 corrupted levels in
 * super_tower_bonus, where our table dropped from 4.07e9 at L3 to 1.03e9 at L4.
 *
 * The reference is not the source. Nothing here is generated from it. When it
 * disagrees with us the answer is to look, not to copy.
 *
 * Game data v29.2.1 and v30.0.2 (facts/<version>/lab-ladders.json) are the stronger source, and on 28 labs it
 * disagrees with the sheet, where our table used to agree with the sheet. Those levels now follow
 * the game, and the wiki agrees with the game on the ones checked: Super Tower Bonus L7, Cash Bonus
 * L1-L4, Lab Speed and Labs Coin Discount without their own bonus, Death Wave Cell Bonus.
 * A disagreement with the sheet passes only where the game disagrees with the sheet as well and
 * our table matches the game; the labs where that happens are pinned below.
 */
interface GameLab { index: number, levels: Array<{ level: number, cost: number, seconds: number }> }
const readGame = (version: string): { labs: GameLab[] } => JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'facts', version, 'lab-ladders.json'), 'utf8'),
)
// v30.0.2 holds every lab the game offers, including the card masteries, effect bans and
// battle-condition labs v29.2.1 left out; where both hold a lab, the newer build wins.
const gameByIndex = new Map([...readGame('v29.2.1').labs, ...readGame('v30.0.2').labs].map(lab => [lab.index, lab]))
function gameLevel(slug: string, level: number) {
  const index = findLabResearchRecord(slug)?.index
  return index === undefined ? undefined : gameByIndex.get(index)?.levels.find(row => row.level === level)
}

/** Where the sheet lags game data (v29.2.1, then v30.0.2), by what the sheet has wrong. */
const SHEET_BEHIND_THE_GAME = {
  cost: [
    'Battle Condition Reduction', 'Cash / Wave', 'Cash Bonus', 'Coins / Kill Bonus', 'Coins / Wave',
    'Commander Enemy Health', 'Daily Mission Shards', 'Damage / Meter', 'Double Death Ray',
    'Inner Land Mine - Chrono Jump', 'Labs Coin Discount', 'Overcharge Enemy Damage',
    'Overcharge Enemy Health', 'Protector Health', 'Protector Radius', 'Recovery Package Max',
    'Reroll Shards', 'Saboteur Enemy Health', 'Super Crit Chance', 'Super Tower Bonus',
  ],
  duration: [
    'Cash / Wave', 'Cash Bonus', 'Coins / Kill Bonus', 'Coins / Wave', 'Damage / Meter',
    'Death Wave Armor Stripping', 'Death Wave Cells Bonus', 'Death Wave Coin Bonus', 'Generator Effect Bans', 'Labs Speed',
    'Missiles Explosion', 'Module Coin Cost', 'Module Shard Cost', 'Waves Required',
  ],
}

interface ReferenceLevel {
  level: number
  durationSeconds: number | null
  cost: number | null
}
interface ReferenceLab {
  name: string
  levels: ReferenceLevel[]
}

const reference = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'fixtures', 'data', 'effective-paths-labs.json'), 'utf8'),
) as { labs: ReferenceLab[] }

/** Ignores case, separators and punctuation: `a_b_c` and "A B - C" are the same lab. */
const matchKey = (value: string): string => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '')

/**
 * Lab durations come in two shapes and both have to be understood, or the
 * comparison quietly covers less than it looks like it does. Most are written
 * "27:46:00" (hours unbounded, not 0-23), but 1110 levels use "10d 19h 11m",
 * and parsing only the colon form skipped every one of them. "0s" is the
 * level-0 baseline.
 *
 * Costs need no such care any more: the catalog is absolute coins throughout,
 * where the old labs-static half stored them pre-scaled by a currency suffix.
 */
function toSeconds(value: string | number | undefined): number | null {
  const raw = String(value ?? '').trim()
  if (!raw || raw === '0s') return null

  const clock = raw.split(':')
  if (clock.length === 3) {
    const seconds = Number(clock[0]) * 3600 + Number(clock[1]) * 60 + Number(clock[2])
    return Number.isFinite(seconds) ? Math.round(seconds) : null
  }

  const spans = raw.match(/(\d+(?:\.\d+)?)\s*([dhms])/gi)
  if (!spans) return null
  const UNIT_SECONDS: Record<string, number> = { d: 86400, h: 3600, m: 60, s: 1 }
  let total = 0
  for (const span of spans) {
    const amount = Number.parseFloat(span)
    const unit = span.trim().slice(-1).toLowerCase()
    if (!Number.isFinite(amount) || !(unit in UNIT_SECONDS)) return null
    total += amount * UNIT_SECONDS[unit]
  }
  return Math.round(total)
}

interface NormalizedLab {
  name: string
  slug: string
  levels: Array<{ level: number; cost: number; seconds: number | null }>
}

const ourLabs: NormalizedLab[] = [
  ...LAB_CATALOG.filter(lab => lab.levels?.length).map(lab => ({
    name: lab.name,
    slug: lab.slug,
    // Level 0 is a baseline row with no purchase; the reference starts at 1.
    levels: lab.levels.filter(level => Number(level.level) >= 1).map(level => ({
      level: Number(level.level),
      cost: Number(level.cost ?? Number.NaN),
      seconds: toSeconds(level.duration),
    })),
  })),
]

const referenceByKey = new Map(reference.labs.map(lab => [matchKey(lab.name), lab]))
const canonicalByAlias = new Map(
  Object.entries(CANONICAL_LAB_SLUG_BY_ALIAS).map(([site, canonical]) => [matchKey(site), canonical]),
)

function referenceFor(lab: Pick<NormalizedLab, 'name' | 'slug'>): ReferenceLab | undefined {
  const direct = referenceByKey.get(matchKey(lab.name)) ?? referenceByKey.get(matchKey(lab.slug))
  if (direct) return direct
  const canonical = canonicalByAlias.get(matchKey(lab.slug)) ?? canonicalByAlias.get(matchKey(lab.name))
  return canonical ? referenceByKey.get(matchKey(canonical)) : undefined
}

/**
 * The sheet carries three significant figures (3.38e18 where we have
 * 3.375e18), so exact equality would fail on rounding alone. Half a percent
 * admits that and nothing else: the super_tower_bonus errors were 5x.
 */
const TOLERANCE = 0.005
function agrees(ours: number, theirs: number): boolean {
  if (ours === theirs) return true
  if (!Number.isFinite(ours) || !Number.isFinite(theirs)) return false
  if (ours === 0 || theirs === 0) return false
  return Math.abs(ours - theirs) / Math.max(Math.abs(ours), Math.abs(theirs)) < TOLERANCE
}

describe('lab tables against the Effective Paths reference', () => {
  it('agrees on every cost the reference also has', () => {
    const mismatches: string[] = []
    const behind = new Set<string>()
    let compared = 0
    for (const lab of ourLabs) {
      const ref = referenceFor(lab)
      if (!ref) continue
      const refByLevel = new Map(ref.levels.map(level => [level.level, level]))
      for (const level of lab.levels) {
        const theirs = refByLevel.get(level.level)
        if (!theirs || theirs.cost === null || !Number.isFinite(level.cost)) continue
        compared += 1
        if (agrees(level.cost, theirs.cost)) continue
        const actual = gameLevel(lab.slug, level.level)?.cost
        if (actual !== undefined && agrees(level.cost, actual) && !agrees(theirs.cost, actual)) behind.add(lab.name)
        else mismatches.push(`${lab.name} L${level.level}: ours=${level.cost} reference=${theirs.cost}`)
      }
    }
    expect(mismatches).toEqual([])
    expect([...behind].sort()).toEqual(SHEET_BEHIND_THE_GAME.cost)
    // A comparison that silently skips everything passes just as loudly.
    expect(compared).toBeGreaterThanOrEqual(5000)
  })

  it('agrees on every duration the reference also has', () => {
    const mismatches: string[] = []
    const behind = new Set<string>()
    let compared = 0
    for (const lab of ourLabs) {
      const ref = referenceFor(lab)
      if (!ref) continue
      const refByLevel = new Map(ref.levels.map(level => [level.level, level]))
      for (const level of lab.levels) {
        const theirs = refByLevel.get(level.level)
        if (!theirs || theirs.durationSeconds === null || level.seconds === null) continue
        compared += 1
        if (agrees(level.seconds, theirs.durationSeconds)) continue
        const actual = gameLevel(lab.slug, level.level)?.seconds
        if (actual !== undefined && agrees(level.seconds, actual) && !agrees(theirs.durationSeconds, actual)) behind.add(lab.name)
        else mismatches.push(`${lab.name} L${level.level}: ours=${level.seconds}s reference=${theirs.durationSeconds}s`)
      }
    }
    expect(mismatches).toEqual([])
    expect([...behind].sort()).toEqual(SHEET_BEHIND_THE_GAME.duration)
    // Was 4426 while "10d 19h 11m" went unparsed and every static lab was
    // skipped without a word. Now 5213.
    expect(compared).toBeGreaterThanOrEqual(5000)
  })

  it('covers most of the catalog, so the check is not vacuous', () => {
    const matched = ourLabs.filter(lab => referenceFor(lab)).length
    // 188 of 221 today. The unmatched remainder is mostly the 31 per-card
    // masteries, which the sheet models as a single shared "Card Mastery" row.
    expect(matched).toBeGreaterThanOrEqual(185)
  })

  /**
   * The comparison above walks OUR levels and looks each one up in the
   * reference. That direction alone cannot see a level the reference has and we
   * do not — and it did not: `swamp_rend_additional_enemies` stopped at L6 while
   * the sheet carried 11, and every cost and duration check passed, because the
   * five missing levels were never iterated over.
   *
   * Both remainders have to be empty for a join to mean anything. This asserts
   * the other direction.
   *
   * The allowlist is for levels the sheet LISTS but has not PRICED. It is empty: Swamp Rend L10-11
   * (1e16 at 1000:00:00, 1e18 at 2000:00:00) were once held out as sentinels because the L1-L9 curve
   * predicts about 4e12, but wiki "Lab/Swamp Rend - Additional Enemies" states the same prices for the
   * v28.3 Commander and Overcharge levels, so they are real and in the catalog.
   */
  it('has every level the reference has, or explains the gap', () => {
    const UNPRICED_IN_REFERENCE: Record<string, number[]> = {}

    const gaps: string[] = []
    let compared = 0
    for (const lab of ourLabs) {
      const ref = referenceFor(lab)
      if (!ref) continue
      compared += 1
      const ours = new Set(lab.levels.map(level => level.level))
      const allowed = new Set(UNPRICED_IN_REFERENCE[lab.name] ?? [])
      const missing = ref.levels
        .map(level => level.level)
        .filter(level => !ours.has(level) && !allowed.has(level))
      if (missing.length > 0) {
        gaps.push(`${lab.name}: reference has L${missing.join(', L')} and we do not`)
      }
    }
    expect(gaps).toEqual([])
    expect(compared).toBeGreaterThanOrEqual(185)
  })

  it('does not allowlist a level the reference has since priced', () => {
    // An allowlist that outlives its reason is how a gap becomes permanent.
    const stale: string[] = []
    for (const [name, levels] of Object.entries({
      'Swamp Rend - Additional Enemies': [10, 11],
    })) {
      const ref = referenceByKey.get(matchKey(name))
      if (!ref) {
        stale.push(`${name}: no longer in the reference at all`)
        continue
      }
      for (const level of levels) {
        const row = ref.levels.find(entry => entry.level === level)
        if (!row) {
          stale.push(`${name} L${level}: no longer in the reference`)
          continue
        }
        // The sentinel shape: an exact power of ten, far off the x1.5 curve.
        const isSentinel = row.cost !== null && Math.log10(row.cost) % 1 === 0
        if (!isSentinel) {
          stale.push(`${name} L${level}: reference now carries a real cost ${row.cost}; import it`)
        }
      }
    }
    expect(stale).toEqual([])
  })

  it('never lets a lab get cheaper as it levels', () => {
    // Independent of the reference, and how the super_tower_bonus corruption
    // was pinned down: a cost that falls is always wrong.
    //
    // Super Tower Bonus L7 used to fall to 8230000000, in our table and the
    // reference alike. Game data v29.2.1 settled it: L7-L9 held the next level's
    // cost, and L7 is 12.53B. The sheet still has the old values.
    const drops: string[] = []
    for (const lab of ourLabs) {
      const levels = [...lab.levels].sort((left, right) => left.level - right.level)
      for (let index = 1; index < levels.length; index += 1) {
        const previous = levels[index - 1]
        const current = levels[index]
        if (!Number.isFinite(previous.cost) || !Number.isFinite(current.cost)) continue
        if (current.cost < previous.cost) {
          drops.push(`${lab.name}: L${previous.level}=${previous.cost} -> L${current.level}=${current.cost}`)
        }
      }
    }
    expect(drops).toEqual([])
  })
})
