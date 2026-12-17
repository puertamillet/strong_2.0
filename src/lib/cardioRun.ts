import { useEffect, useSyncExternalStore } from 'react'
import type { CardioBlock, CardioSession } from '../db'
import { stepAt, totalSeconds, unroll } from './cardio'
import { primeAudio, releaseAudio, signalStep } from './sound'

/**
 * The cardio session under way, followed step by step: a clock that runs through the plan, can be
 * paused, and jump to the next or the previous step. Like the rest timer, it is kept as times, so
 * it stays right with the app in the background or after a reload; and it is kept in localStorage,
 * not in the database: it only goes there once it is logged (lib/cardio).
 */
export interface CardioRun {
  sessionId: string
  name: string
  machine?: string
  note?: string
  /** The plan as it was when it started (editing the session meanwhile doesn't change it). */
  blocks: CardioBlock[]
  startedAt: number
  /** Seconds into the plan at `since`; while paused, where it is. */
  at: number
  /** When the clock last started running (ms since 1970); null while paused or over. */
  since: number | null
  /** Time running before `since`, in ms: the time actually done, without the pauses. */
  activeMs: number
}

/** Seconds into the plan at `now`, up to its end. */
export function planTime(run: CardioRun, now: number): number {
  const at = run.since === null ? run.at : run.at + (now - run.since) / 1000
  return Math.min(totalSeconds(run.blocks), Math.max(0, at))
}

/** Time done at `now`, in ms, without the pauses (nor the time after the plan ran out). */
export function activeTime(run: CardioRun, now: number): number {
  if (run.since === null) return run.activeMs
  const end = run.since + (totalSeconds(run.blocks) - run.at) * 1000
  return run.activeMs + Math.max(0, Math.min(now, end) - run.since)
}

/** The plan is done: the last step is over, or it was skipped. */
export function isOver(run: CardioRun, now: number): boolean {
  return planTime(run, now) >= totalSeconds(run.blocks)
}

type Plan = Pick<CardioSession, 'id' | 'name' | 'machine' | 'note' | 'blocks'>

export function startRun(session: Plan, now: number): CardioRun {
  const run: CardioRun = { sessionId: session.id, name: session.name, blocks: session.blocks, startedAt: now, at: 0, since: now, activeMs: 0 }
  if (session.machine) run.machine = session.machine
  if (session.note) run.note = session.note
  return run
}

/** Stopped where it is. */
export function pausedRun(run: CardioRun, now: number): CardioRun {
  if (run.since === null) return run
  return { ...run, at: planTime(run, now), since: null, activeMs: activeTime(run, now) }
}

/** Running again from where it was (not once over). */
export function resumedRun(run: CardioRun, now: number): CardioRun {
  if (run.since !== null || isOver(run, now)) return run
  return { ...run, since: now }
}

/** At `at` seconds into the plan, running if it was; at the end, it stops. */
export function movedRun(run: CardioRun, at: number, now: number): CardioRun {
  const total = totalSeconds(run.blocks)
  const to = Math.min(total, Math.max(0, at))
  const activeMs = activeTime(run, now)
  return { ...run, at: to, activeMs, since: run.since !== null && to < total ? now : null }
}

/** The next step (or the end, from the last one). */
export function nextStep(run: CardioRun, now: number): CardioRun {
  const steps = unroll(run.blocks)
  const i = stepAt(steps, planTime(run, now))
  return movedRun(run, i + 1 < steps.length ? steps[i + 1].start : totalSeconds(run.blocks), now)
}

/** The start of the step before (of the first one, on the first one). Once over, the last step. */
export function previousStep(run: CardioRun, now: number): CardioRun {
  const steps = unroll(run.blocks)
  if (isOver(run, now)) return movedRun(run, steps[steps.length - 1]?.start ?? 0, now)
  const i = stepAt(steps, planTime(run, now))
  return movedRun(run, steps[Math.max(0, i - 1)]?.start ?? 0, now)
}

