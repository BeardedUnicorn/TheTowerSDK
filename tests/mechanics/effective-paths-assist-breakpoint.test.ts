import { describe, expect, it } from 'vitest'
import { quoteAssistSubstatUpgrade } from '../../src/mechanics/effective-paths/assist-breakpoint'
import { zeroEffectiveDamageConfig } from '../../src/mechanics/effective-paths/edamage-config'
import { ZERO_EFFECTIVE_DAMAGE_LEVELS } from '../../src/mechanics/effective-paths/edamage-levels'
import { EFFECTIVE_DAMAGE_UPGRADES, planEffectiveDamagePath } from '../../src/mechanics/effective-paths/edamage-plan'

const only = (id: string) => EFFECTIVE_DAMAGE_UPGRADES.filter(upgrade => upgrade.id !== id).map(upgrade => upgrade.id)

describe('revision 88427 assist substat breakpoints', () => {
  it('compares just the immediate and first subsequent breakpoint within five ranks', () => {
    const quantity = (level: number) => level < 32 ? 0 : level < 33 ? 1 : 2
    const gain = (level: number) => level === 29 ? 0.02 : level === 32 ? 0.3 : 2
    // 99+102+105+108 stones. The later, more lucrative rank 33 is ignored.
    expect(quoteAssistSubstatUpgrade(28, 69, quantity, gain)).toEqual({ relativeGain: 0.3, cost: 414 })
    // The target cap excludes that breakpoint, leaving only immediate ROI.
    expect(quoteAssistSubstatUpgrade(28, 31, quantity, gain)).toEqual({ relativeGain: 0.02, cost: 99 })
    expect(quoteAssistSubstatUpgrade(69, 69, quantity, gain)).toBeUndefined()
    expect(quoteAssistSubstatUpgrade(28, 69, quantity, () => 0)).toBeUndefined()
  })

  it('ranks the Cannon quantity jump at rank 33 and settles ranks 29 through 32 at zero gain', () => {
    const config = zeroEffectiveDamageConfig()
    config.modules.cannon.hasAssist = true
    config.towerDamageBase = 100
    config.stats['Multishot Chance'].workshopLevel = 100
    config.substats['Multishot Targets'].assist = 3
    const levels = structuredClone(ZERO_EFFECTIVE_DAMAGE_LEVELS)
    levels.stone.assistSubstatCannonStone = 28
    const id = 'stone.assistSubstatCannonStone'
    const options = { config, levels, variant: 'stone' as const, steps: 5, excludeIds: only(id) }
    const plan = planEffectiveDamagePath(options)
    // HX5 reaches floor(3 * .34) at 33, from 1 to 2 multishot targets.
    // At 50% multishot chance, bullet damage goes from 150 to 200.
    expect(plan.startingEffectiveDamage).toBe(150)
    expect(plan.steps.map(step => [step.level, step.cost, step.gain])).toEqual([
      [29, 99, 0], [30, 102, 0], [31, 105, 0], [32, 108, 0], [33, 111, 50],
    ])
    expect(plan.steps[0].rankingScore).toBeCloseTo(0.09523809523809523, 14)
    expect(plan.steps[0].roi).toBe(0)
    const capped = planEffectiveDamagePath({ ...options, maxLevels: { [id]: 32 } })
    expect(capped.steps).toEqual([])
    const old = planEffectiveDamagePath({
      ...options, config: { ...config, workbookVersion: '5.11.08.10' },
    })
    expect(old.steps[0]?.rankingScore).toBeUndefined()
  })

  it.each([
    { slot: 'cannon', first: 168.807255072, next: 168.8537568, breakpoint: 219.879815552 },
    { slot: 'core', first: 116.96096, next: 116.96096, breakpoint: 132.92192 },
  ] as const)('quotes the mixed bullet and Ultimate Crit card board for $slot', ({ slot, first, next, breakpoint }) => {
    const config = zeroEffectiveDamageConfig()
    config.modules[slot].hasAssist = true
    config.towerDamageBase = 100
    config.criticalFactorBase = 2
    config.ultimateWeaponAdditionalDamage = 1
    config.ultimateWeapons['Death Wave'].unlocked = true
    config.cardsEquipped = true
    config.cards['Ultimate Crit'] = { active: true, level: 1, value: 0.03 }
    config.cards['Ultimate Crit Mastery'].active = true
    // These are the workbook's numbers, and it raises every weapon where the game raises Chain Lightning.
    config.ultimateCritMasteryOnEveryWeapon = true
    const levels = structuredClone(ZERO_EFFECTIVE_DAMAGE_LEVELS)
    levels.lab.ultimateCritMastery = 3
    levels.stone.deathWaveDamage = 3
    const id = slot === 'cannon' ? 'stone.assistSubstatCannonStone' : 'stone.assistSubstatCoreStone'
    if (slot === 'cannon') {
      levels.stone.assistSubstatCannonStone = 28
      config.stats['Multishot Chance'].workshopLevel = 100
      config.substats['Multishot Targets'].assist = 3
      config.substats['Critical Factor'].assist = 2
    }
    else {
      levels.stone.assistSubstatCoreStone = 28
      config.substats['Death Wave - Quantity'].assist = 3
    }
    const quotes: Array<{ gain: number, roi: number, price: number, rankingScore: number }> = []
    const options = { config, levels, variant: 'stone' as const, steps: 1, excludeIds: only(id) }
    const plan = planEffectiveDamagePath({
      ...options,
      onCandidateRoi: quote => quotes.push(quote),
    })

    // Workbook HX5 / IA5 / FF5 with rank-3 Death Wave (9 damage per 300s, x5 per effect wave)
    // and 4.32% Ultimate Crit chance including mastery. The current, next and breakpoint
    // goldens sum the bullet term and the independently critical-scaled ultimate term.
    const step = plan.steps[0]!
    expect(plan.startingEffectiveDamage).toBeCloseTo(first, 10)
    expect(step).toMatchObject({ id, level: 29, cost: 99 })
    expect(step.value).toBeCloseTo(next, 10)
    expect(step.rankingScore).toBeCloseTo((breakpoint - first) / 525, 12)
    expect(step.gain).toBeCloseTo(next - first, 10)
    expect(step.roi).toBeCloseTo((next - first) / 99, 12)
    expect(quotes[0]).toMatchObject({ gain: step.gain, roi: step.roi, price: 99, rankingScore: step.rankingScore })
    expect(plan.firstStepRoi[0]).toMatchObject({ gain: step.gain, roi: step.roi, cost: 99, rankingScore: step.rankingScore })
  })

  it('projects the Core quantity jump only when it fits the account target', () => {
    const config = zeroEffectiveDamageConfig()
    config.modules.core.hasAssist = true
    config.towerDamageBase = 100
    config.ultimateWeaponAdditionalDamage = 10
    config.ultimateWeapons['Death Wave'].unlocked = true
    config.substats['Death Wave - Quantity'].assist = 3
    const levels = structuredClone(ZERO_EFFECTIVE_DAMAGE_LEVELS)
    levels.stone.assistSubstatCoreStone = 28
    const id = 'stone.assistSubstatCoreStone'
    const options = { config, levels, variant: 'stone' as const, steps: 5, excludeIds: only(id) }
    const plan = planEffectiveDamagePath(options)
    expect(plan.steps[0]).toMatchObject({ id, level: 29, cost: 99, gain: 0, roi: 0 })
    expect(plan.steps[0].rankingScore).toBeGreaterThan(0)
    expect(plan.steps[4].value).toBeGreaterThan(plan.startingEffectiveDamage)
    expect(planEffectiveDamagePath({ ...options, maxLevels: { [id]: 31 } }).steps).toEqual([])
  })
})
