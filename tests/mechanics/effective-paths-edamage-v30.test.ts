import { describe, expect, it } from 'vitest'
import {
  computeEffectiveDamage,
  edamageLabTargetLevelsFromSheet,
  EFFECTIVE_DAMAGE_UPGRADES,
  effectiveDamageLabLevelsFromSheet,
  planEffectiveDamagePath,
  ZERO_EFFECTIVE_DAMAGE_LEVELS,
  zeroEffectiveDamageConfig,
} from '../../src/mechanics/effective-paths'
import { bulletsPerSecond, effectivePathsBulletsPerSecond } from '../../src/mechanics/effective-paths/firing'

const levels = () => structuredClone(ZERO_EFFECTIVE_DAMAGE_LEVELS)
const only = (id: string) => EFFECTIVE_DAMAGE_UPGRADES.filter(upgrade => upgrade.id !== id).map(upgrade => upgrade.id)

describe('Effective Paths 5.13.02.04 damage rules', () => {
  it('applies the assisted Max Rend term on Keys, preserving its two gates and archive', () => {
    const config = zeroEffectiveDamageConfig()
    config.hasRendArmour = true
    config.runType = 'Tourney'
    config.modules.cannon.hasAssist = true
    config.substats['Max Rend Armor Multi'] = { primary: 1, assist: 1 }
    config.stats['Max Rend Armor Multiplier'].enhancementLevel = 25
    const state = levels()
    state.stone.assistSubstatCannonStone = 30
    state.lab.assistSubstatCannon = 19

    const damage = (profile: typeof config) =>
      planEffectiveDamagePath({ config: profile, levels: state, variant: 'keys', steps: 0 }).startingEffectiveDamage
    const unequipped = { ...config, modules: { ...config.modules, cannon: { ...config.modules.cannon, hasAssist: false } } }
    const unresearched = { ...config, hasRendArmour: false }

    // Revision 88789 eDamage Keys!DB5, local arithmetic from the source:
    // BE23=8, AK16=1, AP16=0.5 after assist capacity, BJ23=1.25.
    expect(damage(config) / damage(unresearched)).toBeCloseTo(11.875, 12)
    expect(damage(unequipped) / damage(unresearched)).toBeCloseTo(11.25, 12)
    expect(damage({ ...config, runType: 'Attack Disso' }) / damage({ ...unresearched, runType: 'Attack Disso' }))
      .toBeCloseTo(1, 12)
    expect(damage({ ...config, workbookVersion: '5.11.08.10' })
      / damage({ ...unresearched, workbookVersion: '5.11.08.10' })).toBeCloseTo(11.25, 12)
  })

  // Workbook revision 88427: BULLET_PER_SECOND and eDamage!EG5:EH5.
  it('interpolates the shot rate and feeds the same rate to Rapid Fire', () => {
    const config = zeroEffectiveDamageConfig()
    config.stats['Attack Speed'].workshopLevel = 25
    config.stats['Rapid Fire Chance'].workshopLevel = 50
    config.stats['Rapid Fire Duration'].workshopLevel = 40

    expect(bulletsPerSecond(2.25)).toBe(2.16)
    expect(effectivePathsBulletsPerSecond(-5)).toBe(0)
    const knots = [[2.25, 2.1225], [15.75, 7.9725], [16.5, 8.29], [41.5, 15.665], [42.25, 15.84375]] as const
    for (const [speed, shots] of knots) {
      expect(effectivePathsBulletsPerSecond(speed)).toBeCloseTo(shots, 12)
    }
    const ordinary = computeEffectiveDamage(config, levels()).columns
    expect(ordinary.DU5).toBeCloseTo(2.1225, 12)
    expect(ordinary.DT5).toBeCloseTo(2.181663534058195, 12)
    const capped = computeEffectiveDamage({ ...config, framesPerSecond: 2.675 }, levels()).columns
    expect(capped.DU5).toBeCloseTo(2.1225, 12)
    expect(capped.DT5).toBeCloseTo(1.076424111207961, 12)
    const historical = computeEffectiveDamage({ ...config, workbookVersion: '5.11.08.10' }, levels()).columns
    expect(historical.DU5).toBe(2.16)
  })

  // eDamage!ES5, EP_DW_DPS and eDamage Stone!BR5, GK2, GK5.
  it('uses neutral locked Kill Wall and the purchased rank factor', () => {
    const config = zeroEffectiveDamageConfig()
    const state = levels()
    state.lab.deathWaveDamageAmplifier = 2
    const deathWave = config.ultimateWeapons['Death Wave']
    Object.assign(deathWave, { unlocked: true, damage: 400, quantity: 2, cooldown: 100 })
    expect(computeEffectiveDamage(config, state).columns.EF5).toBeCloseTo(64, 10)
    deathWave.plus = 3
    expect(computeEffectiveDamage(config, state).columns.EF5).toBeCloseTo(192, 10)
    deathWave.plus = 4
    expect(computeEffectiveDamage(config, state).columns.EF5).toBeCloseTo(256, 10)
  })

  it('ranks a locked Kill Wall against future tiers and charges the unlock alone', () => {
    const config = zeroEffectiveDamageConfig()
    config.ultimateWeapons['Death Wave'].unlocked = true
    config.ultimateWeaponAdditionalDamage = 10
    const opts = { config, levels: levels(), variant: 'stone' as const, steps: 2,
      excludeIds: only('stone.deathWaveKillWall'), uwPlusOwnedCount: 8, allUltimateWeaponsOwned: false }
    const quotes: Array<{ gain: number, roi: number, price: number, rankingScore: number }> = []
    const plan = planEffectiveDamagePath({
      ...opts,
      onCandidateRoi: quote => quotes.push(quote),
    })
    const [unlock, next] = plan.steps
    expect(quotes[0]).toMatchObject({
      gain: unlock!.gain, roi: unlock!.roi, price: unlock!.cost, rankingScore: unlock!.rankingScore,
    })
    expect(plan.firstStepRoi[0]).toMatchObject({
      gain: unlock!.gain, roi: unlock!.roi, cost: unlock!.cost, rankingScore: unlock!.rankingScore,
    })
    expect(plan.issues).toEqual([])
    expect(unlock).toMatchObject({ id: 'stone.deathWaveKillWall', level: 0, cost: 3800 })
    expect(next).toMatchObject({ id: 'stone.deathWaveKillWall', level: 1, cost: 400 })
    expect(unlock!.gain).toBeCloseTo(unlock!.value - plan.startingEffectiveDamage, 10)
    expect(unlock!.rankingScore).toBeCloseTo(unlock!.gain * 6 / 6040, 12)
    const justUnlock = planEffectiveDamagePath({ ...opts, deathWaveKillWallLookahead: 1 })
    expect(justUnlock.steps[0]!.rankingScore).toBeCloseTo(unlock!.gain / 3800, 12)
    expect(justUnlock.steps[0]!.value).toBe(unlock!.value)
  })

  it.each(['stone.deathWaveKillWall', 'stone.deathWaveDamage'])(
    'quotes %s with Stone Ultimate Crit neutral and settles live damage', id => {
      const config = zeroEffectiveDamageConfig()
      config.towerDamageBase = 100
      config.criticalFactorBase = 5
      config.ultimateWeaponAdditionalDamage = 10
      config.cardsEquipped = true
      Object.assign(config.cards['Ultimate Crit'], { active: false, level: 7, value: 0.4 })
      config.ultimateWeapons['Death Wave'].unlocked = true
      let score = 0
      const opts = { config, levels: levels(), variant: 'stone' as const, steps: 1,
        excludeIds: only(id), uwPlusOwnedCount: 8,
        onCandidateRoi(entry: { id: string, rankingScore: number }) {
          if (entry.id === id) score = entry.rankingScore
        },
      }
      const off = planEffectiveDamagePath(opts)
      const offQuote = score / off.startingEffectiveDamage
      config.cards['Ultimate Crit'].active = true
      const on = planEffectiveDamagePath(opts)
      expect(on.finalEffectiveDamage - on.startingEffectiveDamage)
        .toBeGreaterThan(off.finalEffectiveDamage - off.startingEffectiveDamage)
      expect(score / on.startingEffectiveDamage).toBeCloseTo(offQuote, 13)
    },
  )

  it('recovers the exact observed Kill Wall rank when an older caller omitted the level', () => {
    const config = zeroEffectiveDamageConfig()
    config.ultimateWeaponAdditionalDamage = 10
    Object.assign(config.ultimateWeapons['Death Wave'], { unlocked: true, plus: 3 })
    const state = levels()
    delete state.stone.deathWaveKillWall
    const opts = { config, levels: state, variant: 'stone' as const, steps: 1,
      excludeIds: only('stone.deathWaveKillWall'), allUltimateWeaponsOwned: false }
    const matched = planEffectiveDamagePath(opts)
    expect(matched.steps[0]).toMatchObject({ id: 'stone.deathWaveKillWall', level: 1, cost: 400 })
    config.ultimateWeapons['Death Wave'].plus = 3.25
    const unknown = planEffectiveDamagePath(opts)
    expect(unknown.steps).toEqual([])
    expect(unknown.excluded).toContainEqual({
      sheetName: 'DW Kill Wall', reason: 'observed Kill Wall factor has no matching stone rank',
    })
  })

  // eDamage!BA5:BE5, BW5:BX5, DU5, GZ5; historical BX5 is Super Crit Chance.
  it('reads current Cash Bonus separately from enhancement and preserves old positional cells', () => {
    const current = {
      BA5: 'Cash Bonus', BB5: 10, BC5: '0', BD5: 99, BW4: 'Cash Bonus +', BW5: 20,
      BX4: 'Cash Bonus', BX5: 10, CB4: 'Super Crit Chance', CB5: 7,
      CL4: 'Super Tower Bonus', CL5: 3, DI4: 'Dissonant Echo - Ultimate Weapons', DI5: 4,
    }
    const lab = effectiveDamageLabLevelsFromSheet(current)
    expect(lab.unknown).toEqual([])
    expect(lab.dropped).toEqual(['Cash Bonus +'])
    expect(lab.levels).toMatchObject({ cashBonus: 10, superCritChance: 7, superTowerBonus: 3, dissonantEchoUltimateWeapons: 4 })
    expect(edamageLabTargetLevelsFromSheet(current)).toEqual({ 'lab.cashBonus': 0 })
    expect(effectiveDamageLabLevelsFromSheet({ BX5: 12 }).levels).toMatchObject({ cashBonus: 0, superCritChance: 12 })
  })

  it('rebases the two cash sources independently through Project Funding', () => {
    const config = zeroEffectiveDamageConfig()
    config.cash = 1e6
    config.cashBonusEnhancementLevel = 20
    config.cashBonusLabLevel = 10
    config.uniques['Project Funding'].primary = 0.2
    const state = levels()
    state.lab.cashBonus = 10
    const initial = computeEffectiveDamage(config, state).effectiveDamage
    state.lab.cashBonus++
    expect(computeEffectiveDamage(config, state).effectiveDamage / initial).toBeCloseTo(1.000652598602466, 13)
    state.coin.enhancementCashBonus = 21
    expect(computeEffectiveDamage(config, state).effectiveDamage / initial).toBeCloseTo(1.000980246263268, 13)
    state.lab.cashBonus--
    expect(computeEffectiveDamage(config, state).effectiveDamage / initial).toBeCloseTo(1.000327647660802, 13)
    const util = { ...config, runType: 'Util Disso' as const }
    const utilStart = computeEffectiveDamage(util, state).effectiveDamage
    state.lab.cashBonus++
    expect(computeEffectiveDamage(util, state).effectiveDamage).toBe(utilStart)
  })

  // Current DVT CR3:CS8 pin the next-rank cost and duration rungs.
  it('prices the next research rung and applies the current Cash Bonus horizon', () => {
    const config = zeroEffectiveDamageConfig()
    config.cash = 1e6
    config.uniques['Project Funding'].primary = 0.2
    const opts = { config, levels: levels(), steps: 2, excludeIds: only('lab.cashBonus'), labModifiers: {
      coinDiscountLabLevel: 20, labSpeedLabLevel: 10, labSpeedRelicPct: 0.1, labSpeedMultiplier: 6,
    } }
    const time = planEffectiveDamagePath({ ...opts, variant: 'lab-time' })
    expect(time.steps.map(step => step.level)).toEqual([1, 2])
    expect(time.steps[0]!.gain).toBeGreaterThan(0)
    // The game's first two ranks take 20 s and 390 s, and cost 40 and 81 coins before the 6% discount
    // (facts/v30.0.2/lab-ladders.json). The workbook still has 14 s, 384 s, 30 and 71.
    expect(time.steps[0]!.cost).toBeCloseTo(0.00002045922184811074 * 20 / 14, 13)
    expect(time.steps[1]!.cost).toBeCloseTo(0.0005611672278338945 * 390 / 384, 13)
    const coins = planEffectiveDamagePath({ ...opts, variant: 'lab-coins' })
    expect(coins.steps[0]!.cost).toBeCloseTo(40 * 0.94, 12)
    expect(coins.steps[1]!.cost).toBeCloseTo(81 * 0.94, 12)
    let farmScore: number | undefined
    const farm = planEffectiveDamagePath({ ...opts, variant: 'farm-time', coinsPerHour: 10,
      onCandidateRoi(entry) {
        if (entry.id === 'lab.cashBonus' && entry.step === 1) farmScore = entry.rankingScore
      },
    })
    expect(farmScore).toBeCloseTo(0.006376658624245774 * 30 / 40, 12)
    expect(farm.steps[0]!.cost).toBeCloseTo(40 * 0.94, 12)
    expect(farm.steps[0]!.value).toBeCloseTo(coins.steps[0]!.value, 12)
    expect(planEffectiveDamagePath({ ...opts, variant: 'lab-time',
      config: { ...config, cashBonusLabHorizon: 'None' },
    }).steps).toEqual([])
  })

  it('uses the local Poison Swamp input on current Keys and retains the archived Stone pin', () => {
    const config = zeroEffectiveDamageConfig()
    config.ultimateWeaponAdditionalDamage = 10
    const poisonSwamp = config.ultimateWeapons['Poison Swamp']
    Object.assign(poisonSwamp, { unlocked: true, damage: 20, quantity: 10, cooldown: 50 })
    const value = (workbookVersion?: typeof config.workbookVersion) => planEffectiveDamagePath({
      config: { ...config, workbookVersion }, levels: levels(), variant: 'keys', steps: 0,
    }).startingEffectiveDamage
    const current = value()
    const archive = value('5.11.08.10')
    poisonSwamp.damage = 80
    expect(value()).toBeGreaterThan(current)
    expect(value('5.11.08.10')).toBe(archive)
  })

  it('uses the plain Damage enhancement factor at rank 204 on the current quote', () => {
    const config = zeroEffectiveDamageConfig()
    config.stats.Damage.enhancementLevel = 203
    const id = 'coin.enhancementDamage'
    let gain = 0
    const ratio = (workbookVersion?: typeof config.workbookVersion) => {
      const plan = planEffectiveDamagePath({ config: { ...config, workbookVersion }, levels: levels(),
        variant: 'coin', steps: 1, excludeIds: only(id),
        onCandidateRoi: entry => { if (entry.id === id) gain = entry.gain },
      })
      expect(plan.steps[0]).toMatchObject({ id, level: 204 })
      return gain / plan.startingEffectiveDamage
    }
    expect(ratio()).toBeCloseTo(0.0033003300330033, 12)
    expect(ratio('5.11.08.10')).toBeCloseTo(0.0032211221122112, 12)
  })

  // eDamage!CD5, EA5 and HF5 advance the Super Crit enhancement by one rank.
  it.each([
    [203, 0.0026634223332897087],
    [204, 0.0026563473584100524],
  ])('keeps the Super Crit enhancement quote at rank %i workbook-specific', (rank, workbookGain) => {
    const config = zeroEffectiveDamageConfig()
    config.superCritChanceBase = 0.5
    config.superCritMultiBase = 2
    config.stats['Critical Chance'].workshopLevel = 80
    const enhancement = config.stats['Super Critical Mult']
    enhancement.enhancementLevel = rank - 1
    enhancement.enhancementMultiplier = 1 + 0.01 * (rank - 1)
    const id = 'coin.enhancementSuperCritMult'
    // With only bullets, HF5 reduces to 0.81 * 0.5 * 0.02 divided by
    // 1 + 0.81 * 0.5 * (2 * (1 + 0.01 * (rank - 1)) - 1).
    const ratio = (variant: 'farm-time' | 'coin', workbookVersion?: typeof config.workbookVersion) => {
      let gain = 0
      const plan = planEffectiveDamagePath({
        config: { ...config, workbookVersion }, levels: levels(),
        variant, steps: 1, excludeIds: only(id), coinsPerHour: 1e15,
        onCandidateRoi: entry => { if (entry.id === id) gain = entry.gain },
      })
      expect(plan.steps[0]).toMatchObject({ id, level: rank })
      return gain / plan.startingEffectiveDamage
    }

    expect(ratio('farm-time')).toBeCloseTo(workbookGain, 12)
    expect(ratio('coin')).toBeCloseTo(workbookGain, 12)
    expect(ratio('coin', '5.11.08.10')).toBeCloseTo(workbookGain * 0.959, 12)
  })

  // Current eDamage!HC5/HH5 and GF5/HY5/HX5 contain no account tuning scales.
  it.each([
    ['coin.enhancementAttackSpeed', 41, 0.973],
    ['coin.enhancementAttackSpeed', 51, 1.178],
    ['coin.enhancementCriticalFactor', 207, 0.975],
    ['coin.enhancementCriticalFactor', 226, 1.178],
    ['coin.assistSubstatCannon', 8, 0.889],
    ['coin.assistBonusCannon', 8, 1.015],
  ])('keeps the %s rank %i calibration in the historical coin path', (id, level, historicalScale) => {
    const config = zeroEffectiveDamageConfig()
    const state = levels()
    config.stats.Damage.enhancementLevel = 215
    config.stats.Damage.enhancementMultiplier = 3.15
    config.stats['Critical Chance'].workshopLevel = 70
    config.stats['Attack Speed'].workshopLevel = 120
    config.criticalFactorBase = 2
    config.modules.cannon.hasAssist = true
    config.modules.cannon.assistBonus = 2
    config.substats['Critical Factor'].assist = 2
    state.lab.assistSubstatCannon = 7
    state.lab.assistBonusCannon = 7

    if (id === 'coin.enhancementAttackSpeed') {
      const speed = config.stats['Attack Speed']
      speed.enhancementLevel = level - 1
      speed.enhancementMultiplier = 1 + (level - 1) / 100
    }
    if (id === 'coin.enhancementCriticalFactor') {
      const factor = config.stats['Critical Factor']
      factor.enhancementLevel = level - 1
      factor.enhancementMultiplier = 1 + (level - 1) / 100
    }

    const ratio = (variant: 'farm-time' | 'coin', workbookVersion?: typeof config.workbookVersion) => {
      let gain = 0
      const candidateId = variant === 'farm-time' && id.startsWith('coin.assist')
        ? id.replace('coin.', 'lab.')
        : id
      const plan = planEffectiveDamagePath({
        config: { ...config, workbookVersion }, levels: state, variant, steps: 1, coinsPerHour: 1e15,
        excludeIds: only(candidateId),
        onCandidateRoi: entry => { if (entry.id === candidateId) gain = entry.gain },
      })
      expect(plan.steps[0]).toMatchObject({ id: candidateId, level })
      return gain / plan.startingEffectiveDamage
    }

    const workbookGain = ratio('farm-time')
    expect(workbookGain).toBeGreaterThan(0)
    expect(ratio('coin')).toBeCloseTo(workbookGain, 12)
    // The archive also uses its own stepped bullet-rate curve.
    const archivedWorkbook = '5.11.08.10'
    const archivedGain = ratio('farm-time', archivedWorkbook)
    expect(archivedGain).toBeGreaterThan(0)
    expect(ratio('coin', archivedWorkbook)).toBeCloseTo(archivedGain * historicalScale, 12)
  })

  it('rebuilds only the ultimate-weapon Spotlight term on the current Ultimate Damage quote', () => {
    const config = zeroEffectiveDamageConfig()
    config.ultimateWeaponAdditionalDamage = 1
    config.spotlightQuantity = 1
    Object.assign(config.ultimateWeapons.Spotlight, { unlocked: true, damage: 5, quantity: 45 })
    Object.assign(config.ultimateWeapons['Death Wave'], { unlocked: true, damage: 400, quantity: 1, cooldown: 100 })
    const id = 'keys.ultimateWeaponDamage'
    const quotedGain = (workbookVersion?: typeof config.workbookVersion) => {
      const plan = planEffectiveDamagePath({ config: { ...config, workbookVersion }, levels: levels(),
        variant: 'keys', steps: 1, excludeIds: only(id),
      })
      expect(plan.steps[0]).toMatchObject({ id, cost: 15 })
      return plan.steps[0]!.gain
    }
    // EB5 advances UW damage by five percent and CF5 by one Spotlight rank.
    // The 49-degree coverage receives +0.25 Spotlight. Base UW critical factor is 1.01.
    expect(quotedGain() - quotedGain('5.11.08.10')).toBeCloseTo(0.721729166666667, 11)
  })

  // eDamage!AX46, DL79:DL81, FC5 and EPD_ILM_MINES_PER_SECOND.
  it('uses a 37-second final mine cooldown floor and reduces all current target multipliers', () => {
    const config = zeroEffectiveDamageConfig()
    config.stats['Multishot Chance'].workshopLevel = 7
    config.stats['Multishot Targets'].workshopLevel = 3
    config.stats['Bounce Shot Chance'].workshopLevel = 7
    config.stats['Bounce Shot Targets'].workshopLevel = 3
    Object.assign(config.ultimateWeapons['Chain Lightning'], { unlocked: true, damage: 50, quantity: 3, cooldown: 0.2, plus: null })
    Object.assign(config.ultimateWeapons['Inner Land Mines'], { unlocked: true, damage: 370, quantity: 4, cooldown: 40, plus: null })
    config.substats['Inner Land Mines - Cooldown'].primary = -5
    config.enemySpawnsPerSecond = 10
    config.landMineChance = 0.2
    config.uniques['Space Displacer'].primary = 0.3
    config.areaOfEffect = { smartMissiles: 4, poisonSwamp: 5, innerLandMines: 3 }
    Object.assign(config.ultimateWeapons['Smart Missiles'], { unlocked: true, damage: 20, quantity: 4, cooldown: 50 })
    Object.assign(config.ultimateWeapons['Poison Swamp'], { unlocked: true, damage: 20, quantity: 10, cooldown: 50, plus: 2 })
    const state = levels()
    state.lab.innerLandMineChronoJump = 5
    const all = computeEffectiveDamage(config, state).columns
    const single = computeEffectiveDamage({ ...config, targetMode: 'Single' }, state).columns
    expect(all.DQ5).toBeGreaterThan(1)
    expect(all.DR5).toBeGreaterThan(1)
    expect(all.DS5).toBeGreaterThan(1)
    expect(single).toMatchObject({ DQ5: 1, DR5: 1, DS5: 1 })
    expect(single.DT5).toBe(all.DT5)
    expect(single.DU5).toBe(all.DU5)
    expect(single.EG5).toBeLessThan(all.EG5!)
    expect(single.EH5).toBeLessThan(all.EH5!)
    expect(single.EK5).toBeLessThan(all.EK5!)
    expect(all.EM5).toBeCloseTo(786, 10)
    expect(single.EM5).toBeCloseTo(262, 10)
    config.substats['Inner Land Mines - Cooldown'].primary = -2
    const aboveFloor = computeEffectiveDamage(config, state).columns
    expect(aboveFloor.EM5).toBeCloseTo(782.8421052631579, 10)
  })

  // eDamage!BG34 and EL5: 5.45 at card 7/lab 3, cooldown 36,
  // coverage 2/9 with two 36-degree Spotlights.
  it('uses the current Super Tower Spotlight gate and keeps the candidate formula distinct', () => {
    const config = zeroEffectiveDamageConfig()
    config.cardsEquipped = true
    Object.assign(config.cards['Super Tower'], { active: true, level: 7, value: 5 })
    config.cards['Super Tower Mastery'].active = true
    Object.assign(config.ultimateWeapons.Spotlight, { unlocked: true, damage: 2, quantity: 36, cooldown: 1, plus: null })
    config.spotlightQuantity = 2
    const state = levels()
    state.lab.superTowerBonus = 3
    state.lab.superTowerMastery = 2
    const matched = computeEffectiveDamage(config, state).columns
    const blocked = computeEffectiveDamage({ ...config, runType: 'UW Disso' }, state).columns
    expect(matched.DY5).toBeCloseTo(3.640127314814815, 12)
    expect(blocked.DY5).toBeCloseTo(2.8541666666666665, 12)
    const candidate = computeEffectiveDamage(config, state, { spotlightCandidateSuperTowerInline: true }).columns
    expect(candidate.DY5).toBeCloseTo(3.652137878472222, 12)
  })
})
