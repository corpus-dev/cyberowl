<template>
  <q-dialog v-model="visible" maximized persistent>
    <q-card class="game-card">
      <q-card-section class="game-header row items-center q-gutter-sm">
        <div class="text-h6 text-bold">{{ $t('game.title') }}</div>
        <q-space />
        <q-btn flat dense round icon="close" :aria-label="$t('game.close')" @click="close" />
      </q-card-section>

      <div class="game-hud row items-center q-gutter-md q-px-md">
        <span>{{ $t('game.phase') }}: <strong>{{ phaseLabel }}</strong></span>
        <span class="hud-progress">
          <q-linear-progress :value="state.soldiersKilled / TOTAL_SOLDIERS" color="amber" size="10px" class="q-mr-sm" style="width: 110px" />
          {{ $t('game.soldiers') }}: <strong>{{ state.soldiersKilled }}/{{ TOTAL_SOLDIERS }}</strong>
        </span>
        <span class="hero-flag" title="Україна" />
        <span>{{ $t('game.lives') }}: <strong>{{ '♥'.repeat(Math.max(0, state.lives)) }}</strong></span>
        <span>{{ $t('game.score') }}: <strong>{{ state.score }}</strong></span>
        <span v-if="boss" class="boss-hp">
          <span class="boss-segments">
            <span v-for="segment in bossSegments" :key="segment" :class="{ 'boss-segment--filled': segment <= Math.ceil(boss.hp / boss.maxHp * 10) }" />
          </span>
          {{ bossLabel }}: {{ boss.hp }}/{{ boss.maxHp }}
        </span>
        <span v-if="state.phase === 'bridge'">{{ $t('game.ships') }}: <strong>{{ state.ships.length }}</strong></span>
        <span v-if="paused && !ended" class="text-warning text-bold">{{ $t('game.paused') }}</span>
      </div>

      <div class="game-canvas-wrap" ref="wrapRef">
        <canvas ref="canvasRef" class="game-canvas" />
        <div v-if="phaseBanner" class="phase-banner text-bold">{{ phaseBanner }}</div>
        <div v-if="!started" class="game-overlay column items-center q-gutter-md">
          <div class="text-subtitle1 text-center">{{ $t('game.hint') }}</div>
          <q-btn color="primary" :label="$t('game.start')" @click="startGame" />
        </div>
        <div v-else-if="ended" class="game-overlay column items-center q-gutter-md">
          <div class="text-h5 text-bold text-center">{{ ended === 'won' ? $t('game.victory') : $t('game.defeat') }}</div>
          <q-btn color="primary" :label="$t('game.restart')" @click="startGame" />
          <q-btn flat :label="$t('game.close')" @click="close" />
        </div>
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import { useAppearanceStore } from 'src/appearance/store'
import {
  TOTAL_SOLDIERS,
  createGame,
  resetGame,
  update,
  type Enemy,
  type GameState,
  type Ship
} from './gameEngine'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const { t } = useI18n()
const $q = useQuasar()
const appearanceStore = useAppearanceStore()

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value)
})

const canvasRef = ref<HTMLCanvasElement | null>(null)
const wrapRef = ref<HTMLDivElement | null>(null)
const started = ref(false)
const paused = ref(false)
const state = ref<GameState>(createGame(960, 540))

const boss = computed<Enemy | null>(() =>
  state.value.enemies.find((enemy) => enemy.kind === 'helicopter' || enemy.kind === 'tank' || enemy.kind === 'bridge') ?? null
)
const ended = computed<'won' | 'lost' | null>(() =>
  state.value.phase === 'won' || state.value.phase === 'lost' ? state.value.phase : null
)
const phaseLabel = computed(() => {
  if (state.value.phase === 'won') return t('game.victory')
  if (state.value.phase === 'lost') return t('game.defeat')
  return t(`game.${state.value.phase}`)
})
const bossLabel = computed(() => boss.value ? t(`game.${boss.value.kind}`) : '')
const bossSegments = Array.from({ length: 10 }, (_, index) => index + 1)

let raf = 0
let lastTime = 0
let unlocked = false
let lastPhase: GameState['phase'] = 'soldiers'
const phaseBanner = ref('')
const keys = new Set<string>()
const mouse = { x: 0, y: 0 }
let firing = false
const snow: Array<{ x: number, y: number, r: number, v: number }> = []

let audioCtx: AudioContext | null = null
function getAudioContext (): AudioContext | null {
  try {
    audioCtx ??= new AudioContext()
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume()
    }
    return audioCtx
  } catch {
    return null
  }
}
function playTone (frequency: number, duration: number, type: 'square' | 'sawtooth' | 'triangle' | 'sine' = 'square', gainValue = 0.05, slideTo?: number): void {
  const ctx = getAudioContext()
  if (!ctx) return
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(frequency, ctx.currentTime)
  if (slideTo) {
    oscillator.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + duration)
  }
  gain.gain.setValueAtTime(gainValue, ctx.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration)
  oscillator.connect(gain)
  gain.connect(ctx.destination)
  oscillator.start()
  oscillator.stop(ctx.currentTime + duration)
}
function playNoise (duration: number, gainValue = 0.12, lowpassFrequency = 900): void {
  const ctx = getAudioContext()
  if (!ctx) return
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / data.length)
  }
  const source = ctx.createBufferSource()
  source.buffer = buffer
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = lowpassFrequency
  const gain = ctx.createGain()
  gain.gain.value = gainValue
  source.connect(filter)
  filter.connect(gain)
  gain.connect(ctx.destination)
  source.start()
}
function playShoot (): void {
  playNoise(0.09, 0.07, 2400)
  playTone(220, 0.07, 'square', 0.04, 90)
}
function playHit (): void {
  playTone(880, 0.08, 'triangle', 0.05, 440)
}
function playExplosion (): void {
  playNoise(0.55, 0.16, 420)
  playTone(90, 0.4, 'sawtooth', 0.09, 38)
  playTone(55, 0.5, 'triangle', 0.08, 30)
}
function playHurt (): void {
  playTone(160, 0.18, 'sawtooth', 0.08, 70)
  playNoise(0.12, 0.06, 700)
}
function playBossAlarm (): void {
  playTone(520, 0.14, 'square', 0.05)
  setTimeout(() => playTone(520, 0.14, 'square', 0.05), 180)
}
function playWin (): void {
  ;[523, 659, 784, 1047].forEach((frequency, index) => {
    setTimeout(() => playTone(frequency, 0.22, 'triangle', 0.06), index * 140)
  })
}
function playLose (): void {
  ;[392, 330, 262, 196].forEach((frequency, index) => {
    setTimeout(() => playTone(frequency, 0.24, 'triangle', 0.06), index * 160)
  })
}

function resizeCanvas (): void {
  const canvas = canvasRef.value
  const wrap = wrapRef.value
  if (!canvas || !wrap) {
    return
  }
  const rect = wrap.getBoundingClientRect()
  if (rect.width < 100 || rect.height < 100) {
    return
  }
  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.max(320, Math.round(rect.width * dpr))
  canvas.height = Math.max(240, Math.round(rect.height * dpr))
  canvas.style.width = `${rect.width}px`
  canvas.style.height = `${rect.height}px`
  state.value.width = canvas.width / dpr
  state.value.height = canvas.height / dpr
  for (const flake of snow) {
    flake.x = Math.random() * state.value.width
  }
}

