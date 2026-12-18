import { parseDuration } from '../../src/formatting/numbers/compute'

/**
 * Whether a LAB_CATALOG level is the game's value, as written in the catalog.
 *
 * A level may differ from the game only by how it is written. A cost is the game's value rounded
 * or truncated to the catalog's own significant figures, never fewer than three (2.3e21 for
 * 2.25e21 is an error, not rounding), or within 1e-5 of it: the game raises its ladders to a power
 * in single precision. A duration is the game's time floored, rounded or ceiled to the unit it is
 * written in, "1144:12:17" to the second, "16d 4h 46m" and "05:37:00" to the minute, "248:00:00"
 * to the hour, or floored from a second below ("99:59:59" for 100 h).
 *
 * Shared by the lab ladder tests of each game version, so every version is held to one rule.
 */

const significantFigures = (x: number) =>
  x === 0 ? 1 : x.toExponential().split('e')[0].replace('.', '').replace(/0+$/, '').length

function toFigures(x: number, figures: number, mode: 'round' | 'truncate'): number {
  const exponent = Math.floor(Math.log10(Math.abs(x))) - figures + 1
  const scaled = x / 10 ** exponent
  const kept = mode === 'round' ? Math.round(scaled) : Math.floor(scaled + 1e-9)
  return Number((kept * 10 ** exponent).toPrecision(figures + 1))
}

export function costIsWrittenFrom(ours: number, game: number): boolean {
  if (ours === game || Math.abs(ours - game) <= 1e-5 * game) return true
  const figures = Math.max(3, significantFigures(ours))
  // Single precision puts 310465 at 310464.996, which must still round to 310470.
  return [game, game * (1 + 1e-6), game * (1 - 1e-6)].some(value =>
    (['round', 'truncate'] as const).some(mode => Math.abs(toFigures(value, figures, mode) - ours) <= 1e-12 * game))
}

/** The unit a duration is written to, in seconds. */
function unitOf(duration: string): number {
  const clock = duration.match(/^(\d+):(\d+):(\d+)(?:\.\d+)?$/)
  if (clock) return Number(clock[3]) !== 0 ? 1 : Number(clock[2]) !== 0 ? 60 : 3600
  return /\d\s*s\b/.test(duration) ? 1 : 60
}

export function timeIsWrittenFrom(duration: string, game: number): boolean {
  const ours = parseDuration(duration)
  const unit = unitOf(duration)
  // The facts hold whole seconds, so the game's time is within half a second of them.
  return [game - 0.5, game, game + 0.5].some(time =>
    [Math.floor(time / unit), Math.ceil(time / unit), Math.floor((time - 1) / unit)]
      .some(units => Math.abs(units * unit - ours) < 0.5))
}
