export type GamePhase = 'soldiers' | 'helicopter' | 'tank' | 'bridge' | 'won' | 'lost'

export interface Vec {
  x: number
  y: number
}

export type EnemyKind = 'soldier' | 'helicopter' | 'tank' | 'bridge'

export interface Enemy {
  kind: EnemyKind
  x: number
  y: number
  vx: number
  vy: number
  hp: number
  maxHp: number
  radius: number
  fireTimer: number
  recoil: number
  anim: number
  variant: number
}

export type BulletKind = 'bullet' | 'shell' | 'bomb'

export interface Bullet {
  x: number
  y: number
  vx: number
  vy: number
  fromPlayer: boolean
  damage: number
  kind: BulletKind
  gravity: number
}

export type ParticleKind = 'fire' | 'smoke' | 'snow' | 'spark' | 'ring' | 'debris'

export interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  kind: ParticleKind
  size: number
  rot: number
  vr: number
}

export interface Floater {
  x: number
  y: number
  text: string
  life: number
  maxLife: number
}

export interface Ship {
  x: number
  y: number
  vx: number
  fireTimer: number
  anim: number
}

export interface GameInput {
  keys: Set<string>
  mouse: Vec
  firing: boolean
}

export interface GameState {
  width: number
  height: number
  time: number
  phase: GamePhase
  lives: number
  score: number
  soldiersKilled: number
  soldiersSpawned: number
  spawnTimer: number
  player: Vec & { angle: number, fireCooldown: number, invulnerable: number, muzzleFlash: number, moving: boolean, walkPhase: number }
  enemies: Enemy[]
  bullets: Bullet[]
  particles: Particle[]
  floaters: Floater[]
  ships: Ship[]
  shake: number
}

export const TOTAL_SOLDIERS = 100
export const PLAYER_LIVES = 4
export const PLAYER_SPEED = 265
export const BULLET_SPEED = 620
const FIRE_INTERVAL = 0.115
const ENEMY_FIRE_INTERVAL = 1.65

export function createGame (width: number, height: number): GameState {
  const state: GameState = {
    width,
    height,
    time: 0,
    phase: 'soldiers',
    lives: PLAYER_LIVES,
    score: 0,
    soldiersKilled: 0,
    soldiersSpawned: 0,
    spawnTimer: 0.5,
    player: { x: width / 2, y: height - 70, angle: -Math.PI / 2, fireCooldown: 0, invulnerable: 0, muzzleFlash: 0, moving: false, walkPhase: 0 },
    enemies: [],
    bullets: [],
    particles: [],
    floaters: [],
    ships: [],
    shake: 0
  }
  return state
}

export function resetGame (state: GameState): void {
  const fresh = createGame(state.width, state.height)
  Object.assign(state, fresh)
}

export function spawnSoldier (state: GameState, x?: number, y?: number): Enemy {
  const enemy: Enemy = {
    kind: 'soldier',
    x: x ?? 40 + Math.random() * Math.max(40, state.width - 80),
    y: y ?? state.height * 0.55 + Math.random() * 40,
    vx: 0,
    vy: Math.min(62, 26 + Math.random() * 18 + state.soldiersKilled * 1.3),
    hp: 1,
    maxHp: 1,
    radius: 14,
    fireTimer: 1 + Math.random() * 1.5,
    recoil: 0,
    anim: Math.random() * Math.PI * 2,
    variant: Math.floor(Math.random() * 3)
  }
  state.enemies.push(enemy)
  state.soldiersSpawned += 1
  return enemy
}

function spawnBoss (state: GameState, kind: 'helicopter' | 'tank' | 'bridge'): Enemy {
  const hp = kind === 'helicopter' ? 55 : kind === 'tank' ? 70 : 57
  const enemy: Enemy = {
    kind,
    x: state.width / 2,
    y: kind === 'bridge' ? 130 : 90,
    vx: kind === 'helicopter' ? 110 : kind === 'tank' ? 55 : 0,
    vy: 0,
    hp,
    maxHp: hp,
    radius: kind === 'bridge' ? 110 : 34,
    fireTimer: 1.2,
    recoil: 0,
    anim: Math.random() * Math.PI * 2,
    variant: Math.floor(Math.random() * 3)
  }
  state.enemies.push(enemy)
  return enemy
}

function advancePhase (state: GameState): void {
  state.enemies = state.enemies.filter((enemy) => enemy.kind === 'bridge' || enemy.hp > 0)
  if (state.phase === 'soldiers') {
    state.phase = 'helicopter'
    spawnBoss(state, 'helicopter')
  } else if (state.phase === 'helicopter') {
    state.phase = 'tank'
    spawnBoss(state, 'tank')
  } else if (state.phase === 'tank') {
    state.phase = 'bridge'
    spawnBoss(state, 'bridge')
    state.ships = [
      { x: state.width * 0.25, y: state.height - 18, vx: 16, fireTimer: 1.2, anim: 0 },
      { x: state.width * 0.75, y: state.height - 18, vx: -16, fireTimer: 2.2, anim: 1.5 }
    ]
  }
}

