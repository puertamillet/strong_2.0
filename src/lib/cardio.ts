import { db, newId, type CardioBlock, type CardioLog, type CardioSession, type CardioStep, type Feeling, type Intensity } from '../db'
import { parseCsv, toCsv } from './csv'
import { fmtDuration, fmtNumber, normalize } from './format'

/**
 * Cardio sessions: a plan of steps (warm-up, work, recovery…), each with its time and how hard it
 * is, some of them repeated in blocks (8 × 40 s + 20 s). They are followed step by step with a
 * countdown (lib/cardioRun) and, once done, logged with how they felt, the minutes, the distance and
 * the heart rate. They are kept apart from the strength workouts: no sets, no 1RM, no muscles.
 */

/** The intensities, by the talk test: their name and how much you can talk. */
export const INTENSITIES: Record<Intensity, { name: string; talk: string }> = {
  1: { name: 'Suave', talk: 'Hablas sin problema' },
  2: { name: 'Medio', talk: 'Hablas con pausas' },
  3: { name: 'Fuerte', talk: 'Solo frases cortas' },
  4: { name: 'Muy fuerte', talk: 'Solo palabras sueltas' },
  5: { name: 'Máximo', talk: 'No podrías hablar' },
}

export const INTENSITY_LEVELS: readonly Intensity[] = [1, 2, 3, 4, 5]

/** How it felt, from the hardest to the easiest. */
export const FEELINGS: Record<Feeling, string> = {
  1: 'Muy dura',
  2: 'Dura',
  3: 'Normal',
  4: 'Cómoda',
  5: 'Muy cómoda',
}

export const FEELING_LEVELS: readonly Feeling[] = [1, 2, 3, 4, 5]

/** Machines offered for a session; a session can also have none. */
export const CARDIO_MACHINES = [
  'Air bike',
  'Bici estática',
  'Cinta',
  'Elíptica',
  'Remo',
  'Escaladora',
  'SkiErg',
  'Comba',
  'Al aire libre',
] as const

/** Names offered for a step (any other can be typed). */
export const STEP_NAMES = ['Calentamiento', 'Trabajo', 'Recupera', 'Puente', 'Vuelta a la calma'] as const

/** A step in the order it is done: the blocks unrolled, round after round. */
export interface PlannedStep extends CardioStep {
  /** Its block, which round of the block it is (from 1) of how many, and its place in the block. */
  block: number
  round: number
  times: number
  index: number
  /** Seconds from the start of the session to its start and its end. */
  start: number
  end: number
}

/** Every step in the order it is done, with when it starts and ends. */
export function unroll(blocks: CardioBlock[]): PlannedStep[] {
  const steps: PlannedStep[] = []
  let t = 0
  blocks.forEach((b, block) => {
    for (let round = 1; round <= b.times; round++) {
      b.steps.forEach((s, index) => {
        steps.push({ ...s, block, round, times: b.times, index, start: t, end: t + s.seconds })
        t += s.seconds
      })
    }
  })
  return steps
}

/** How long a block takes, in seconds. */
export function blockSeconds(b: CardioBlock): number {
  return b.times * b.steps.reduce((sum, s) => sum + s.seconds, 0)
}

/** How long the session takes, in seconds. */
export function totalSeconds(blocks: CardioBlock[]): number {
  return blocks.reduce((sum, b) => sum + blockSeconds(b), 0)
}

/** Steps done in the whole session (a block of 2 steps repeated 8 times is 16). */
export function stepCount(blocks: CardioBlock[]): number {
  return blocks.reduce((n, b) => n + b.times * b.steps.length, 0)
}

/** The hardest intensity of the session, or null if it has no steps. */
export function hardest(blocks: CardioBlock[]): Intensity | null {
  const levels = blocks.flatMap((b) => b.steps.map((s) => s.intensity))
  return levels.length ? (Math.max(...levels) as Intensity) : null
}

