import { describe, it, expect } from 'vitest'
import enUS from './en-US'
import uaUA from './ua-UA'
import deDE from './de-DE'

type AnyMessages = Record<string, unknown>

function flatten (obj: AnyMessages, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value !== null && typeof value === 'object') {
      Object.assign(out, flatten(value as AnyMessages, path))
    } else {
      out[path] = value
    }
  }
  return out
}

const locales = {
  'en-US': flatten(enUS as AnyMessages),
  'ua-UA': flatten(uaUA as AnyMessages),
  'de-DE': flatten(deDE as AnyMessages)
}

describe('i18n locales', () => {
  it('all locales expose exactly the same keys as en-US', () => {
    const baseKeys = Object.keys(locales['en-US']).sort()
    for (const name of ['ua-UA', 'de-DE'] as const) {
      expect(Object.keys(locales[name]).sort(), name).toEqual(baseKeys)
    }
  })

  it('no leaf value is empty or whitespace (itaySubtitle is intentionally empty)', () => {
    for (const [name, flat] of Object.entries(locales)) {
      for (const [key, value] of Object.entries(flat)) {
        if (key === 'developers.itaySubtitle') {
          continue
        }
        expect(value, `${name}: ${key}`).toBeTypeOf('string')
        expect((value as string).trim(), `${name}: ${key}`).not.toBe('')
      }
    }
  })

  it('no locale still uses the raw English placeholder of a key name', () => {
    for (const [name, flat] of Object.entries(locales)) {
      for (const [key, value] of Object.entries(flat)) {
        expect(value, `${name}: ${key}`).not.toBe(key)
      }
    }
  })
})