export function damageTarget (state: GameState, target: Enemy, damage: number): boolean {
  target.hp -= damage
  if (target.hp > 0) {
    return false
  }
  state.score += target.kind === 'soldier' ? 100 : target.kind === 'helicopter' ? 1000 : target.kind === 'tank' ? 1500 : 2500
  if (target.kind === 'soldier') {
    state.soldiersKilled += 1
    if (state.soldiersKilled >= TOTAL_SOLDIERS) {
      advancePhase(state)
    }
  } else if (target.kind === 'helicopter' && state.phase === 'helicopter') {
    advancePhase(state)
  } else if (target.kind === 'tank' && state.phase === 'tank') {
    advancePhase(state)
  } else if (target.kind === 'bridge' && state.phase === 'bridge') {
    state.phase = 'won'
    state.enemies = []
  }
  return true
}

export function burst (state: GameState, x: number, y: number, count: number, speed = 140, kind: ParticleKind = 'spark'): void {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const v = speed * (0.4 + Math.random() * 0.8)
    state.particles.push({
      x, y,
      vx: Math.cos(angle) * v,
      vy: kind === 'smoke' ? -30 - Math.random() * 40 : Math.sin(angle) * v,
      life: kind === 'smoke' ? 1.1 + Math.random() * 0.7 : kind === 'ring' ? 0.4 : 0.35 + Math.random() * 0.4,
      maxLife: kind === 'smoke' ? 1.8 : kind === 'ring' ? 0.4 : 0.75,
      kind,
      size: kind === 'smoke' ? 6 + Math.random() * 8 : kind === 'ring' ? 8 : kind === 'debris' ? 4 + Math.random() * 4 : 2 + Math.random() * 3,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 14
    })
  }
}

export function explode (state: GameState, x: number, y: number, big = false): void {
  burst(state, x, y, big ? 26 : 14, big ? 260 : 170, 'fire')
  burst(state, x, y, big ? 12 : 6, 50, 'smoke')
  burst(state, x, y, big ? 16 : 8, big ? 300 : 200, 'spark')
  burst(state, x, y, big ? 10 : 4, 180, 'debris')
  burst(state, x, y, 1, 0, 'ring')
}

export function addFloater (state: GameState, x: number, y: number, text: string): void {
  state.floaters.push({ x, y, text, life: 1, maxLife: 1 })
}

function hurtPlayer (state: GameState): void {
  if (state.player.invulnerable > 0) {
    return
  }
  state.lives -= 1
  state.player.invulnerable = 1.1
  state.shake = 10
  burst(state, state.player.x, state.player.y, 14, 150, 'fire')
  burst(state, state.player.x, state.player.y, 6, 60, 'smoke')
  if (state.lives <= 0) {
    state.phase = 'lost'
  }
}

