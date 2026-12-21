import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Intensity } from '../db'
import { newLog } from '../lib/cardio'
import { currentMax, fmtZone, maxChange, plausibleMax, validSetting, zoneRange, type HeartRateLog } from '../lib/heartRate'

const LEVELS: Intensity[] = [1, 2, 3, 4, 5]
const T = 1_000_000
const log = (id: string, maxHeartRate: number | null, loggedAt?: number): HeartRateLog => ({
  id,
  name: `Sesión ${id}`,
  startedAt: (loggedAt ?? T) - 1800_000,
  maxHeartRate,
  ...(loggedAt !== undefined && { loggedAt }),
})

describe('heart rate zones', () => {
  it('are 50–60 % of the maximum for Suave up to 90–100 % for Máximo, rounded as they read', () => {
    expect(LEVELS.map((l) => fmtZone(zoneRange(185, l)))).toEqual(['93–111', '111–130', '130–148', '148–167', '167–185'])
    expect(LEVELS.map((l) => fmtZone(zoneRange(190, l)))).toEqual(['95–114', '114–133', '133–152', '152–171', '171–190'])
    // 185 × 0,7 is 129,5: 130, not the 129 of 129,4999… in floating point.
    expect(zoneRange(185, 3)[0]).toBe(130)
  })

  it('a maximum has to be whole beats per minute, from 100 to 230', () => {
    expect([99, 100, 230, 231, 187.5, null, undefined, NaN].map(plausibleMax)).toEqual([false, true, true, false, false, false, false, false])
    expect(validSetting({ bpm: 185, setAt: T })).toEqual({ bpm: 185, setAt: T })
    expect([null, undefined, 'x', { bpm: 185 }, { bpm: 20, setAt: T }, { bpm: 185, setAt: 'ayer' }].map(validSetting)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ])
  })
})

describe('the maximum heart rate', () => {
  const set = { bpm: 185, setAt: T }

  it('is none until it is set by hand', () => {
    expect(currentMax(null, [log('a', 200, T + 1)])).toBeNull()
    expect(currentMax(set, [])).toEqual({ bpm: 185, from: null })
  })

  it('goes up with the highest «Pulsaciones máximas» logged since it was set, the first one that got there', () => {
    const logs = [
      log('before', 200, T - 1), // logged before it was set
      log('old', 210), // logged before there was a maximum at all
      log('lower', 180, T + 1),
      log('second', 190, T + 3),
      log('first', 190, T + 2),
      log('glitch', 240, T + 4), // not a real heart rate
      log('none', null, T + 5),
    ]
    expect(currentMax(set, logs)).toEqual({ bpm: 190, from: { id: 'first', name: 'Sesión first', startedAt: T + 2 - 1800_000 } })
    // Setting it by hand again starts over from there.
    expect(currentMax({ bpm: 186, setAt: T + 10 }, logs)).toEqual({ bpm: 186, from: null })
  })

  it('saving a session says how it changes it: up with a new log, back down fixing or with an old one never', () => {
    const logs = [log('a', 190, T + 1), log('old', 170)]
    // A new session that went higher, or not.
    expect(maxChange(set, logs, log('new', 192, T + 2))).toEqual([190, 192])
    expect(maxChange(set, logs, log('new', 185, T + 2))).toBeNull()
    expect(maxChange(set, logs, log('new', 240, T + 2))).toBeNull()
    // Fixing the session that raised it brings it back down; one logged before it was set doesn't count.
    expect(maxChange(set, logs, log('a', 187, T + 1))).toEqual([190, 187])
    expect(maxChange(set, logs, log('a', null, T + 1))).toEqual([190, 185])
    expect(maxChange(set, logs, log('old', 200))).toBeNull()
    expect(maxChange(null, logs, log('new', 200, T + 2))).toBeNull()
  })

  it('goes into «¿Qué tal ha ido?» by default', () => {
    expect(newLog(null, T, 28, 185).maxHeartRate).toBe(185)
    expect(newLog(null, T, 28).maxHeartRate).toBeNull()
  })
})

describe('the maximum set by hand', () => {
  /** The modules with a fresh storage, as when the app opens. */
  async function load(storage: Map<string, string>) {
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    })
    vi.resetModules()
    return { heartRate: await import('../lib/heartRate'), backup: await import('../lib/backup') }
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is kept on the device, and anything else there is no maximum', async () => {
    const storage = new Map<string, string>()
    let { heartRate } = await load(storage)
    expect(heartRate.getMaxHeartRateSetting()).toBeNull()
    heartRate.setMaxHeartRate({ bpm: 185, setAt: T })
    ;({ heartRate } = await load(storage))
    expect(heartRate.getMaxHeartRateSetting()).toEqual({ bpm: 185, setAt: T })

    storage.set('strong2.maxHeartRate', '{"bpm":20,"setAt":1}')
    ;({ heartRate } = await load(storage))
    expect(heartRate.getMaxHeartRateSetting()).toBeNull()
  })

  it('goes in the full backup, and a backup without one leaves the one of the device', async () => {
    const storage = new Map<string, string>()
    const { heartRate, backup } = await load(storage)
    const empty = await backup.createBackup()
    expect(empty).not.toHaveProperty('maxHeartRate')

    heartRate.setMaxHeartRate({ bpm: 185, setAt: T })
    const copy = await backup.createBackup()
    expect(copy.maxHeartRate).toEqual({ bpm: 185, setAt: T })

    heartRate.setMaxHeartRate({ bpm: 192, setAt: T + 5 })
    await backup.restoreBackup(JSON.stringify(copy))
    expect(heartRate.getMaxHeartRateSetting()).toEqual({ bpm: 185, setAt: T })

    heartRate.setMaxHeartRate({ bpm: 192, setAt: T + 5 })
    await backup.restoreBackup(JSON.stringify(empty))
    expect(heartRate.getMaxHeartRateSetting()).toEqual({ bpm: 192, setAt: T + 5 })
  })
})
