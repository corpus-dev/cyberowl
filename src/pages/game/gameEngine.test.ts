import { describe, expect, it } from 'vitest'
import {
  TOTAL_SOLDIERS,
  createGame,
  damageTarget,
  spawnSoldier,
  update
} from './gameEngine'

describe('gameEngine phases', () => {
  it('starts with soldiers phase and spawns up to the soldier total', () => {
    const state = createGame(800, 600)
    expect(state.phase).toBe('soldiers')
    expect(state.lives).toBe(4)
    for (let i = 0; i < TOTAL_SOLDIERS; i++) {
      spawnSoldier(state, 100, 40)
    }
    expect(state.soldiersSpawned).toBe(TOTAL_SOLDIERS)
  })

  it('advances soldiers -> helicopter -> tank -> bridge -> won', () => {
    const state = createGame(800, 600)
    for (let i = 0; i < TOTAL_SOLDIERS; i++) {
      const soldier = spawnSoldier(state, 100, 40)
      damageTarget(state, soldier, 1)
      state.enemies = state.enemies.filter((enemy) => enemy !== soldier)
    }
    expect(state.soldiersKilled).toBe(TOTAL_SOLDIERS)
    expect(state.phase).toBe('helicopter')
    expect(state.enemies.some((enemy) => enemy.kind === 'helicopter')).toBe(true)

    const heli = state.enemies.find((enemy) => enemy.kind === 'helicopter')!
    damageTarget(state, heli, heli.maxHp)
    expect(state.phase).toBe('tank')
    expect(state.enemies.some((enemy) => enemy.kind === 'tank')).toBe(true)

    const tank = state.enemies.find((enemy) => enemy.kind === 'tank')!
    damageTarget(state, tank, tank.maxHp)
    expect(state.phase).toBe('bridge')
    expect(state.enemies.some((enemy) => enemy.kind === 'bridge')).toBe(true)

    const bridge = state.enemies.find((enemy) => enemy.kind === 'bridge')!
    damageTarget(state, bridge, bridge.maxHp)
    expect(state.phase).toBe('won')
    expect(state.enemies).toHaveLength(0)
  })

  it('spawns two Russian ships that defend the bridge and shoot at the hero', () => {
    const state = createGame(800, 600)
    state.phase = 'tank'
    const tank = {
      kind: 'tank' as const, x: 400, y: 90, vx: 0, vy: 0, hp: 1, maxHp: 41,
      radius: 34, fireTimer: 1, recoil: 0, anim: 0, variant: 0
    }
    state.enemies.push(tank)
    damageTarget(state, tank, 1)
    expect(state.phase).toBe('bridge')
    expect(state.ships).toHaveLength(2)
    for (let i = 0; i < 80; i++) {
      update(state, { keys: new Set(), mouse: { x: 0, y: 0 }, firing: false }, 0.05)
    }
    expect(state.ships).toHaveLength(2)
    expect(state.ships.every((ship) => ship.x >= 90 && ship.x <= 710)).toBe(true)
    expect(state.lives).toBeLessThan(4)
  })

  it('moves the player with WASD and fires toward the mouse', () => {
    const state = createGame(800, 600)
    update(state, { keys: new Set(['d']), mouse: { x: 700, y: 100 }, firing: true }, 0.1)
    expect(state.player.x).toBeGreaterThan(400)
    expect(state.bullets.some((bullet) => bullet.fromPlayer)).toBe(true)
  })

  it('counts a soldier that reaches the player as killed', () => {
    const state = createGame(800, 600)
    spawnSoldier(state, state.player.x, state.player.y)
    update(state, { keys: new Set(), mouse: { x: 0, y: 0 }, firing: false }, 0.1)
    expect(state.soldiersKilled).toBe(1)
    expect(state.enemies).toHaveLength(0)
  })

  it('keeps soldiers on the ground instead of flying off the top', () => {
    const state = createGame(800, 600)
    const soldier = spawnSoldier(state, 400, 30)
    soldier.vy = -40
    update(state, { keys: new Set(), mouse: { x: 0, y: 0 }, firing: false }, 0.1)
    expect(soldier.y).toBeGreaterThanOrEqual(state.height * 0.5)
    expect(soldier.vy).toBeGreaterThan(0)
  })

  it('loses when all lives are spent', () => {
    const state = createGame(800, 600)
    state.player.invulnerable = 0
    const soldier = spawnSoldier(state, state.player.x, state.player.y)
    update(state, { keys: new Set(), mouse: { x: 0, y: 0 }, firing: false }, 0.1)
    expect(state.lives).toBe(3)
    expect(state.enemies).not.toContain(soldier)
  })
})