function updateEnemies (state: GameState, dt: number): void {
  for (const enemy of [...state.enemies]) {
    enemy.anim += dt * 8
    enemy.recoil = Math.max(0, enemy.recoil - dt * 6)
    if (enemy.kind === 'soldier') {
      enemy.y += enemy.vy * dt
      enemy.x += Math.sign(state.player.x - enemy.x) * 12 * dt
      const dx = state.player.x - enemy.x
      const dy = state.player.y - enemy.y
      const dist = Math.hypot(dx, dy)
      if (dist < enemy.radius + 18) {
        hurtPlayer(state)
        state.soldiersKilled += 1
        state.enemies = state.enemies.filter((candidate) => candidate !== enemy)
        if (state.soldiersKilled >= TOTAL_SOLDIERS) {
          advancePhase(state)
        }
        continue
      }
      if (enemy.y > state.height - 30) {
        enemy.y = state.height - 30
        enemy.vy = -Math.abs(enemy.vy)
      }
      if (enemy.y < state.height * 0.5) {
        enemy.y = state.height * 0.5
        enemy.vy = Math.abs(enemy.vy)
      }
      enemy.fireTimer -= dt
      if (enemy.fireTimer <= 0 && dist < 335) {
        enemy.fireTimer = 2.3 + Math.random() * 1.2
        enemy.recoil = 1
        state.bullets.push({
          x: enemy.x + 14,
          y: enemy.y - 8,
          vx: (dx / Math.max(1, dist)) * 295,
          vy: (dy / Math.max(1, dist)) * 295,
          fromPlayer: false,
          damage: 1,
          kind: 'bullet',
          gravity: 0
        })
      }
    } else if (enemy.kind === 'helicopter') {
      const enraged = enemy.hp < enemy.maxHp * 0.5
      enemy.vx = Math.sign(enemy.vx || 1) * (enraged ? 135 : 110)
      enemy.x += enemy.vx * dt
      enemy.y = 90 + Math.sin(enemy.anim * 0.7) * (enraged ? 16 : 10)
      if (enemy.x < 50 || enemy.x > state.width - 50) {
        enemy.vx *= -1
        enemy.x = Math.max(50, Math.min(state.width - 50, enemy.x))
      }
      enemy.fireTimer -= dt
      if (enemy.fireTimer <= 0) {
        enemy.recoil = 1
        enemy.fireTimer = ENEMY_FIRE_INTERVAL * (0.55 + 0.45 * (enemy.hp / enemy.maxHp)) * (0.85 + Math.random() * 0.3)
        if (Math.random() < 0.45) {
          for (let burstIndex = 0; burstIndex < 3; burstIndex++) {
            const dx = state.player.x - enemy.x
            const dy = state.player.y - enemy.y
            const dist = Math.max(1, Math.hypot(dx, dy))
            state.bullets.push({
              x: enemy.x - 16,
              y: enemy.y + 6,
              vx: (dx / dist) * 330 + (burstIndex - 1) * 18,
              vy: (dy / dist) * 330,
              fromPlayer: false,
              damage: 1,
              kind: 'bullet',
              gravity: 0
            })
          }
        } else {
          state.bullets.push({
            x: enemy.x + (Math.random() - 0.5) * 30,
            y: enemy.y + 16,
            vx: (Math.random() - 0.5) * 40,
            vy: 40,
            fromPlayer: false,
            damage: 1,
            kind: 'bomb',
            gravity: 280
          })
        }
      }
    } else if (enemy.kind === 'tank') {
      const enraged = enemy.hp < enemy.maxHp * 0.5
      enemy.vx = Math.sign(enemy.vx || 1) * (enraged ? 62 : 55)
      enemy.x += enemy.vx * dt
      if (enemy.x < 60 || enemy.x > state.width - 60) {
        enemy.vx *= -1
        enemy.x = Math.max(60, Math.min(state.width - 60, enemy.x))
      }
      enemy.fireTimer -= dt
      if (enemy.fireTimer <= 0) {
        enemy.recoil = 1
        enemy.fireTimer = ENEMY_FIRE_INTERVAL * (0.65 + 0.35 * (enemy.hp / enemy.maxHp)) * (0.85 + Math.random() * 0.3)
        const dx = state.player.x - enemy.x
        const dy = state.player.y - enemy.y
        const dist = Math.max(1, Math.hypot(dx, dy))
        const shellCount = enraged ? 2 : 1
        for (let shellIndex = 0; shellIndex < shellCount; shellIndex++) {
          state.bullets.push({
            x: enemy.x + (dx / dist) * 46 + shellIndex * 8,
            y: enemy.y - 12 + (dy / dist) * 46 - shellIndex * 4,
            vx: (dx / dist) * 280 + shellIndex * 26,
            vy: (dy / dist) * 280 - 30 - shellIndex * 14,
            fromPlayer: false,
            damage: 1,
            kind: 'shell',
            gravity: 60
          })
        }
      }
    } else if (enemy.kind === 'bridge' && enemy.hp < enemy.maxHp * 0.66) {
      if (Math.random() < dt * 6) {
        burst(state, enemy.x + (Math.random() - 0.5) * 220, enemy.y - 6, 2, 40, 'smoke')
        burst(state, enemy.x + (Math.random() - 0.5) * 220, enemy.y - 4, 1, 90, 'fire')
      }
    }
  }
}

function updateShips (state: GameState, dt: number): void {
  if (state.phase !== 'bridge') {
    return
  }
  for (const ship of state.ships) {
    ship.anim += dt * 3
    ship.x += ship.vx * dt
    if (ship.x < 90 || ship.x > state.width - 90) {
      ship.vx *= -1
      ship.x = Math.max(90, Math.min(state.width - 90, ship.x))
    }
    ship.fireTimer -= dt
    if (ship.fireTimer <= 0) {
      ship.fireTimer = 2.4 + Math.random() * 1.2
      const dx = state.player.x - ship.x
      const dy = state.player.y - ship.y
      const dist = Math.max(1, Math.hypot(dx, dy))
      state.bullets.push({
        x: ship.x,
        y: ship.y - 14,
        vx: (dx / dist) * 300,
        vy: (dy / dist) * 300,
        fromPlayer: false,
        damage: 1,
        kind: 'shell',
        gravity: 0
      })
      burst(state, ship.x, ship.y - 16, 3, 70, 'fire')
    }
  }
}

