import { describe, it, expect } from 'vitest'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { isValidVersionTag, hashFileSha256 } from './module'

describe('isValidVersionTag', () => {
  it('accepts typical release tags', () => {
    expect(isValidVersionTag('v1.0.5')).toBe(true)
    expect(isValidVersionTag('1.2.3')).toBe(true)
    expect(isValidVersionTag('2024.01.01')).toBe(true)
    expect(isValidVersionTag('v1.0.5-beta.1')).toBe(true)
  })

  it('rejects path traversal and empty values', () => {
    expect(isValidVersionTag('')).toBe(false)
    expect(isValidVersionTag('../evil')).toBe(false)
    expect(isValidVersionTag('a/b')).toBe(false)
    expect(isValidVersionTag('a\\b')).toBe(false)
    expect(isValidVersionTag('..')).toBe(false)
    expect(isValidVersionTag('v1..2')).toBe(false)
    expect(isValidVersionTag('.hidden')).toBe(false)
    expect(isValidVersionTag(' v1.0.0')).toBe(false)
  })
})

describe('hashFileSha256', () => {
  it('computes the SHA-256 hex digest of file contents', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cyberowl-hash-'))
    const file = path.join(dir, 'sample.bin')
    await fs.promises.writeFile(file, 'known content')

    const expected = crypto.createHash('sha256').update('known content').digest('hex')
    await expect(hashFileSha256(file)).resolves.toBe(expected)
    await expect(hashFileSha256(path.join(dir, 'missing.bin'))).rejects.toThrow()
  })
})
