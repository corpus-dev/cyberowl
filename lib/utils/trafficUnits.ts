const SI_MULTIPLIERS: Record<string, number> = {
  '': 1,
  k: 1000,
  m: 1000 ** 2,
  g: 1000 ** 3,
  t: 1000 ** 4,
  p: 1000 ** 5,
  e: 1000 ** 6
}

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_PATTERN = /\u001b\[[0-9;]*m/g

function normalizeUnitPrefix (rawUnit: string): string {
  const normalized = rawUnit.toLocaleLowerCase()
  if (normalized === '' || normalized === 'b' || normalized === 'bit') {
    return ''
  }

  const prefix = normalized[0] ?? ''
  return prefix in SI_MULTIPLIERS ? prefix : ''
}

function isBitUnit (rawUnit: string): boolean {
  const normalized = rawUnit.toLocaleLowerCase()
  if (normalized === '') {
    return false
  }

  return normalized.includes('bit')
}

type Locale = 'en-US' | 'ua-UA' | 'de-DE'

const BYTE_BASE_UNIT: Record<Locale, string> = {
  'en-US': 'B',
  'ua-UA': '\u0411',
  'de-DE': 'B'
}

const BYTE_UNITS: Record<Locale, string[]> = {
  'en-US': ['kB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'],
  'ua-UA': ['\u043a\u0411', '\u041c\u0411', '\u0413\u0411', '\u0422\u0411', '\u041f\u0411', '\u0415\u0411', '\u0417\u0411', '\u0419\u0411'],
  'de-DE': ['kB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB']
}

const BIT_BASE_UNIT: Record<Locale, string> = {
  'en-US': 'b/s',
  'ua-UA': '\u0431/\u0441',
  'de-DE': 'bit/s'
}

const BIT_UNITS: Record<Locale, string[]> = {
  'en-US': ['kb/s', 'Mb/s', 'Gb/s', 'Tb/s', 'Pb/s', 'Eb/s', 'Zb/s', 'Yb/s'],
  'ua-UA': ['\u043a\u0431/\u0441', '\u041c\u0431/\u0441', '\u0413\u0431/\u0441', '\u0422\u0431/\u0441', '\u041f\u0431/\u0441', '\u0415\u0431/\u0441', '\u0417\u0431/\u0441', '\u0419\u0431/\u0441'],
  'de-DE': ['kbit/s', 'Mbit/s', 'Gbit/s', 'Tbit/s', 'Pbit/s', 'Ebit/s', 'Zbit/s', 'Ybit/s']
}

function resolveLocale (locale: string): Locale {
  return locale === 'ua-UA' || locale === 'de-DE' ? locale : 'en-US'
}

function formatHumanValue (value: number, dp: number, locale: string, baseUnit: Record<Locale, string>, units: Record<Locale, string[]>): string {
  const resolvedLocale = resolveLocale(locale)

  if (!Number.isFinite(value)) {
    return '0 ' + baseUnit[resolvedLocale]
  }

  const thresh = 1000
  if (Math.abs(value) < thresh) {
    return value + ' ' + baseUnit[resolvedLocale]
  }

  const unitList = units[resolvedLocale]
  let scaled = value
  let u = -1
  const r = 10 ** dp

  do {
    scaled /= thresh
    ++u
  } while (
    Math.round(Math.abs(scaled) * r) / r >= thresh &&
    u < unitList.length - 1
  )

  return scaled.toFixed(dp) + ' ' + unitList[u]
}

export function humanBytesString (bytes: number, dp = 1, locale = 'en-US'): string {
  return formatHumanValue(bytes, dp, locale, BYTE_BASE_UNIT, BYTE_UNITS)
}

export function humanBitsString (bits: number, dp = 1, locale = 'en-US'): string {
  return formatHumanValue(bits, dp, locale, BIT_BASE_UNIT, BIT_UNITS)
}

export function isSameDay (ts1: number, ts2: number): boolean {
  const d1 = new Date(ts1)
  const d2 = new Date(ts2)
  return d1.getFullYear() === d2.getFullYear() &&
    d1.getMonth() === d2.getMonth() &&
    d1.getDate() === d2.getDate()
}

export function formatUptime (startTime: number): string {
  const diff = Math.max(0, Date.now() - startTime)
  const totalSeconds = Math.floor(diff / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function parseTrafficValue (value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0
  }
  if (typeof value === 'string' && value.trim() !== '') {
    return convertTrafficValueToBytes(value)
  }
  return 0
}

export function convertTrafficValueToBytes (value: string, asBitrate = false): number {
  const normalizedValue = value
    .replace(ANSI_ESCAPE_PATTERN, '')
    .replace(',', '.')
    .trim()
    .toLocaleLowerCase()

  // Plain number, possibly in scientific notation (e.g. '1.769e+17' from the
  // leaderboard API) — the 'e' is the exponent, not the exa prefix.
  if (/^-?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(normalizedValue)) {
    const plain = Number(normalizedValue)
    return Number.isFinite(plain) ? plain : 0
  }

  const match = normalizedValue.match(/([0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)\s*([kmgtpe]?)(i)?(bit|b|byte|bytes)?(?:\/s|ps)?/)
  if (!match) {
    return 0
  }

  const numericPart = Number(match[1])
  if (!Number.isFinite(numericPart)) {
    return 0
  }

  const unitPrefix = normalizeUnitPrefix(match[2] ?? '')
  const unitSuffix = match[4] ?? ''
  // KiB/MiB/... are binary (1024-based); kB/MB/... are decimal SI (1000-based).
  const exponent: Record<string, number> = { '': 0, k: 1, m: 2, g: 3, t: 4, p: 5, e: 6 }
  const multiplier = (exponent[unitPrefix] ?? 0) === 0
    ? 1
    : (match[3] === 'i' ? 1024 : 1000) ** (exponent[unitPrefix] ?? 0)

  if (isBitUnit(unitSuffix)) {
    return numericPart * multiplier / 8
  }

  if (asBitrate && unitSuffix === 'b') {
    return numericPart * multiplier / 8
  }

  return numericPart * multiplier
}