export function update (state: GameState, input: GameInput, dt: number): void {
  if (state.phase === 'won' || state.phase === 'lost') {
    return
  }
  const step = Math.min(dt, 0.05)
  state.time += step
  const player = state.player
  player.invulnerable = Math.max(0, player.invulnerable - step)
  player.fireCooldown = Math.max(0, player.fireCooldown - step)
  player.muzzleFlash = Math.max(0, player.muzzleFlash - step)
  state.shake = Math.max(0, state.shake - step * 40)

  let moveX = 0
  let moveY = 0
  if (input.keys.has('a') || input.keys.has('arrowleft')) moveX -= 1
  if (input.keys.has('d') || input.keys.has('arrowright')) moveX += 1
  if (input.keys.has('w') || input.keys.has('arrowup')) moveY -= 1
  if (input.keys.has('s') || input.keys.has('arrowdown')) moveY += 1
  player.moving = moveX !== 0 || moveY !== 0
  if (player.moving) {
    player.walkPhase += step * 11
    const length = Math.hypot(moveX, moveY)
    player.x += (moveX / length) * PLAYER_SPEED * step
    player.y += (moveY / length) * PLAYER_SPEED * step
    if (Math.random() < step * 6) {
      burst(state, player.x, player.y + 14, 1, 30, 'snow')
    }
  }
  player.x = Math.max(24, Math.min(state.width - 24, player.x))
  player.y = Math.max(state.height * 0.35, Math.min(state.height - 24, player.y))

  const aim = Math.atan2(input.mouse.y - player.y, input.mouse.x - player.x)
  player.angle = aim
  if (input.firing && player.fireCooldown <= 0) {
    player.fireCooldown = FIRE_INTERVAL
    player.muzzleFlash = 0.06
    state.bullets.push({
      x: player.x + Math.cos(aim) * 22,
      y: player.y + Math.sin(aim) * 22,
      vx: Math.cos(aim) * BULLET_SPEED,
      vy: Math.sin(aim) * BULLET_SPEED,
      fromPlayer: true,
      damage: 1,
      kind: 'bullet',
      gravity: 0
    })
  }

  if (state.phase === 'soldiers' && state.soldiersSpawned < TOTAL_SOLDIERS) {
    state.spawnTimer -= step
    const aliveSoldiers = state.enemies.filter((enemy) => enemy.kind === 'soldier').length
    if (state.spawnTimer <= 0 && aliveSoldiers < 5) {
      state.spawnTimer = 0.75
      spawnSoldier(state)
    }
  }

  updateEnemies(state, step)
  updateShips(state, step)

  for (const bullet of [...state.bullets]) {
    bullet.vy += bullet.gravity * step
    bullet.x += bullet.vx * step
    bullet.y += bullet.vy * step
    if (bullet.x < 0 || bullet.x > state.width || bullet.y < 0 || bullet.y > state.height) {
      state.bullets = state.bullets.filter((candidate) => candidate !== bullet)
      continue
    }
    if (bullet.fromPlayer) {
      for (const enemy of [...state.enemies]) {
        const hitsBridge = enemy.kind === 'bridge'
          && Math.abs(bullet.x - enemy.x) <= 140
          && bullet.y >= enemy.y - 92
          && bullet.y <= enemy.y + 20
        const hitRadius = enemy.kind === 'bridge' ? 62 : enemy.radius + 6
        if (hitsBridge || (Math.abs(bullet.x - enemy.x) <= hitRadius && Math.abs(bullet.y - enemy.y) <= hitRadius)) {
          const died = damageTarget(state, enemy, bullet.damage)
          if (died) {
            explode(state, enemy.x, enemy.y, enemy.kind !== 'soldier')
            state.shake = Math.max(state.shake, enemy.kind === 'soldier' ? 4 : 14)
            addFloater(state, enemy.x, enemy.y - 24, enemy.kind === 'soldier' ? '+100' : enemy.kind === 'helicopter' ? '+1000' : enemy.kind === 'tank' ? '+1500' : '+2500')
          } else {
            burst(state, bullet.x, bullet.y, 5, 90, 'spark')
          }
          state.bullets = state.bullets.filter((candidate) => candidate !== bullet)
          if (died) {
            state.enemies = state.enemies.filter((candidate) => candidate !== enemy)
          }
          break
        }
      }
    } else if (Math.hypot(bullet.x - player.x, bullet.y - player.y) < 20) {
      hurtPlayer(state)
      state.bullets = state.bullets.filter((candidate) => candidate !== bullet)
    }
  }

  for (const particle of state.particles) {
    particle.life -= step
    particle.rot += particle.vr * step
    if (particle.kind === 'ring') {
      particle.size += 190 * step
    } else {
      particle.x += particle.vx * step
      particle.y += particle.vy * step
    }
  }
  state.particles = state.particles.filter((particle) => particle.life > 0)
  for (const floater of state.floaters) {
    floater.life -= step
    floater.y -= 34 * step
  }
  state.floaters = state.floaters.filter((floater) => floater.life > 0)
}
