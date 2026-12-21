/** Weapon reach from one run record. The numbers are made up. */
import { describe, expect, it } from 'vitest'
import { readRunWeaponReach } from '../../src/save/battle'

const RUN = {
  totalEnemies: 1000, gameTime: 500, projectilesCount: 25_000, landMinesSpawned: 400,
  enemiesHitByProjectilesThisRound: 800, destroyedByProjectiles: 200, projectilesDamage: 4e9,
  orbHits: 600, destroyedByOrbs: 590, orbDamage: 6e9,
  enemiesHitByChainLightningThisRound: 300, destroyedByChainLightning: 30, chainLightningDamage: 9e9, smiteDamage: 8e9,
  enemiesHitBySmartMissilesThisRound: 0, taggedByDeathwave: 100, enemiesHitByChronoFieldThisRound: 50,
}

describe('readRunWeaponReach', () => {
  const reach = readRunWeaponReach(RUN)!
  const row = (weapon: string) => reach.weapons.find(entry => entry.weapon === weapon)

  it('ranks weapons by the enemies they touched, and leaves out one that touched none', () => {
    expect(reach.weapons.map(entry => entry.weapon)).toEqual(['projectiles', 'orbs', 'chainLightning', 'deathWave', 'chronoField'])
    expect(row('projectiles')).toMatchObject({ shareOfEnemies: 0.8, shareOfKills: 0.2, killsPerEnemyReached: 0.25, damagePerEnemyReached: 5e6 })
    expect(row('orbs')!.shareOfEnemies).toBeCloseTo(0.6, 12)
  })

  it('says null for what the record does not count, Chain Lightning\'s own damage among it', () => {
    expect(row('chronoField')).toMatchObject({ kills: null, shareOfKills: null, damagePerEnemyReached: null })
    expect(row('deathWave')!.kills).toBeNull()
    expect(row('chainLightning')).toMatchObject({ kills: 30, damagePerEnemyReached: null })
  })

  it('gives what was fired and dropped per second of game time', () => {
    expect([reach.projectilesPerSecond, reach.landMinesPerSecond]).toEqual([50, 0.8])
    expect(readRunWeaponReach({ ...RUN, gameTime: undefined })!.projectilesPerSecond).toBeNull()
  })

  it('is null for a record with no enemies', () => {
    expect(readRunWeaponReach({})).toBeNull()
    expect(readRunWeaponReach({ totalEnemies: 0 })).toBeNull()
  })
})