/** The step under way `t` seconds into the session: the last one once it is over; -1 if there are none. */
export function stepAt(steps: PlannedStep[], t: number): number {
  if (!steps.length) return -1
  const i = steps.findIndex((s) => t < s.end)
  return i < 0 ? steps.length - 1 : i
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "28 min · 27 pasos" */
export function sessionSummary(blocks: CardioBlock[]): string {
  return `${fmtDuration(totalSeconds(blocks) * 1000)} · ${plural(stepCount(blocks), 'paso', 'pasos')}`
}

/** "Repite 8 veces", or "Una vez". */
export function timesText(times: number): string {
  return times === 1 ? 'Una vez' : `Repite ${times} veces`
}

/** Sessions by name. */
export function sortCardioSessions(sessions: CardioSession[]): CardioSession[] {
  return [...sessions].sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

/** What keeps a session from being saved, in words, or null if nothing. */
export function sessionProblem(s: Pick<CardioSession, 'name' | 'blocks'>): string | null {
  if (!s.name.trim()) return 'Ponle un nombre a la sesión.'
  if (!s.blocks.some((b) => b.steps.length > 0)) return 'Añade al menos un paso.'
  if (s.blocks.some((b) => b.steps.some((st) => !(st.seconds > 0)))) return 'Cada paso tiene que durar algo.'
  return null
}

/** The session as saved: names trimmed, empty blocks and notes left out. */
export function cleanSession(s: CardioSession): CardioSession {
  const clean: CardioSession = {
    id: s.id,
    name: s.name.trim(),
    blocks: s.blocks
      .filter((b) => b.steps.length > 0)
      .map((b) => ({
        times: Math.max(1, Math.round(b.times)),
        steps: b.steps.map((st) => {
          const step: CardioStep = { name: st.name.trim() || INTENSITIES[st.intensity].name, seconds: st.seconds, intensity: st.intensity }
          if (st.cue?.trim()) step.cue = st.cue.trim()
          return step
        }),
      })),
    updatedAt: s.updatedAt,
  }
  if (s.machine?.trim()) clean.machine = s.machine.trim()
  if (s.note?.trim()) clean.note = s.note.trim()
  return clean
}

/** The last log of each session, by session id. */
export function lastLogs(logs: CardioLog[]): Map<string, CardioLog> {
  const last = new Map<string, CardioLog>()
  for (const log of logs) {
    if (!log.sessionId) continue
    const seen = last.get(log.sessionId)
    if (!seen || log.startedAt > seen.startedAt) last.set(log.sessionId, log)
  }
  return last
}

/**
 * A new log of a session, for the form: only the minutes and, if there is one, the maximum heart
 * rate (lib/heartRate) are filled in, to change if the session went higher.
 */
export function newLog(
  session: Pick<CardioSession, 'id' | 'name' | 'machine'> | null,
  startedAt: number,
  minutes: number | null,
  maxHeartRate: number | null = null,
): CardioLog {
  const log: CardioLog = {
    id: newId(),
    name: session?.name ?? 'Cardio',
    startedAt,
    minutes,
    feeling: null,
    distance: null,
    avgHeartRate: null,
    maxHeartRate,
  }
  if (session) log.sessionId = session.id
  if (session?.machine) log.machine = session.machine
  return log
}

/** "28 min" and "5,2 km": how long and how far, what of it was written down. */
export function logFigures(log: Pick<CardioLog, 'minutes' | 'distance'>): string[] {
  const parts: string[] = []
  if (log.minutes !== null) parts.push(fmtDuration(log.minutes * 60_000))
  if (log.distance !== null) parts.push(`${fmtNumber(log.distance)} km`)
  return parts
}

/** "140 de media · 168 máx." */
export function heartRateText(log: Pick<CardioLog, 'avgHeartRate' | 'maxHeartRate'>): string | null {
  const parts: string[] = []
  if (log.avgHeartRate !== null) parts.push(`${log.avgHeartRate} de media`)
  if (log.maxHeartRate !== null) parts.push(`${log.maxHeartRate} máx.`)
  return parts.length ? parts.join(' · ') : null
}

// CSV: sessions written or edited in a spreadsheet, one row per step.

/**
 * Cardio sessions as a CSV, one row per step, like the templates' CSV. Rows with the same «Sesión»
 * are one session; consecutive rows with the same «Bloque» are one block, done «Veces» times (1 if
 * empty); a row without «Bloque» is a block of its own. The machine and the note go on any row of
 * the session. «Duración» is m:ss (0:40, 5:00) or seconds; «Intensidad», its name or 1 to 5.
 */
export const CARDIO_HEADER = ['Sesión', 'Máquina', 'Nota', 'Bloque', 'Veces', 'Paso', 'Duración', 'Intensidad', 'Qué hacer'] as const

export type ParsedCardioSession = Omit<CardioSession, 'id' | 'updatedAt'>

/** "0:40", "5:00" or "75:00": minutes and seconds, also past an hour (never h:mm:ss, see parseDuration). */
export function fmtMinSec(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * "0:40", "5:00", "90:00" or "40" (seconds). Anything else, or no time at all: null. Not h:mm:ss: a
 * spreadsheet that turned 5:00 into 5:00:00 would make it five hours, so it is better to say so.
 */
export function parseDuration(text: string): number | null {
  const t = text.trim()
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(t)
  const seconds = clock ? Number(clock[1]) * 60 + Number(clock[2]) : /^\d{1,5}$/.test(t) ? Number(t) : 0
  return seconds > 0 ? seconds : null
}

/** "Muy fuerte", "máximo" or "4". Anything else: null. */
export function parseIntensity(text: string): Intensity | null {
  const t = normalize(text.trim()).replace(/\s+/g, ' ')
  if (/^[1-5]$/.test(t)) return Number(t) as Intensity
  const found = INTENSITY_LEVELS.find((l) => normalize(INTENSITIES[l].name) === t)
  return found ?? (t === 'media' ? 2 : null)
}

/** Reads a cardio sessions CSV. Throws with the row of the first value it can't read. */
export function parseCardioCsv(text: string): ParsedCardioSession[] {
  const rows = parseCsv(text)
  if (rows.length < 2) throw new Error('El archivo no tiene ninguna sesión.')
  const header = rows[0].map((h) => normalize(h.trim()))
  const index = (name: (typeof CARDIO_HEADER)[number]) => header.indexOf(normalize(name))
  const missing = (['Sesión', 'Paso', 'Duración', 'Intensidad'] as const).filter((c) => index(c) < 0)
  if (missing.length) throw new Error(`Faltan columnas: ${missing.join(', ')}. La primera fila tiene que ser: ${CARDIO_HEADER.join(', ')}.`)

  const sessions = new Map<string, ParsedCardioSession & { lastBlock: string | null }>()
  /** Blocks whose «Veces» some row gave. */
  const timesGiven = new WeakSet<CardioBlock>()
  rows.slice(1).forEach((row, i) => {
    const line = i + 2
    const get = (name: (typeof CARDIO_HEADER)[number]) => (index(name) >= 0 ? (row[index(name)] ?? '').trim() : '')
    const name = get('Sesión')
    if (!name) throw new Error(`Fila ${line}: falta el nombre de la sesión.`)
    const stepName = get('Paso')
    if (!stepName) throw new Error(`Fila ${line}: falta el nombre del paso (por ejemplo, Trabajo).`)
    const seconds = parseDuration(get('Duración'))
    if (seconds === null) throw new Error(`Fila ${line}: la duración «${get('Duración')}» no vale. Escríbela como 0:40 o 5:00.`)
    const intensity = parseIntensity(get('Intensidad'))
    if (intensity === null) {
      const names = INTENSITY_LEVELS.map((l) => INTENSITIES[l].name).join(', ')
      throw new Error(`Fila ${line}: la intensidad «${get('Intensidad')}» no vale. Puede ser ${names}.`)
    }
    const timesText = get('Veces')
    const times = timesText ? Number(timesText) : null
    if (times !== null && !(Number.isInteger(times) && times >= 1 && times <= 99)) {
      throw new Error(`Fila ${line}: «Veces» tiene que ser un número de 1 a 99.`)
    }

    const key = normalize(name)
    let session = sessions.get(key)
    if (!session) {
      session = { name, blocks: [], lastBlock: null }
      sessions.set(key, session)
    }
    const machine = get('Máquina')
    if (machine && !session.machine) session.machine = machine
    const note = get('Nota')
    if (note && !session.note) session.note = note

    const step: CardioStep = { name: stepName, seconds, intensity }
    const cue = get('Qué hacer')
    if (cue) step.cue = cue
    const blockKey = get('Bloque')
    const current = session.blocks[session.blocks.length - 1]
    if (blockKey && blockKey === session.lastBlock && current) {
      // «Veces» may be on any row of the block, but the same on all that have it.
      if (times !== null && !timesGiven.has(current)) {
        current.times = times
        timesGiven.add(current)
      } else if (times !== null && current.times !== times) {
        throw new Error(`Fila ${line}: el bloque ${blockKey} se repite ${current.times} veces en otra fila.`)
      }
      current.steps.push(step)
    } else {
      const block: CardioBlock = { times: times ?? 1, steps: [step] }
      if (times !== null) timesGiven.add(block)
      session.blocks.push(block)
    }
    session.lastBlock = blockKey || null
  })
  return [...sessions.values()].map(({ lastBlock: _lastBlock, ...s }) => s)
}

/** The sessions as a CSV (see CARDIO_HEADER), in the order given. */
export function cardioCsv(sessions: CardioSession[]): string {
  const rows: (string | number)[][] = [[...CARDIO_HEADER]]
  for (const s of sessions) {
    let first = true
    s.blocks.forEach((b, bi) => {
      for (const st of b.steps) {
        rows.push([
          s.name,
          s.machine ?? '',
          first ? (s.note ?? '') : '',
          bi + 1,
          b.times,
          st.name,
          fmtMinSec(st.seconds),
          INTENSITIES[st.intensity].name,
          st.cue ?? '',
        ])
        first = false
      }
    })
  }
  return toCsv(rows)
}

/** What importing a file would do: the sessions to save, and the names of those they replace. */
export interface CardioImportPlan {
  sessions: CardioSession[]
  replaced: string[]
}

/** Reads a file to import; a session with the name of one already there takes its place (and keeps its log). */
export async function prepareCardioImport(text: string): Promise<CardioImportPlan> {
  const parsed = parseCardioCsv(text)
  const existing = new Map((await db.cardioSessions.toArray()).map((s) => [normalize(s.name.trim()), s]))
  const now = Date.now()
  const replaced: string[] = []
  const sessions = parsed.map((p) => {
    const same = existing.get(normalize(p.name))
    if (same) replaced.push(same.name)
    return cleanSession({ ...p, id: same?.id ?? newId(), updatedAt: now })
  })
  return { sessions, replaced }
}

export async function applyCardioImport(plan: CardioImportPlan): Promise<void> {
  await db.cardioSessions.bulkPut(plan.sessions)
}

export async function exportCardioCsv(): Promise<string> {
  return cardioCsv(sortCardioSessions(await db.cardioSessions.toArray()))
}
