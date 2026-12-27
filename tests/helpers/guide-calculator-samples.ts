/**
 * Sample arguments for the calculators behind the player guides' questions, and a second set
 * that must answer differently.
 */
export const GUIDE_CALCULATOR_SAMPLES: Record<string, { args: Record<string, unknown>, moved: Record<string, unknown> }> = {
  'perks.wavesDue': {
    args: { wavesRequiredLabLevel: 8, standardPerksBonusLabLevel: 9, perkWaveRequirementAt: [1, 9, 10], count: 23 },
    moved: { wavesRequiredLabLevel: 8, standardPerksBonusLabLevel: 9, count: 23 },
  },
  'perks.autoPickRuns': {
    args: { untilWave: 3000, seeds: 40, options: 4, bannedPerks: [45, 47], rankedPerks: [41, 10, 24, 3, 0, 9, 42], firstPerks: [10], ultimateWeaponPerks: [20, 22, 23, 24, 25, 28], wavesRequiredLabLevel: 8 },
    moved: { untilWave: 3000, seeds: 40, options: 4, bannedPerks: [45, 47, 41], rankedPerks: [41, 10, 24, 3, 0, 9, 42], firstPerks: [10], ultimateWeaponPerks: [20, 22, 23, 24, 25, 28], wavesRequiredLabLevel: 8 },
  },
  'uw.permaStonePath': {
    args: { weapon: 'Poison Swamp', durationLevel: 0, cooldownLevel: 0 },
    moved: { weapon: 'Poison Swamp', durationLevel: 0, cooldownLevel: 0, extraDurationSeconds: 10 },
  },
  'uw.multiverseNexusSync': {
    args: { goldenTowerCooldownSeconds: 100, goldenTowerDurationSeconds: 60, blackHoleCooldownSeconds: 50, blackHoleDurationSeconds: 40, deathWaveCooldownSeconds: 50, rarity: 'Ancestral' },
    moved: { goldenTowerCooldownSeconds: 100, goldenTowerDurationSeconds: 60, blackHoleCooldownSeconds: 50, blackHoleDurationSeconds: 40, deathWaveCooldownSeconds: 50, rarity: 'Epic' },
  },
  'uw.goldenComboVsDuration': {
    args: { durationSeconds: 60, durationLevel: 20, goldenComboLevel: 9, killsPerSecond: 8 },
    moved: { durationSeconds: 60, durationLevel: 20, goldenComboLevel: 9, killsPerSecond: 12 },
  },
  'uw.goldenBotWindowOverlap': {
    args: { weaponCooldownSeconds: 100, weaponDurationSeconds: 40, botCooldownSeconds: 50, botDurationSeconds: 20, botFirstActivationSeconds: 0 },
    moved: { weaponCooldownSeconds: 100, weaponDurationSeconds: 40, botCooldownSeconds: 50, botDurationSeconds: 20, botFirstActivationSeconds: 80 },
  },
  'lab.sustainCoinsPerDay': {
    args: { labs: [{ lab: 'coins_mastery', fromLevel: 0 }] },
    moved: { labs: [{ lab: 'coins_mastery', fromLevel: 0 }], modifiers: { coinDiscountLabLevel: 50 } },
  },
}