function draw (): void {
  const canvas = canvasRef.value
  if (!canvas) {
    return
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return
  }
  const dpr = window.devicePixelRatio || 1
  ctx.save()
  ctx.scale(dpr, dpr)
  const { width, height, time } = state.value
  const shakeX = state.value.shake ? (Math.random() - 0.5) * state.value.shake : 0
  const shakeY = state.value.shake ? (Math.random() - 0.5) * state.value.shake : 0
  ctx.translate(shakeX, shakeY)

  const gradient = ctx.createLinearGradient(0, 0, 0, height)
  gradient.addColorStop(0, '#0a1320')
  gradient.addColorStop(0.55, '#101c2b')
  gradient.addColorStop(0.82, '#16241c')
  gradient.addColorStop(1, '#1c2b20')
  ctx.fillStyle = gradient
  ctx.fillRect(-16, -16, width + 32, height + 32)

  drawSky(ctx, width, height, time)
  drawHills(ctx, width, height)
  drawGround(ctx, width, height, time)
  drawTreeline(ctx, width, height)
  drawWater(ctx, width, height, time)
  for (const ship of state.value.ships) {
    drawShip(ctx, ship)
  }
  ctx.fillStyle = 'rgba(200, 214, 226, 0.10)'
  ctx.fillRect(-16, height * 0.52, width + 32, 26)
  ctx.fillStyle = 'rgba(232, 237, 242, 0.07)'
  for (let band = 0; band < 2; band++) {
    const bandY = height * 0.58 + band * 46 + Math.sin(time * 0.4 + band * 2) * 6
    ctx.fillRect(-16, bandY, width + 32, 22)
  }
  for (const spotlight of [-140, width + 140]) {
    const sweep = Math.sin(time * 0.7 + (spotlight < 0 ? 0 : Math.PI)) * 0.5
    ctx.fillStyle = 'rgba(255, 240, 180, 0.05)'
    ctx.beginPath()
    ctx.moveTo(spotlight, height)
    ctx.lineTo(spotlight + sweep * width * 0.35 - 60, height * 0.45)
    ctx.lineTo(spotlight + sweep * width * 0.35 + 60, height * 0.45)
    ctx.closePath()
    ctx.fill()
  }

  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  for (const flake of snow) {
    ctx.beginPath()
    ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2)
    ctx.fill()
  }

  for (const particle of state.value.particles) {
    const alpha = Math.max(0, particle.life / particle.maxLife)
    if (particle.kind === 'fire') {
      ctx.globalAlpha = alpha
      ctx.fillStyle = particle.life > particle.maxLife * 0.5 ? '#ffd76a' : '#e8843a'
      ctx.beginPath()
      ctx.arc(particle.x, particle.y, particle.size * alpha + 1, 0, Math.PI * 2)
      ctx.fill()
    } else if (particle.kind === 'smoke') {
      ctx.globalAlpha = alpha * 0.35
      ctx.fillStyle = '#9aa7b5'
      ctx.beginPath()
      ctx.arc(particle.x, particle.y, particle.size * (1.6 - alpha), 0, Math.PI * 2)
      ctx.fill()
    } else if (particle.kind === 'snow') {
      ctx.globalAlpha = alpha
      ctx.fillStyle = '#eef4fa'
      ctx.fillRect(particle.x - particle.size / 2, particle.y - particle.size / 2, particle.size, particle.size)
    } else if (particle.kind === 'ring') {
      ctx.globalAlpha = alpha * 0.8
      ctx.strokeStyle = '#ffd76a'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2)
      ctx.stroke()
    } else if (particle.kind === 'debris') {
      ctx.globalAlpha = alpha
      ctx.save()
      ctx.translate(particle.x, particle.y)
      ctx.rotate(particle.rot)
      ctx.fillStyle = '#5d4a3a'
      ctx.fillRect(-particle.size / 2, -particle.size / 3, particle.size, particle.size * 0.66)
      ctx.restore()
    } else {
      ctx.globalAlpha = alpha
      ctx.strokeStyle = '#ffe9a8'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(particle.x - particle.vx * 0.03, particle.y - particle.vy * 0.03)
      ctx.lineTo(particle.x, particle.y)
      ctx.stroke()
    }
  }
  ctx.globalAlpha = 1

  for (const bullet of state.value.bullets) {
    if (bullet.kind === 'bomb') {
      ctx.fillStyle = '#2b2f36'
      ctx.beginPath()
      ctx.ellipse(bullet.x, bullet.y, 5, 8, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#8a5535'
      ctx.fillRect(bullet.x - 6, bullet.y - 9, 12, 3)
    } else if (bullet.kind === 'shell') {
      ctx.strokeStyle = 'rgba(255, 200, 120, 0.9)'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(bullet.x - bullet.vx * 0.03, bullet.y - bullet.vy * 0.03)
      ctx.lineTo(bullet.x, bullet.y)
      ctx.stroke()
      ctx.fillStyle = '#ffd76a'
      ctx.beginPath()
      ctx.arc(bullet.x, bullet.y, 4, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.strokeStyle = bullet.fromPlayer ? 'rgba(255,215,106,0.85)' : 'rgba(255,138,122,0.85)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(bullet.x - bullet.vx * 0.02, bullet.y - bullet.vy * 0.02)
      ctx.lineTo(bullet.x, bullet.y)
      ctx.stroke()
      ctx.fillStyle = bullet.fromPlayer ? '#ffd76a' : '#ff8a7a'
      ctx.beginPath()
      ctx.arc(bullet.x, bullet.y, 3.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  for (const enemy of [...state.value.enemies].sort((a, b) => a.y - b.y)) {
    drawEnemy(ctx, enemy)
  }

  if (started.value && !ended.value) {
    drawPlayer(ctx, state.value.player, time)
    drawCrosshair(ctx, mouse.x, mouse.y)
  }
  ctx.font = 'bold 15px sans-serif'
  ctx.textAlign = 'center'
  for (const floater of state.value.floaters) {
    ctx.globalAlpha = Math.max(0, floater.life / floater.maxLife)
    ctx.fillStyle = '#ffd76a'
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'
    ctx.lineWidth = 3
    ctx.strokeText(floater.text, floater.x, floater.y)
    ctx.fillText(floater.text, floater.x, floater.y)
  }
  ctx.globalAlpha = 1
  const vignette = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.42, width / 2, height / 2, Math.max(width, height) * 0.75)
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)')
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.42)')
  ctx.fillStyle = vignette
  ctx.fillRect(-16, -16, width + 32, height + 32)
  ctx.restore()
}

function horizonY (height: number): number {
  return height * 0.52
}

function depthScale (y: number, height: number): number {
  const t = Math.max(0, Math.min(1, (y - horizonY(height)) / (height - horizonY(height))))
  return 0.85 + 0.55 * t
}

function drawCrosshair (ctx: CanvasRenderingContext2D, x: number, y: number): void {
  if (x <= 0 || y <= 0) {
    return
  }
  ctx.strokeStyle = 'rgba(255, 215, 106, 0.9)'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.arc(x, y, 11, 0, Math.PI * 2)
  ctx.moveTo(x - 17, y)
  ctx.lineTo(x - 7, y)
  ctx.moveTo(x + 7, y)
  ctx.lineTo(x + 17, y)
  ctx.moveTo(x, y - 17)
  ctx.lineTo(x, y - 7)
  ctx.moveTo(x, y + 7)
  ctx.lineTo(x, y + 17)
  ctx.stroke()
  ctx.fillStyle = '#ffd76a'
  ctx.beginPath()
  ctx.arc(x, y, 1.6, 0, Math.PI * 2)
  ctx.fill()
}

function drawSky (ctx: CanvasRenderingContext2D, width: number, height: number, time: number): void {
  for (let i = 0; i < 95; i++) {
    const x = ((i * 197.3 + 31) % width)
    const y = ((i * 89.7 + 17) % (height * 0.5))
    const size = i % 13 === 0 ? 2.4 : i % 6 === 0 ? 1.8 : 1.2
    const twinkle = 0.35 + 0.55 * Math.abs(Math.sin(time * (1.1 + (i % 7) * 0.17) + i * 1.7))
    ctx.fillStyle = `rgba(255,255,255,${twinkle})`
    ctx.beginPath()
    ctx.arc(x, y, size, 0, Math.PI * 2)
    ctx.fill()
    if (size > 2.4) {
      ctx.strokeStyle = `rgba(255,255,255,${twinkle * 0.5})`
      ctx.beginPath()
      ctx.moveTo(x - 5, y)
      ctx.lineTo(x + 5, y)
      ctx.moveTo(x, y - 5)
      ctx.lineTo(x, y + 5)
      ctx.stroke()
    }
  }
  const moonX = width - 110
  const moonY = 78
  const glow = ctx.createRadialGradient(moonX, moonY, 12, moonX, moonY, 78)
  glow.addColorStop(0, 'rgba(240, 244, 255, 0.4)')
  glow.addColorStop(1, 'rgba(240, 244, 255, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(moonX - 78, moonY - 78, 156, 156)
  ctx.fillStyle = '#f2f5fb'
  ctx.beginPath()
  ctx.arc(moonX, moonY, 26, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(190, 200, 215, 0.55)'
  ctx.beginPath()
  ctx.arc(moonX - 8, moonY - 5, 6, 0, Math.PI * 2)
  ctx.arc(moonX + 9, moonY + 8, 4.5, 0, Math.PI * 2)
  ctx.arc(moonX + 6, moonY - 11, 3.5, 0, Math.PI * 2)
  ctx.fill()
  for (let ribbon = 0; ribbon < 2; ribbon++) {
    ctx.beginPath()
    const baseY = 30 + ribbon * 34
    for (let x = -20; x <= width + 20; x += 24) {
      const y = baseY + Math.sin(x * 0.006 + time * 0.5 + ribbon * 2) * 16 + Math.sin(x * 0.013 - time * 0.3) * 8
      if (x === -20) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    for (let x = width + 20; x >= -20; x -= 24) {
      const y = baseY + 30 + Math.sin(x * 0.006 + time * 0.5 + ribbon * 2) * 16 + Math.sin(x * 0.013 - time * 0.3) * 8
      ctx.lineTo(x, y)
    }
    ctx.closePath()
    const aurora = ctx.createLinearGradient(0, 0, width, 0)
    aurora.addColorStop(0, 'rgba(76, 143, 106, 0)')
    aurora.addColorStop(0.35, `rgba(46, 205, 140, ${0.10 + 0.05 * Math.sin(time * 0.6 + ribbon)})`)
    aurora.addColorStop(0.55, `rgba(80, 220, 190, ${0.14 + 0.05 * Math.sin(time * 0.55 + ribbon)})`)
    aurora.addColorStop(0.75, `rgba(109, 179, 201, ${0.12 + 0.04 * Math.sin(time * 0.45)})`)
    aurora.addColorStop(1, 'rgba(109, 179, 201, 0)')
    ctx.fillStyle = aurora
    ctx.fill()
  }
  ctx.fillStyle = 'rgba(200, 214, 226, 0.10)'
  for (let cloud = 0; cloud < 3; cloud++) {
    const cloudX = ((time * (4 + cloud * 2) + cloud * 420) % (width + 320)) - 160
    const cloudY = 44 + cloud * 26
    ctx.beginPath()
    ctx.ellipse(cloudX, cloudY, 70, 13, 0, 0, Math.PI * 2)
    ctx.ellipse(cloudX + 44, cloudY + 4, 52, 11, 0, 0, Math.PI * 2)
    ctx.ellipse(cloudX - 44, cloudY + 5, 46, 10, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  const starCycle = (time % 7) + 2.5
  if (starCycle < 1.1) {
    const sx = width * 0.62 + (1.1 - starCycle) * 260
    const sy = 40 + (1.1 - starCycle) * 90
    ctx.strokeStyle = `rgba(255,255,255,${1 - starCycle / 1.1})`
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(sx, sy)
    ctx.lineTo(sx + 46, sy + 16)
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(sx, sy, 2.4, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawHills (ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const mountainGradient = ctx.createLinearGradient(0, height * 0.4, 0, height * 0.6)
  mountainGradient.addColorStop(0, '#1d3247')
  mountainGradient.addColorStop(0.6, '#16242f')
  mountainGradient.addColorStop(1, '#101b24')
  ctx.fillStyle = mountainGradient
  ctx.beginPath()
  ctx.moveTo(0, height * 0.58)
  const peaks: Array<[number, number]> = []
  for (let x = 0; x <= width; x += 110) {
    const peak = height * 0.58 - 70 - ((x * 13) % 44)
    peaks.push([x + 55, peak])
    ctx.lineTo(x + 55, peak)
    ctx.lineTo(x + 110, height * 0.58)
  }
  ctx.lineTo(width, height)
  ctx.lineTo(0, height)
  ctx.closePath()
  ctx.fill()
  for (const [peakX, peakY] of peaks) {
    ctx.fillStyle = 'rgba(232, 237, 242, 0.92)'
    ctx.beginPath()
    ctx.moveTo(peakX - 26, peakY + 18)
    ctx.lineTo(peakX, peakY)
    ctx.lineTo(peakX + 26, peakY + 18)
    ctx.lineTo(peakX + 14, peakY + 14)
    ctx.lineTo(peakX, peakY + 20)
    ctx.lineTo(peakX - 14, peakY + 14)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = 'rgba(200, 214, 226, 0.55)'
    ctx.beginPath()
    ctx.moveTo(peakX - 14, peakY + 14)
    ctx.lineTo(peakX, peakY + 20)
    ctx.lineTo(peakX + 6, peakY + 24)
    ctx.lineTo(peakX - 8, peakY + 24)
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = 'rgba(255, 214, 140, 0.85)'
  for (let i = 0; i < 14; i++) {
    const lightX = ((i * 311.7) % width)
    const lightY = height * 0.56 + ((i * 17) % 12)
    ctx.fillRect(lightX, lightY, 2, 2)
  }
  ctx.fillStyle = '#16241c'
  ctx.beginPath()
  ctx.moveTo(0, height * 0.62)
  for (let x = 0; x <= width; x += 40) {
    ctx.lineTo(x, height * 0.62 - 26 * Math.abs(Math.sin(x * 0.004 + 1.3)))
  }
  ctx.lineTo(width, height)
  ctx.lineTo(0, height)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#1c2f22'
  ctx.beginPath()
  ctx.moveTo(0, height * 0.72)
  for (let x = 0; x <= width; x += 36) {
    ctx.lineTo(x, height * 0.72 - 18 * Math.abs(Math.cos(x * 0.005 + 4)))
  }
  ctx.lineTo(width, height)
  ctx.lineTo(0, height)
  ctx.closePath()
  ctx.fill()
  for (let x = 18; x < width; x += 46) {
    const treeH = 30 + ((x * 7) % 22)
    const treeY = height * 0.72 - 10 * Math.abs(Math.cos(x * 0.005 + 4)) - 4
    drawPine(ctx, x, treeY, treeH, ((x * 11) % 5) === 0)
  }
}

function drawPine (ctx: CanvasRenderingContext2D, x: number, baseY: number, treeH: number, withLights = false): void {
  ctx.fillStyle = '#241a12'
  ctx.fillRect(x - 2, baseY - 5, 4, 6)
  for (let layer = 0; layer < 4; layer++) {
    const w = (treeH * 0.7) * (1 - layer * 0.2)
    const y = baseY - 4 - layer * treeH * 0.22
    ctx.fillStyle = '#122a1a'
    ctx.beginPath()
    ctx.moveTo(x - w / 2, y)
    ctx.lineTo(x, y - treeH * 0.36)
    ctx.lineTo(x + w / 2, y)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = 'rgba(232, 237, 242, 0.5)'
    ctx.beginPath()
    ctx.moveTo(x - w * 0.22, y - treeH * 0.2)
    ctx.lineTo(x, y - treeH * 0.34)
    ctx.lineTo(x + w * 0.22, y - treeH * 0.2)
    ctx.closePath()
    ctx.fill()
  }
  if (withLights) {
    const colors = ['#ffd76a', '#e0685e', '#7dd88a']
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = colors[i % colors.length]
      ctx.beginPath()
      ctx.arc(x + ((i * 7) % 9) - 4, baseY - 10 - i * treeH * 0.22, 1.6, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

function drawTreeline (ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const horizon = horizonY(height)
  for (let x = 12; x < width; x += 40) {
    const treeH = 26 + ((x * 7) % 20)
    const treeY = horizon + 6 + ((x * 3) % 8)
    drawPine(ctx, x, treeY, treeH, ((x * 11) % 5) === 0)
  }
}

function drawGround (ctx: CanvasRenderingContext2D, width: number, height: number, time: number): void {
  const horizon = horizonY(height)
  const bottom = height - 26
  const vanishX = width / 2
  const groundGradient = ctx.createLinearGradient(0, horizon, 0, bottom)
  groundGradient.addColorStop(0, '#1a2a1e')
  groundGradient.addColorStop(0.45, '#22352a')
  groundGradient.addColorStop(1, '#2c4632')
  ctx.fillStyle = groundGradient
  ctx.beginPath()
  ctx.moveTo(-16, horizon)
  ctx.lineTo(width + 16, horizon)
  ctx.lineTo(width + 16, bottom)
  ctx.lineTo(-16, bottom)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = 'rgba(232, 237, 242, 0.08)'
  ctx.lineWidth = 1
  for (let lane = -8; lane <= 8; lane++) {
    ctx.beginPath()
    ctx.moveTo(vanishX + lane * 14, horizon)
    ctx.lineTo(vanishX + lane * (width / 5.2), bottom)
    ctx.stroke()
  }
  const scroll = (time * 0.55) % 1
  for (let row = 0; row < 7; row++) {
    const depth = ((row + scroll) / 7)
    const y = horizon + (bottom - horizon) * depth * depth
    ctx.strokeStyle = `rgba(232, 237, 242, ${0.03 + depth * 0.11})`
    ctx.lineWidth = 1 + depth * 1.4
    ctx.beginPath()
    ctx.moveTo(-16, y)
    ctx.lineTo(width + 16, y)
    ctx.stroke()
  }
  const groundFog = ctx.createLinearGradient(0, horizon, 0, horizon + 70)
  groundFog.addColorStop(0, 'rgba(220, 232, 242, 0.22)')
  groundFog.addColorStop(1, 'rgba(220, 232, 242, 0)')
  ctx.fillStyle = groundFog
  ctx.fillRect(-16, horizon, width + 32, 70)
  for (let i = 0; i < 16; i++) {
    const driftX = ((i * 173.7) % width)
    const driftDepth = ((i * 37) % 100) / 100
    const driftY = horizon + (bottom - horizon) * driftDepth * driftDepth + 8
    ctx.fillStyle = 'rgba(240, 246, 252, 0.75)'
    ctx.beginPath()
    ctx.ellipse(driftX, driftY, (16 + ((i * 7) % 12)) * (0.4 + driftDepth), 3 + ((i * 5) % 3), 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
    ctx.beginPath()
    ctx.ellipse(driftX - 4, driftY - 1, (10 + ((i * 7) % 8)) * (0.4 + driftDepth), 2, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  for (let x = 40; x < width; x += 88) {
    const rockX = x + ((x * 3) % 20)
    const rockY = horizon + (bottom - horizon) * 0.72
    const rockScale = 0.5 + ((x * 3) % 20) / 40
    ctx.fillStyle = '#4a5560'
    ctx.beginPath()
    ctx.moveTo(rockX - 9 * rockScale, rockY + 14)
    ctx.lineTo(rockX - 3 * rockScale, rockY + 6)
    ctx.lineTo(rockX + 6 * rockScale, rockY + 7)
    ctx.lineTo(rockX + 10 * rockScale, rockY + 14)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = 'rgba(232, 237, 242, 0.7)'
    ctx.beginPath()
    ctx.moveTo(rockX - 3 * rockScale, rockY + 6)
    ctx.lineTo(rockX + 6 * rockScale, rockY + 7)
    ctx.lineTo(rockX + 3 * rockScale, rockY + 9)
    ctx.lineTo(rockX - 1 * rockScale, rockY + 9)
    ctx.closePath()
    ctx.fill()
  }
}

function drawWater (ctx: CanvasRenderingContext2D, width: number, height: number, time: number): void {
  const waterY = height - 40
  ctx.fillStyle = '#12233a'
  ctx.fillRect(-16, waterY, width + 32, 56)
  const reflection = ctx.createLinearGradient(0, waterY, 0, height)
  reflection.addColorStop(0, 'rgba(240, 244, 255, 0.28)')
  reflection.addColorStop(1, 'rgba(240, 244, 255, 0)')
  ctx.fillStyle = reflection
  ctx.fillRect(width - 150, waterY, 64, 30)
  ctx.strokeStyle = 'rgba(160, 200, 220, 0.35)'
  ctx.lineWidth = 1
  for (let i = 0; i < 12; i++) {
    const y = waterY + 6 + i * 3
    ctx.beginPath()
    for (let x = 0; x < width; x += 24) {
      ctx.lineTo(x, y + Math.sin(x * 0.05 + time * 1.4 + i * 2) * 1.4)
    }
    ctx.stroke()
  }
}

function drawShadow (ctx: CanvasRenderingContext2D, x: number, y: number, rx: number): void {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
  ctx.beginPath()
  ctx.ellipse(x, y, rx, rx * 0.28, 0, 0, Math.PI * 2)
  ctx.fill()
}

function drawStar (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  ctx.fillStyle = fill
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 5
    const radius = i % 2 === 0 ? r : r * 0.45
    const px = x + Math.cos(angle) * radius
    const py = y + Math.sin(angle) * radius
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fill()
}

function drawRussianSoldier (ctx: CanvasRenderingContext2D, enemy: Enemy): void {
  const swing = Math.sin(enemy.anim) * 7
  const bob = Math.abs(Math.sin(enemy.anim)) * 1.5
  const winter = enemy.variant === 2
  const uniform = winter ? '#dfe6ee' : enemy.variant === 1 ? '#5d6e46' : '#4a5d3a'
  const uniformDark = winter ? '#b8c4d2' : enemy.variant === 1 ? '#47553a' : '#3a4a2e'
  drawShadow(ctx, 0, 16, 13)
  ctx.strokeStyle = winter ? '#5a6a7a' : '#2e3626'
  ctx.lineWidth = 4.5
  ctx.beginPath()
  ctx.moveTo(-2, 2 - bob)
  ctx.lineTo(-3 - swing, 16)
  ctx.moveTo(2, 2 - bob)
  ctx.lineTo(3 + swing, 16)
  ctx.stroke()
  ctx.fillStyle = winter ? '#3a4550' : '#2e3626'
  ctx.fillRect(-6 - swing, 13, 6, 3)
  ctx.fillRect(-2 + swing, 13, 6, 3)
  ctx.fillStyle = uniformDark
  ctx.fillRect(-9, -13 - bob, 18, 17)
  ctx.fillStyle = uniform
  ctx.fillRect(-9, -13 - bob, 18, 12)
  if (!winter) {
    ctx.fillStyle = 'rgba(58, 74, 46, 0.7)'
    ctx.fillRect(-9, -11 - bob, 5, 4)
    ctx.fillRect(1, -9 - bob, 6, 4)
    ctx.fillRect(-5, -6 - bob, 5, 3)
    ctx.fillStyle = 'rgba(109, 127, 82, 0.8)'
    ctx.fillRect(-4, -12 - bob, 6, 3)
    ctx.fillRect(3, -5 - bob, 5, 3)
  } else {
    ctx.fillStyle = 'rgba(168, 184, 200, 0.8)'
    ctx.fillRect(-8, -10 - bob, 6, 4)
    ctx.fillRect(2, -8 - bob, 5, 4)
  }
  ctx.fillStyle = 'rgba(232, 237, 242, 0.4)'
  ctx.fillRect(-9, -13 - bob, 18, 3)
  ctx.fillStyle = uniformDark
  ctx.fillRect(-9, -4 - bob, 18, 2)
  ctx.fillStyle = uniformDark
  ctx.fillRect(-6, -10 - bob, 7, 6)
  ctx.fillRect(2, -10 - bob, 7, 6)
  ctx.fillRect(-9, -6 - bob, 4, 4)
  drawStar(ctx, -4, -7 - bob, 4.2, '#e0685e')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(3, -11 - bob, 6, 2)
  ctx.fillStyle = '#0057b7'
  ctx.fillRect(3, -9 - bob, 6, 2)
  ctx.fillStyle = '#e0685e'
  ctx.fillRect(3, -7 - bob, 6, 2)
  ctx.fillStyle = '#8a5a3a'
  ctx.fillRect(-11, -11 - bob, 5, 11)
  drawStar(ctx, -8.5, -6 - bob, 3, '#e0685e')
  ctx.font = 'bold 5px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#e8edf2'
  ctx.fillText('RU', -4, -3 - bob)
  ctx.fillStyle = '#6b4428'
  ctx.fillRect(-11, -11 - bob, 5, 2)
  ctx.strokeStyle = winter ? '#5a6a7a' : '#2e3626'
  ctx.lineWidth = 3.5
  ctx.beginPath()
  ctx.moveTo(-6, -9 - bob)
  ctx.lineTo(-7 + swing * 0.5, -2 - bob)
  ctx.moveTo(6, -9 - bob)
  ctx.lineTo(5 + swing * 0.5, -2 - bob)
  ctx.stroke()
  ctx.fillStyle = '#e8c39a'
  ctx.beginPath()
  ctx.arc(0, -19 - bob, 6.5, 0, Math.PI * 2)
  ctx.fill()
  if (enemy.variant === 1) {
    ctx.fillStyle = '#6b4a32'
    ctx.beginPath()
    ctx.arc(0, -20 - bob, 8, Math.PI, 0)
    ctx.fill()
    ctx.fillRect(-8, -20 - bob, 16, 5)
    ctx.fillStyle = '#4a3424'
    ctx.fillRect(-8, -20 - bob, 16, 2)
  } else {
    ctx.fillStyle = '#3f4a38'
    ctx.beginPath()
    ctx.arc(0, -20 - bob, 7.5, Math.PI, 0)
    ctx.fill()
    ctx.fillRect(-7.5, -22 - bob, 15, 3)
    ctx.fillStyle = '#36422f'
    ctx.fillRect(-7.5, -20 - bob, 15, 2)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(-7.5, -22 - bob, 15, 1.4)
    ctx.fillStyle = '#0057b7'
    ctx.fillRect(-7.5, -20.6 - bob, 15, 1.4)
    ctx.fillStyle = '#e0685e'
    ctx.fillRect(-7.5, -19.2 - bob, 15, 1.4)
    drawStar(ctx, 0, -20 - bob, 3.6, '#e0685e')
  }
  ctx.save()
  ctx.translate(4, -11 - bob - enemy.recoil * 2)
  ctx.fillStyle = '#6b4a32'
  ctx.fillRect(-4, -2, 14, 3)
  ctx.fillStyle = '#3a3f45'
  ctx.fillRect(10, -2, 14, 3)
  ctx.fillStyle = '#2b2f36'
  ctx.fillRect(22, -4, 2, 6)
  ctx.fillRect(18, -1, 4, 2)
  ctx.fillStyle = '#8a5535'
  ctx.beginPath()
  ctx.moveTo(6, 1)
  ctx.quadraticCurveTo(10, 8, 14, 10)
  ctx.lineTo(16, 8)
  ctx.quadraticCurveTo(12, 4, 9, 1)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#ffd76a'
  ctx.beginPath()
  ctx.arc(27, 0, enemy.recoil > 0.4 ? 4 : 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = '#c9d4de'
  ctx.fillRect(-12, -9 - bob, 4, 9)
  ctx.fillStyle = winter ? '#e8edf2' : 'rgba(232, 237, 242, 0.55)'
  ctx.fillRect(-9, -13 - bob, 18, 2)
}

function drawEnemy (ctx: CanvasRenderingContext2D, enemy: Enemy): void {
  ctx.save()
  ctx.translate(enemy.x, enemy.y)
  if (enemy.kind === 'soldier' || enemy.kind === 'tank') {
    const s = depthScale(enemy.y, state.value.height) * 1.25
    ctx.scale(s, s)
  } else {
    ctx.scale(1.15, 1.15)
  }
  if (enemy.kind === 'soldier') {
    drawRussianSoldier(ctx, enemy)
  } else if (enemy.kind === 'helicopter') {
    drawShadow(ctx, 0, 40, 34)
    const rotorAngle = enemy.anim * 3.2
    ctx.save()
    ctx.rotate(Math.sin(enemy.anim * 0.7) * 0.03)
    ctx.globalAlpha = 0.16
    ctx.fillStyle = '#cfe3f2'
    ctx.beginPath()
    ctx.ellipse(0, -34, 62, 4, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 1
    for (const rotorY of [-34, -42]) {
      ctx.save()
      ctx.translate(0, rotorY)
      ctx.rotate(rotorAngle + (rotorY === -42 ? Math.PI / 2 : 0))
      ctx.strokeStyle = 'rgba(43, 47, 54, 0.85)'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(-60, 0)
      ctx.lineTo(60, 0)
      ctx.stroke()
      ctx.restore()
    }
    ctx.fillStyle = '#4a5d3a'
    ctx.fillRect(-38, -8, 76, 16)
    ctx.fillStyle = '#5d6e46'
    ctx.fillRect(-38, -8, 76, 5)
    ctx.fillStyle = 'rgba(232, 237, 242, 0.35)'
    ctx.fillRect(-38, -8, 76, 3)
    ctx.fillStyle = 'rgba(168, 216, 232, 0.9)'
    ctx.beginPath()
    ctx.arc(-22, -4, 8, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(-2, -4, 8, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(-24, -6, 8, Math.PI * 1.1, Math.PI * 1.7)
    ctx.arc(-4, -6, 8, Math.PI * 1.1, Math.PI * 1.7)
    ctx.stroke()
    drawStar(ctx, 14, -1, 5, '#e0685e')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(-26, -10, 10, 2)
    ctx.fillStyle = '#0057b7'
    ctx.fillRect(-26, -8, 10, 2)
    ctx.fillStyle = '#e0685e'
    ctx.fillRect(-26, -6, 10, 2)
    ctx.fillStyle = '#3a4a2e'
    ctx.fillRect(24, -12, 34, 6)
    ctx.fillRect(-52, -12, 18, 6)
    ctx.fillRect(52, -24, 4, 24)
    ctx.fillStyle = '#6b7a8a'
    ctx.fillRect(-48, -10, 12, 4)
    ctx.fillRect(38, -10, 12, 4)
    ctx.fillStyle = '#e0685e'
    ctx.beginPath()
    ctx.moveTo(-48, -10)
    ctx.lineTo(-52, -8)
    ctx.lineTo(-48, -6)
    ctx.closePath()
    ctx.moveTo(50, -10)
    ctx.lineTo(54, -8)
    ctx.lineTo(50, -6)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = 'rgba(255, 150, 80, 0.8)'
    ctx.beginPath()
    ctx.ellipse(-40, -1, 5, 2.5, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#2b2f36'
    ctx.fillRect(-4, -14, 8, 6)
    ctx.fillStyle = '#4a5d3a'
    ctx.fillRect(-46, -6, 16, 5)
    ctx.fillRect(34, -6, 16, 5)
    ctx.save()
    ctx.translate(58, -22)
    ctx.rotate(enemy.anim * 4)
    ctx.strokeStyle = '#2b2f36'
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.moveTo(-9, 0)
    ctx.lineTo(9, 0)
    ctx.stroke()
    ctx.restore()
    ctx.fillStyle = '#3a3f45'
    ctx.fillRect(-32, 12, 9, 7)
    ctx.fillRect(22, 12, 9, 7)
    ctx.strokeStyle = '#2b2f36'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(-32, 19)
    ctx.lineTo(32, 19)
    ctx.stroke()
    ctx.fillStyle = '#ffd76a'
    ctx.beginPath()
    ctx.arc(-38, 0, 3, 0, Math.PI * 2)
    ctx.arc(38, 0, 3, 0, Math.PI * 2)
    ctx.fill()
    if (Math.floor(state.value.time * 2) % 2 === 0) {
      ctx.fillStyle = '#ff6a5e'
      ctx.beginPath()
      ctx.arc(0, -16, 3.5, 0, Math.PI * 2)
      ctx.fill()
    }
    const sweep = Math.sin(state.value.time * 1.6) * 0.35
    ctx.fillStyle = 'rgba(255, 215, 106, 0.13)'
    ctx.beginPath()
    ctx.moveTo(0, 14)
    ctx.lineTo(-22 + sweep * 60, 86)
    ctx.lineTo(22 + sweep * 60, 86)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  } else if (enemy.kind === 'tank') {
    drawShadow(ctx, 0, 22, 56)
    ctx.fillStyle = '#242f1e'
    ctx.beginPath()
    ctx.roundRect(-56, 6, 112, 16, 7)
    ctx.fill()
    ctx.fillStyle = '#4d5b3a'
    for (let wheel = 0; wheel < 6; wheel++) {
      ctx.beginPath()
      ctx.arc(-44 + wheel * 18, 14, 6.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#2f3a26'
      ctx.beginPath()
      ctx.arc(-44 + wheel * 18, 14, 2.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#4d5b3a'
    }
    ctx.strokeStyle = 'rgba(232, 237, 242, 0.55)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(-52, 12)
    for (let x = -52; x <= 52; x += 8) {
      ctx.lineTo(x, 12 + ((x + enemy.anim * 10) % 12 > 6 ? 3 : -3))
    }
    ctx.stroke()
    ctx.fillStyle = '#5d6e46'
    ctx.fillRect(-44, -13, 88, 20)
    ctx.fillStyle = '#6d7f52'
    ctx.fillRect(-44, -13, 88, 5)
    ctx.fillStyle = 'rgba(232, 237, 242, 0.45)'
    ctx.fillRect(-44, -13, 88, 3)
    ctx.fillStyle = '#6b7f52'
    for (let era = 0; era < 8; era++) {
      ctx.fillRect(-40 + era * 11, -11, 8, 14)
    }
    ctx.fillStyle = '#4a5936'
    ctx.fillRect(-30, -10, 18, 12)
    ctx.fillRect(12, -10, 16, 12)
    ctx.fillRect(26, -10, 12, 12)
    drawStar(ctx, -20, -6, 4.5, '#e0685e')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(30, -11, 9, 2)
    ctx.fillStyle = '#0057b7'
    ctx.fillRect(30, -9, 9, 2)
    ctx.fillStyle = '#e0685e'
    ctx.fillRect(30, -7, 9, 2)
    ctx.fillStyle = '#4d5b3a'
    ctx.beginPath()
    ctx.arc(0, -14, 20, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#5d6e46'
    ctx.beginPath()
    ctx.arc(0, -14, 15, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#6d7f52'
    ctx.beginPath()
    ctx.arc(0, -14, 10, 0, Math.PI * 2)
    ctx.fill()
    drawStar(ctx, 10, -16, 4, '#e0685e')
    const barrelAngle = Math.atan2(state.value.player.y - enemy.y, state.value.player.x - enemy.x)
    ctx.save()
    ctx.translate(0, -14)
    ctx.rotate(barrelAngle)
    ctx.fillStyle = '#39472c'
    ctx.fillRect(12 - enemy.recoil * 6, -4, 50, 8)
    ctx.fillStyle = '#2f3a26'
    ctx.fillRect(58 - enemy.recoil * 6, -5.5, 7, 11)
    ctx.fillStyle = '#8a5535'
    ctx.fillRect(-16, -6, 10, 5)
    ctx.fillRect(6, -6, 10, 5)
    ctx.restore()
    ctx.fillStyle = '#39472c'
    ctx.fillRect(-36, -26, 2, 18)
    ctx.fillStyle = '#ffd76a'
    ctx.beginPath()
    ctx.arc(-36, -27, 2.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#39472c'
    ctx.fillRect(-48, -8, 14, 9)
    ctx.fillRect(34, -8, 14, 9)
    ctx.fillStyle = '#4a5936'
    ctx.fillRect(-48, -8, 14, 3)
    ctx.fillRect(34, -8, 14, 3)
    ctx.fillStyle = 'rgba(255, 240, 180, 0.16)'
    ctx.beginPath()
    ctx.moveTo(44, 2)
    ctx.lineTo(92, 10)
    ctx.lineTo(92, 20)
    ctx.lineTo(44, 8)
    ctx.closePath()
    ctx.moveTo(-44, 2)
    ctx.lineTo(-92, 10)
    ctx.lineTo(-92, 20)
    ctx.lineTo(-44, 8)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#ffe9a8'
    ctx.beginPath()
    ctx.arc(44, 5, 3, 0, Math.PI * 2)
    ctx.arc(-44, 5, 3, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#2f3a26'
    ctx.fillRect(-56, 20, 6, 6)
    ctx.fillRect(50, 20, 6, 6)
    ctx.fillStyle = '#3a3f45'
    ctx.beginPath()
    ctx.arc(-38, 2, 3.5, 0, Math.PI * 2)
    ctx.arc(38, 2, 3.5, 0, Math.PI * 2)
    ctx.fill()
  } else {
    drawBridge(ctx, enemy)
  }
  const fogAlpha = Math.max(0, Math.min(0.35, (0.85 - depthScale(enemy.y, state.value.height)) * 0.55))
  if (fogAlpha > 0.02) {
    ctx.fillStyle = `rgba(16, 28, 43, ${fogAlpha})`
    ctx.fillRect(-60, -70, 120, 130)
  }
  ctx.restore()
}

function drawShip (ctx: CanvasRenderingContext2D, ship: Ship): void {
  const bob = Math.sin(ship.anim) * 2
  ctx.save()
  ctx.translate(ship.x, ship.y + bob)
  ctx.scale(1.2, 1.2)
  ctx.fillStyle = 'rgba(232, 237, 242, 0.5)'
  ctx.beginPath()
  ctx.ellipse(-ship.vx * 2, 6, 34, 3.5, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#4a5560'
  ctx.beginPath()
  ctx.moveTo(-52, -6)
  ctx.lineTo(52, -6)
  ctx.lineTo(44, 6)
  ctx.lineTo(-40, 6)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#5d6e46'
  ctx.fillRect(-52, -6, 104, 3)
  ctx.fillStyle = '#e0685e'
  ctx.beginPath()
  ctx.arc(-34, -4, 4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#6d7f52'
  ctx.fillRect(-30, -22, 34, 16)
  ctx.fillStyle = '#5d6e46'
  ctx.fillRect(-30, -22, 34, 4)
  drawStar(ctx, -13, -14, 4, '#e0685e')
  ctx.fillStyle = '#7d8fa0'
  ctx.fillRect(-30, -28, 10, 6)
  drawStar(ctx, -25, -25, 2.6, '#e0685e')
  ctx.strokeStyle = '#2b2f36'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(2, -22)
  ctx.lineTo(2, -40)
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(2, -40, 12, 2.7)
  ctx.fillStyle = '#0057b7'
  ctx.fillRect(2, -37.3, 12, 2.7)
  ctx.fillStyle = '#e0685e'
  ctx.fillRect(2, -34.6, 12, 2.7)
  ctx.fillStyle = '#2b2f36'
  ctx.fillRect(12, -16, 22, 4)
  ctx.fillStyle = '#e0685e'
  ctx.fillRect(12, -16, 3, 4)
  ctx.fillStyle = '#ffd76a'
  ctx.beginPath()
  ctx.arc(36, -12, 2.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(-38, -6, 10, 2)
  ctx.fillStyle = '#0057b7'
  ctx.fillRect(-38, -4, 10, 2)
  ctx.fillStyle = '#e0685e'
  ctx.fillRect(-38, -2, 10, 2)
  ctx.restore()
}

function deckDropAt (x: number, stage: number): number {
  if (stage < 2 || x < -20 || x > 130) {
    return 0
  }
  const center = 55
  const width = stage === 2 ? 90 : 70
  const depth = stage === 2 ? 9 : 26
  const d = Math.abs(x - center)
  return d >= width ? 0 : depth * (1 - d / width)
}

function drawBridge (ctx: CanvasRenderingContext2D, enemy: Enemy): void {
  const integrity = Math.max(0, enemy.hp / enemy.maxHp)
  const stage = integrity > 0.75 ? 0 : integrity > 0.5 ? 1 : integrity > 0.25 ? 2 : 3
  const deckY = enemy.y
  ctx.fillStyle = '#12233a'
  ctx.fillRect(-180, deckY + 24, 360, 66)
  ctx.strokeStyle = 'rgba(160, 200, 220, 0.35)'
  ctx.lineWidth = 1
  for (let i = 0; i < 7; i++) {
    ctx.beginPath()
    for (let x = -170; x <= 170; x += 20) {
      ctx.lineTo(x, deckY + 32 + i * 8 + Math.sin(x * 0.05 + state.value.time * 1.5 + i) * 1.2)
    }
    ctx.stroke()
  }
  for (const pillarX of [-150, -52, 52, 150]) {
    const leaning = stage === 3 && pillarX === 52 ? 3 : 0
    ctx.fillStyle = '#5d6e46'
    ctx.fillRect(pillarX - 10 + leaning, deckY + 6, 20, 46)
    ctx.fillStyle = '#e8edf2'
    ctx.fillRect(pillarX - 10 + leaning, deckY + 6, 20, 4)
    if (stage >= 2 && pillarX === -52) {
      ctx.strokeStyle = 'rgba(40, 52, 66, 0.85)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(pillarX - 6, deckY + 10)
      ctx.lineTo(pillarX + 2, deckY + 28)
      ctx.lineTo(pillarX - 4, deckY + 44)
      ctx.stroke()
      ctx.strokeStyle = '#c97a3a'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(pillarX - 4, deckY + 30)
      ctx.lineTo(pillarX + 8, deckY + 34)
      ctx.stroke()
    }
    ctx.fillStyle = 'rgba(160, 200, 220, 0.4)'
    ctx.fillRect(pillarX - 3 + leaning, deckY + 54, 6, 10)
  }
  for (const lampX of [-150, -60, 60, 150]) {
    const lampOut = stage >= 1 && lampX === -60
    ctx.fillStyle = '#3a4550'
    ctx.fillRect(lampX - 1.5, deckY - 30, 3, 30)
    if (!lampOut) {
      ctx.fillStyle = '#ffd76a'
      ctx.beginPath()
      ctx.arc(lampX, deckY - 30, 3.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(255, 215, 106, 0.12)'
      ctx.beginPath()
      ctx.moveTo(lampX, deckY - 30)
      ctx.lineTo(lampX - 12, deckY - 6)
      ctx.lineTo(lampX + 12, deckY - 6)
      ctx.closePath()
      ctx.fill()
    }
  }
  for (const towerX of [-120, -40, 40, 120]) {
    const tall = Math.abs(towerX) === 120
    const towerTop = deckY - (tall ? 78 : 58)
    ctx.fillStyle = '#7d8fa0'
    ctx.fillRect(towerX - 7, towerTop, 14, deckY - towerTop)
    ctx.fillRect(towerX - 13, towerTop - 6, 26, 9)
    ctx.fillStyle = '#8fa0b0'
    ctx.fillRect(towerX - 7, towerTop, 4, deckY - towerTop)
    ctx.strokeStyle = 'rgba(40, 52, 66, 0.7)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(towerX - 7, deckY - 34)
    ctx.lineTo(towerX + 7, towerTop + 10)
    ctx.moveTo(towerX + 7, deckY - 34)
    ctx.lineTo(towerX - 7, towerTop + 10)
    ctx.stroke()
    ctx.fillStyle = Math.floor(state.value.time * 2) % 2 === 0 ? '#ff6a5e' : '#ffd76a'
    ctx.beginPath()
    ctx.arc(towerX, towerTop - 10, 4.5, 0, Math.PI * 2)
    ctx.fill()
    if (tall) {
      ctx.strokeStyle = 'rgba(200, 214, 226, 0.75)'
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(towerX, deckY - 82)
      ctx.quadraticCurveTo(towerX + (towerX < 0 ? 110 : -110), deckY - 34 + stage * 4, 0, deckY - 12 + (stage >= 3 ? 10 : 0))
      ctx.stroke()
      for (let hang = 0; hang < 5; hang++) {
        const hx = towerX + (towerX < 0 ? 1 : -1) * hang * 22
        const hangDrop = stage >= 3 && hang === 2 ? 14 : 0
        ctx.beginPath()
        ctx.moveTo(hx, deckY - 40 + hang * 5)
        ctx.lineTo(hx, deckY - 6 + hangDrop)
        ctx.stroke()
      }
      ctx.fillStyle = '#e0685e'
      ctx.beginPath()
      ctx.moveTo(towerX + 6, towerTop - 6)
      ctx.lineTo(towerX + 22 + Math.sin(state.value.time * 4 + towerX) * 3, towerTop - 3)
      ctx.lineTo(towerX + 6, towerTop + 1)
      ctx.closePath()
      ctx.fill()
    }
  }
  const archSag = stage >= 2 ? (stage === 2 ? 8 : 18) : 0
  ctx.strokeStyle = '#9aa7b5'
  ctx.lineWidth = 7
  ctx.beginPath()
  if (stage >= 3) {
    ctx.moveTo(-140, deckY - 6)
    ctx.quadraticCurveTo(-70, deckY - 150 + archSag, -12, deckY - 92 + archSag)
  } else {
    ctx.moveTo(-140, deckY - 6)
    ctx.quadraticCurveTo(0, deckY - 190 + archSag, 140, deckY - 6)
  }
  ctx.stroke()
  ctx.strokeStyle = '#7d8fa0'
  ctx.lineWidth = 3
  ctx.beginPath()
  if (stage >= 3) {
    ctx.moveTo(-140, deckY - 6)
    ctx.quadraticCurveTo(-70, deckY - 150 + archSag, -12, deckY - 92 + archSag)
  } else {
    ctx.moveTo(-140, deckY - 6)
    ctx.quadraticCurveTo(0, deckY - 190 + archSag, 140, deckY - 6)
  }
  ctx.stroke()
  ctx.strokeStyle = 'rgba(200, 214, 226, 0.6)'
  ctx.lineWidth = 1.2
  for (let hang = -120; hang <= 120; hang += 30) {
    if (stage >= 3 && hang < -40) {
      continue
    }
    const archY = deckY - 6 - 88 * (1 - (hang / 140) ** 2) + archSag * (1 - (hang / 140) ** 2)
    ctx.beginPath()
    ctx.moveTo(hang, archY)
    ctx.lineTo(hang, deckY - 6 + deckDropAt(hang, stage))
    ctx.stroke()
  }
  if (stage >= 1) {
    ctx.fillStyle = '#e8843a'
    ctx.beginPath()
    ctx.arc(-40, deckY - 84 + archSag, 4 + Math.sin(state.value.time * 9) * 1.6, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#ffd76a'
    ctx.beginPath()
    ctx.arc(-40, deckY - 86 + archSag, 2, 0, Math.PI * 2)
    ctx.fill()
  }
  if (stage >= 3) {
    ctx.fillStyle = '#e8843a'
    ctx.beginPath()
    ctx.arc(-12, deckY - 92 + archSag, 6 + Math.sin(state.value.time * 12) * 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(90, 90, 90, 0.6)'
    ctx.beginPath()
    ctx.arc(-12, deckY - 104 + archSag, 10, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#4a5a68'
  ctx.fillRect(-180, deckY - 13, 360, 5)
  ctx.fillStyle = '#5d6e7a'
  ctx.fillRect(-180, deckY - 13, 360, 2)
  ctx.strokeStyle = 'rgba(232, 237, 242, 0.55)'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.moveTo(-180, deckY - 11)
  ctx.lineTo(180, deckY - 11)
  ctx.moveTo(-180, deckY - 9)
  ctx.lineTo(180, deckY - 9)
  ctx.stroke()
  ctx.fillStyle = '#39434e'
  for (let x = -176; x < 176; x += 14) {
    ctx.fillRect(x, deckY - 14.5, 7, 2.5)
  }
  ctx.fillStyle = '#39434e'
  ctx.fillRect(-180, deckY - 7, 360, 3)
  ctx.beginPath()
  ctx.moveTo(-180, deckY - 4)
  for (let x = -180; x <= 180; x += 12) {
    ctx.lineTo(x, deckY - 4 + deckDropAt(x, stage))
  }
  ctx.lineTo(180, deckY + 5 + deckDropAt(180, stage))
  ctx.lineTo(-180, deckY + 5 + deckDropAt(-180, stage))
  ctx.closePath()
  ctx.fillStyle = '#6b7a8a'
  ctx.fill()
  ctx.fillStyle = '#8fa0b0'
  ctx.beginPath()
  ctx.moveTo(-180, deckY - 4)
  for (let x = -180; x <= 180; x += 12) {
    ctx.lineTo(x, deckY - 4 + deckDropAt(x, stage))
  }
  ctx.lineTo(180, deckY - 1 + deckDropAt(180, stage))
  ctx.lineTo(-180, deckY - 1 + deckDropAt(-180, stage))
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#e8edf2'
  for (let x = -170; x < 170; x += 26) {
    ctx.fillRect(x, deckY + 2 + deckDropAt(x, stage), 12, 2)
  }
  if (stage >= 1) {
    ctx.fillStyle = '#e8843a'
    ctx.beginPath()
    ctx.arc(70, deckY - 8 + deckDropAt(70, stage), 4 + Math.sin(state.value.time * 9) * 1.6, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#ffd76a'
    ctx.beginPath()
    ctx.arc(72, deckY - 10 + deckDropAt(72, stage), 2.2, 0, Math.PI * 2)
    ctx.fill()
  }
  if (stage >= 2) {
    ctx.fillStyle = '#e8843a'
    ctx.beginPath()
    ctx.arc(55, deckY - 6 + deckDropAt(55, stage), 6 + Math.sin(state.value.time * 10) * 2.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#ffd76a'
    ctx.beginPath()
    ctx.arc(55, deckY - 8 + deckDropAt(55, stage), 3, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(90, 90, 90, 0.55)'
    ctx.beginPath()
    ctx.arc(55, deckY - 18 + Math.sin(state.value.time * 2) * 2, 8, 0, Math.PI * 2)
    ctx.fill()
  }
  if (stage >= 3) {
    ctx.fillStyle = 'rgba(255, 215, 106, 0.9)'
    ctx.beginPath()
    ctx.arc(-70, deckY - 6, 4 + Math.sin(state.value.time * 11 + 2) * 1.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#e8843a'
    ctx.beginPath()
    ctx.arc(55, deckY + 10 + deckDropAt(55, stage), 8 + Math.sin(state.value.time * 12) * 2.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(90, 90, 90, 0.6)'
    ctx.beginPath()
    ctx.arc(55, deckY - 28 + Math.sin(state.value.time * 1.6) * 3, 12, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(200, 214, 226, 0.5)'
    ctx.setLineDash([4, 5])
    ctx.beginPath()
    ctx.moveTo(120, deckY - 82)
    ctx.quadraticCurveTo(70, deckY - 20, 20, deckY - 2)
    ctx.stroke()
    ctx.setLineDash([])
  }
  ctx.fillStyle = '#39434e'
  ctx.fillRect(-180, deckY - 4 + deckDropAt(-180, stage), 360, 3)
  ctx.strokeStyle = '#9aa7b5'
  ctx.lineWidth = 2
  const trussTop = deckY - 24
  const trussBottom = deckY - 5
  for (let x = -172; x < 172; x += 22) {
    const drop = deckDropAt(x, stage)
    if (stage >= 3 && x > 30 && x < 120) {
      ctx.beginPath()
      ctx.moveTo(x, trussTop + drop)
      ctx.lineTo(x + 11, trussBottom + 5 + deckDropAt(x + 11, stage))
      ctx.stroke()
      continue
    }
    if (stage >= 2 && x > 40 && x < 90) {
      ctx.beginPath()
      ctx.moveTo(x, trussTop + drop)
      ctx.lineTo(x + 11, trussBottom + 3 + deckDropAt(x + 11, stage))
      ctx.stroke()
      continue
    }
    ctx.beginPath()
    ctx.moveTo(x, trussTop + drop)
    ctx.lineTo(x + 11, trussBottom + deckDropAt(x + 11, stage))
    ctx.lineTo(x + 22, trussTop + deckDropAt(x + 22, stage))
    ctx.stroke()
  }
  ctx.strokeStyle = '#7d8fa0'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(-180, trussTop + deckDropAt(-180, stage))
  for (let x = -180; x <= 180; x += 12) {
    ctx.lineTo(x, trussTop + deckDropAt(x, stage))
  }
  ctx.stroke()
  ctx.fillStyle = '#39434e'
  ctx.fillRect(96, deckY - 12, 52, 11)
  ctx.fillStyle = '#e8edf2'
  ctx.fillRect(96, deckY - 12, 52, 2)
  ctx.fillStyle = '#c9d4de'
  ctx.font = 'bold 8px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('КРЫМСКИЙ МОСТ', 122, deckY - 4)
}

function drawPlayer (ctx: CanvasRenderingContext2D, player: GameState['player'], time: number): void {
  const walkSwing = player.moving ? Math.sin(player.walkPhase) * 7 : 0
  const bob = player.moving ? Math.abs(Math.sin(player.walkPhase)) * 1.5 : 0
  ctx.save()
  ctx.translate(player.x, player.y - bob)
  const playerScale = depthScale(player.y, state.value.height) * 1.25
  ctx.scale(playerScale, playerScale)
  ctx.globalAlpha = player.invulnerable > 0 && Math.floor(time * 12) % 2 === 0 ? 0.55 : 1
  drawShadow(ctx, 0, 17, 14)
  ctx.strokeStyle = '#2a3f66'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(-2, 2 - bob)
  ctx.lineTo(-3 - walkSwing, 17)
  ctx.moveTo(2, 2 - bob)
  ctx.lineTo(3 + walkSwing, 17)
  ctx.stroke()
  ctx.fillStyle = '#1f2937'
  ctx.fillRect(-7 - walkSwing, 14, 7, 4)
  ctx.fillRect(-3 + walkSwing, 14, 7, 4)
  ctx.fillStyle = '#2a6ab8'
  ctx.fillRect(-9, -13 - bob, 18, 17)
  ctx.fillStyle = '#0057b7'
  ctx.fillRect(-9, -13 - bob, 18, 12)
  ctx.fillStyle = 'rgba(232, 237, 242, 0.4)'
  ctx.fillRect(-9, -13 - bob, 18, 3)
  ctx.fillStyle = '#1f4a8a'
  ctx.fillRect(-9, -4 - bob, 18, 2)
  ctx.fillStyle = '#2a6ab8'
  ctx.fillRect(-6, -10 - bob, 7, 6)
  ctx.fillRect(2, -10 - bob, 7, 6)
  ctx.fillStyle = '#ffd700'
  ctx.fillRect(-9, -11 - bob, 18, 2)
  ctx.fillStyle = '#0057b7'
  ctx.fillRect(-9, -9 - bob, 18, 2)
  ctx.fillStyle = '#e8edf2'
  ctx.fillRect(0, -9 - bob, 4, 5)
  ctx.fillStyle = '#ffd700'
  ctx.fillRect(0, -9 - bob, 4, 2)
  ctx.fillRect(0, -7 - bob, 4, 2)
  ctx.fillStyle = '#0057b7'
  ctx.fillRect(3, -11 - bob, 6, 2)
  ctx.fillStyle = '#ffd700'
  ctx.fillRect(3, -9 - bob, 6, 2)
  ctx.fillStyle = '#8a5535'
  ctx.fillRect(-11, -11 - bob, 5, 11)
  ctx.fillStyle = '#6b4428'
  ctx.fillRect(-11, -11 - bob, 5, 2)
  ctx.strokeStyle = '#2a3f66'
  ctx.lineWidth = 3.5
  ctx.beginPath()
  ctx.moveTo(-6, -9 - bob)
  ctx.lineTo(-7 + walkSwing * 0.5, -2 - bob)
  ctx.moveTo(6, -9 - bob)
  ctx.lineTo(5 + walkSwing * 0.5, -2 - bob)
  ctx.stroke()
  ctx.fillStyle = '#e8c39a'
  ctx.beginPath()
  ctx.arc(0, -19 - bob, 6.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#0057b7'
  ctx.beginPath()
  ctx.arc(0, -20 - bob, 7.5, Math.PI, 0)
  ctx.fill()
  ctx.fillRect(-7.5, -22 - bob, 15, 3)
  ctx.fillStyle = '#ffd700'
  ctx.fillRect(-7.5, -22 - bob, 15, 1.6)
  ctx.fillStyle = '#0057b7'
  ctx.fillRect(-7.5, -20.4 - bob, 15, 1.6)
  ctx.fillStyle = '#ffd700'
  ctx.beginPath()
  ctx.moveTo(-1.5, -20 - bob)
  ctx.lineTo(1.5, -20 - bob)
  ctx.lineTo(0, -16.5 - bob)
  ctx.closePath()
  ctx.fill()
  ctx.save()
  ctx.translate(4, -11 - bob - player.muzzleFlash * 20)
  ctx.fillStyle = '#6b4a32'
  ctx.fillRect(-4, -2, 14, 3)
  ctx.fillStyle = '#1f2937'
  ctx.fillRect(10, -2, 14, 3)
  ctx.fillStyle = '#394b5c'
  ctx.fillRect(22, -4, 2.5, 7)
  ctx.fillStyle = '#8a5535'
  ctx.beginPath()
  ctx.moveTo(6, 1)
  ctx.quadraticCurveTo(10, 9, 14, 11)
  ctx.lineTo(16, 9)
  ctx.quadraticCurveTo(12, 4, 9, 1)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#ffd700'
  ctx.fillRect(12, -1, 3, 3)
  ctx.fillStyle = '#2b2f36'
  ctx.fillRect(14, 3, 2, 7)
  ctx.fillRect(20, 3, 2, 7)
  ctx.fillStyle = '#ffd76a'
  ctx.beginPath()
  ctx.arc(27, 0, player.muzzleFlash > 0 ? 4.5 : 2, 0, Math.PI * 2)
  ctx.fill()
  if (player.muzzleFlash > 0) {
    ctx.fillStyle = 'rgba(255, 215, 106, 0.35)'
    ctx.beginPath()
    ctx.arc(30, 0, 9, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
  ctx.fillStyle = '#c9d4de'
  ctx.fillRect(-12, -9 - bob, 4, 9)
  ctx.fillStyle = '#e8edf2'
  ctx.fillRect(-9, -13 - bob, 18, 2)
  ctx.restore()
}

function loop (time: number): void {
  raf = requestAnimationFrame(loop)
  const wrapWidth = wrapRef.value?.clientWidth ?? 0
  if (wrapWidth > 100 && Math.abs(wrapWidth - state.value.width) > 1) {
    resizeCanvas()
  }
  const dt = Math.min(0.05, lastTime ? (time - lastTime) / 1000 : 0)
  lastTime = time
  if (started.value && !paused.value && !ended.value) {
    const previousLives = state.value.lives
    const previousScore = state.value.score
    update(state.value, { keys, mouse, firing }, dt)
    if (state.value.score > previousScore) {
      playHit()
    }
    if (firing.value && state.value.player.muzzleFlash > 0) {
      playShoot()
    }
    if (state.value.lives < previousLives) {
      playHurt()
    }
    if (state.value.phase !== lastPhase) {
      lastPhase = state.value.phase
      if (state.value.phase === 'won') {
        playWin()
      } else if (state.value.phase === 'lost') {
        playLose()
      } else {
        playExplosion()
        playBossAlarm()
        phaseBanner.value = t(`game.${state.value.phase}`)
        setTimeout(() => { phaseBanner.value = '' }, 2200)
      }
    }
    if (state.value.phase === 'won' && !unlocked) {
      unlocked = true
      void appearanceStore.unlockNewYear().then(() => appearanceStore.applyRuntimeAppearance($q.dark))
    }
  }
  for (const flake of snow) {
    flake.y += flake.v * 60 * dt
    if (flake.y > state.value.height) {
      flake.y = -4
      flake.x = Math.random() * state.value.width
    }
  }
  draw()
}

function startGame (): void {
  resetGame(state.value)
  lastPhase = 'soldiers'
  phaseBanner.value = ''
  unlocked = appearanceStore.newYearUnlocked
  started.value = true
  paused.value = false
  firing = false
  keys.clear()
}

function close (): void {
  visible.value = false
}

function onKeyDown (event: KeyboardEvent): void {
  const key = event.key.toLowerCase()
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
    keys.add(key)
    event.preventDefault()
  }
  if (key === ' ') {
    paused.value = !paused.value
  }
}

function onKeyUp (event: KeyboardEvent): void {
  keys.delete(event.key.toLowerCase())
}

function onMouseMove (event: MouseEvent): void {
  const canvas = canvasRef.value
  if (!canvas) {
    return
  }
  const rect = canvas.getBoundingClientRect()
  mouse.x = event.clientX - rect.left
  mouse.y = event.clientY - rect.top
}

function onMouseDown (): void {
  firing = true
}

function onMouseUp (): void {
  firing = false
}

function onVisibility (): void {
  if (document.hidden && started.value && !ended.value) {
    paused.value = true
  }
}

watch(visible, async (isVisible) => {
  ;(window as unknown as { __cyberowlGame?: GameState }).__cyberowlGame = state.value
  if (isVisible) {
    await nextTick()
    resizeCanvas()
    snow.length = 0
    for (let i = 0; i < 90; i++) {
      snow.push({ x: Math.random() * state.value.width, y: Math.random() * state.value.height, r: 1 + Math.random() * 2, v: 0.4 + Math.random() * 0.9 })
    }
    lastTime = 0
    requestAnimationFrame(resizeCanvas)
    setTimeout(resizeCanvas, 350)
    raf = requestAnimationFrame(loop)
    window.addEventListener('resize', resizeCanvas)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    document.addEventListener('visibilitychange', onVisibility)
    canvasRef.value?.addEventListener('mousemove', onMouseMove)
    canvasRef.value?.addEventListener('mousedown', onMouseDown)
    canvasRef.value?.addEventListener('mouseup', onMouseUp)
    canvasRef.value?.addEventListener('mouseleave', onMouseUp)
  } else {
    cancelAnimationFrame(raf)
    window.removeEventListener('resize', resizeCanvas)
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    document.removeEventListener('visibilitychange', onVisibility)
    canvasRef.value?.removeEventListener('mousemove', onMouseMove)
    canvasRef.value?.removeEventListener('mousedown', onMouseDown)
    canvasRef.value?.removeEventListener('mouseup', onMouseUp)
    canvasRef.value?.removeEventListener('mouseleave', onMouseUp)
    keys.clear()
    firing = false
    started.value = false
    paused.value = false
  }
})

onUnmounted(() => {
  cancelAnimationFrame(raf)
  window.removeEventListener('resize', resizeCanvas)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<style scoped>
.game-card {
  background: var(--app-panel-bg);
}

.game-header {
  border-bottom: 1px solid var(--app-panel-border);
}

.game-hud {
  padding-top: 8px;
  flex-wrap: wrap;
  font-size: 13px;
}

.game-canvas-wrap {
  position: relative;
  height: calc(100dvh - 130px);
  min-height: 320px;
  margin: 12px;
  border: 1px solid var(--app-panel-border);
  border-radius: var(--app-radius);
  overflow: hidden;
  background: #0d1622;
}

.game-canvas {
  display: block;
  cursor: crosshair;
  touch-action: none;
}

.phase-banner {
  position: absolute;
  top: 18px;
  left: 0;
  right: 0;
  z-index: 3;
  text-align: center;
  font-size: clamp(20px, 3.5cqi, 34px);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #ffd76a;
  text-shadow: 0 2px 14px rgba(0, 0, 0, 0.8);
  pointer-events: none;
}

.game-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(10, 16, 24, 0.72);
  color: #e8eef5;
  padding: 16px;
}

.boss-hp {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.hud-progress {
  display: inline-flex;
  align-items: center;
}

.boss-segments {
  display: inline-flex;
  gap: 2px;
}

.boss-segments span {
  width: 9px;
  height: 12px;
  border-radius: 2px;
  background: var(--app-panel-border);
}

.boss-segments .boss-segment--filled {
  background: var(--app-danger);
}

.hero-flag {
  display: inline-block;
  width: 18px;
  height: 12px;
  border-radius: 2px;
  border: 1px solid rgba(0, 0, 0, 0.35);
  background: linear-gradient(180deg, #0057b7 0 50%, #ffd700 50% 100%);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35);
}
</style>