/** The plan ran out while running: it stops at its end, counting the time done up to there. */
export function endedRun(run: CardioRun, now: number): CardioRun {
  if (run.since === null) return run
  return { ...run, at: totalSeconds(run.blocks), since: null, activeMs: activeTime(run, now) }
}

const KEY = 'strong2.cardioRun'
const SOUND_KEY = 'strong2.cardioSound'
const listeners = new Set<() => void>()
let state: CardioRun | null = load()
let sound = loadSound()

function load(): CardioRun | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as CardioRun) : null
  } catch {
    return null
  }
}

function loadSound(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off'
  } catch {
    return true
  }
}

function set(next: CardioRun | null) {
  state = next
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    // Storage unavailable: the session goes on in memory.
  }
  listeners.forEach((l) => l())
}

/** The ping and a vibration when the step changes; with the sound off, only the vibration. */
function signal() {
  signalStep(sound)
}

/**
 * The session under way. Each tap also gets the web app's audio ready (iOS only lets a page sound
 * from audio opened during a tap), for the ping at each change of step (useCardioAlarm).
 */
export const cardioRun = {
  start(session: Plan) {
    primeAudio()
    set(startRun(session, Date.now()))
  },
  pause() {
    if (state) set(pausedRun(state, Date.now()))
  },
  resume() {
    if (!state) return
    primeAudio()
    set(resumedRun(state, Date.now()))
  },
  /** Skips to the next step, with the ping, as when a step is over. */
  next() {
    if (!state || isOver(state, Date.now())) return
    primeAudio()
    set(nextStep(state, Date.now()))
    signal()
  },
  previous() {
    if (!state) return
    primeAudio()
    set(previousStep(state, Date.now()))
  },
  /** The plan ran out (see useCardioAlarm). */
  end() {
    if (state) set(endedRun(state, Date.now()))
  },
  /** Logged or discarded: there is no session under way any more. */
  clear() {
    set(null)
    releaseAudio()
  },
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useCardioRun(): CardioRun | null {
  return useSyncExternalStore(subscribe, () => state)
}

/** Whether the change of step pings (it always vibrates). A setting, on by default. */
export function useCardioSound(): boolean {
  return useSyncExternalStore(subscribe, () => sound)
}

export function setCardioSound(on: boolean): void {
  sound = on
  try {
    if (on) localStorage.removeItem(SOUND_KEY)
    else localStorage.setItem(SOUND_KEY, 'off')
  } catch {
    // Storage unavailable: the setting lasts until the app closes.
  }
  listeners.forEach((l) => l())
}

/** A change seen this late (coming back to the app long after it) doesn't ring any more. */
const LATE_MS = 2000

/**
 * Pings and vibrates at each change of step, and stops the clock at the end of the plan. Mounted
 * once for the whole app, so it works whether the session is on screen, minimised or behind
 * another sheet (with the iPhone app in the background it can't: it says so on the screen).
 */
export function useCardioAlarm(): void {
  const run = useCardioRun()
  useEffect(() => {
    if (!run || run.since === null) return
    const steps = unroll(run.blocks)
    const total = totalSeconds(run.blocks)
    const since = run.since
    /** When the plan reaches `at` seconds, on the clock. */
    const reaches = (at: number) => since + (at - run.at) * 1000
    const fresh = (when: number, now: number) => document.visibilityState === 'visible' && now - when < LATE_MS
    let shown = stepAt(steps, planTime(run, Date.now()))
    const t = setInterval(() => {
      const now = Date.now()
      const at = planTime(run, now)
      if (at >= total) {
        cardioRun.end()
        if (fresh(reaches(total), now)) signal()
        return
      }
      const i = stepAt(steps, at)
      if (i === shown) return
      shown = i
      if (fresh(reaches(steps[i].start), now)) signal()
    }, 250)
    return () => clearInterval(t)
  }, [run])
}
