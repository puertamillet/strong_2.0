import { useLiveQuery } from 'dexie-react-hooks'
import { useSyncExternalStore } from 'react'
import { db, type CardioLog, type Intensity } from '../db'
import { askWholeNumber, notify } from './dialog'

/**
 * Heart rate zones: how fast the heart should beat in each step of a cardio session.
 *
 * Each intensity is a zone, a share of the maximum heart rate (la FCmáx): Suave is zone 1, 50–60 %
 * of it, up to Máximo, zone 5, 90–100 %. The maximum is set by hand (in Ajustes, or where the guided
 * mode asks for it), and a session logged afterwards with higher «Pulsaciones máximas» raises it, and
 * every zone with it. It is worked out from the logs each time, so fixing that figure or deleting the
 * session brings it back down; setting it by hand again starts over from the new figure.
 */

/** Each intensity's zone, as a share of the maximum, in %. */
export const ZONES: Record<Intensity, { from: number; to: number }> = {
  1: { from: 50, to: 60 },
  2: { from: 60, to: 70 },
  3: { from: 70, to: 80 },
  4: { from: 80, to: 90 },
  5: { from: 90, to: 100 },
}

/** What a maximum heart rate can be, in beats per minute: anything else is a typo or the watch going wrong. */
export const MAX_HR_LIMITS = { min: 100, max: 230 } as const

export function plausibleMax(bpm: number | null | undefined): bpm is number {
  return typeof bpm === 'number' && Number.isInteger(bpm) && bpm >= MAX_HR_LIMITS.min && bpm <= MAX_HR_LIMITS.max
}

/** A zone's lowest and highest beats per minute for a maximum: Muy fuerte, with 185, is 148–167. */
export function zoneRange(max: number, level: Intensity): [number, number] {
  const { from, to } = ZONES[level]
  // Multiplied before dividing, so 129,5 rounds up as it reads (185 × 0,7 in floating point is 129,4999…).
  return [Math.round((max * from) / 100), Math.round((max * to) / 100)]
}

/** "148–167" */
export function fmtZone([low, high]: readonly [number, number]): string {
  return `${low}–${high}`
}

// The maximum set by hand: a setting of this device, also in the full backup (lib/backup).

/** The maximum set by hand, and when: sessions logged from then on can raise it. */
export interface MaxHeartRateSetting {
  bpm: number
  setAt: number
}

const KEY = 'strong2.maxHeartRate'
const listeners = new Set<() => void>()
let setting = load()

function load(): MaxHeartRateSetting | null {
  try {
    return validSetting(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return null
  }
}

/** The setting in what was read from storage or from a backup, or null if there is none there. */
export function validSetting(x: unknown): MaxHeartRateSetting | null {
  const s = x as Partial<MaxHeartRateSetting> | null | undefined
  return s && plausibleMax(s.bpm) && typeof s.setAt === 'number' && Number.isFinite(s.setAt) ? { bpm: s.bpm, setAt: s.setAt } : null
}

export function getMaxHeartRateSetting(): MaxHeartRateSetting | null {
  return setting
}

/** Sets the maximum by hand (null: none). Only the sessions logged from `setAt` on can raise it. */
export function setMaxHeartRate(next: MaxHeartRateSetting | null): void {
  setting = next
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    // Storage unavailable: the setting lasts until the app closes.
  }
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useMaxHeartRateSetting(): MaxHeartRateSetting | null {
  return useSyncExternalStore(subscribe, () => setting)
}

// The maximum now: the one set by hand, or higher if a session logged since went higher.

/** The maximum now, and the session that raised it above the one set by hand, if one did. */
export interface MaxHeartRate {
  bpm: number
  from: Pick<CardioLog, 'id' | 'name' | 'startedAt'> | null
}

export type HeartRateLog = Pick<CardioLog, 'id' | 'name' | 'startedAt' | 'maxHeartRate' | 'loggedAt'>

/**
 * The maximum heart rate: the one set by hand or, if higher, the highest «Pulsaciones máximas» of a
 * session logged since (the first one that reached it). Null while none has been set by hand.
 */
export function currentMax(set: MaxHeartRateSetting | null, logs: readonly HeartRateLog[]): MaxHeartRate | null {
  if (!set) return null
  const since = logs
    .filter((l): l is HeartRateLog & { loggedAt: number } => l.loggedAt !== undefined && l.loggedAt >= set.setAt)
    .sort((a, b) => a.loggedAt - b.loggedAt)
  let max: MaxHeartRate = { bpm: set.bpm, from: null }
  for (const log of since) {
    if (plausibleMax(log.maxHeartRate) && log.maxHeartRate > max.bpm) {
      max = { bpm: log.maxHeartRate, from: { id: log.id, name: log.name, startedAt: log.startedAt } }
    }
  }
  return max
}

/**
 * What saving `log` (new, or one of `logs` edited) does to the maximum: [before, after] in beats per
 * minute if it changes it, else null.
 */
export function maxChange(set: MaxHeartRateSetting | null, logs: readonly HeartRateLog[], log: HeartRateLog): [number, number] | null {
  const before = currentMax(set, logs)
  const after = currentMax(set, [...logs.filter((l) => l.id !== log.id), log])
  return before && after && before.bpm !== after.bpm ? [before.bpm, after.bpm] : null
}

/** Every cardio log, for the maximum (see currentMax); undefined while they load. */
export function useHeartRateLogs(): CardioLog[] | undefined {
  return useLiveQuery(() => db.cardioLogs.toArray(), [])
}

/** The maximum heart rate now (see currentMax), read from the database. */
export async function maxHeartRateNow(): Promise<MaxHeartRate | null> {
  return setting ? currentMax(setting, await db.cardioLogs.toArray()) : null
}

/** The maximum heart rate now (see currentMax): undefined while the logs load, null if none is set. */
export function useMaxHeartRate(): MaxHeartRate | null | undefined {
  const set = useMaxHeartRateSetting()
  const logs = useHeartRateLogs()
  if (!set) return null
  return logs === undefined ? undefined : currentMax(set, logs)
}

/** Asks for the maximum and sets it by hand. Resolves to whether it was set. */
export async function askMaxHeartRate(current: number | null): Promise<boolean> {
  const bpm = await askWholeNumber('Tu máximo de pulsaciones', {
    message:
      'Lo más alto a lo que te sube el pulso: con él se calcula a qué pulsaciones ir en cada paso. Si no lo sabes, se estima con tu edad: 208 − 0,7 × edad.',
    initial: current,
    placeholder: 'Pulsaciones por minuto',
  })
  if (bpm === null) return false
  if (!plausibleMax(bpm)) {
    await notify('Ese máximo no vale', `Pon las pulsaciones por minuto, un número de ${MAX_HR_LIMITS.min} a ${MAX_HR_LIMITS.max}.`)
    return false
  }
  setMaxHeartRate({ bpm, setAt: Date.now() })
  return true
}
