import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { db, type CardioLog, type CardioSession, type Exercise, type Template, type Workout } from '../db'
import { strongName } from './exercises'
import { getMaxHeartRateSetting, setMaxHeartRate, validSetting, type MaxHeartRateSetting } from './heartRate'
import { expandTemplateSides, expandWorkoutSides, mergeTemplateNotes, mergeWorkoutNotes } from './legacy'
import { migrateToCatalog } from './migrations'
import { isNativeApp } from './native'
import { parseStrongCsv, workoutsToStrongCsv } from './strong'

export interface ImportSummary {
  added: number
  skipped: number
  newExercises: number
}

/**
 * Import a Strong CSV export. Workouts already imported are skipped, so it can be re-run safely.
 * Templates are not made from the history: they come from a templates CSV (lib/templatesCsv).
 */
export async function importStrongCsv(text: string): Promise<ImportSummary> {
  const existing = await db.exercises.toArray()
  const parsed = parseStrongCsv(text, existing)
  return db.transaction('rw', db.exercises, db.workouts, async () => {
    const present = await db.workouts.bulkGet(parsed.workouts.map((w) => w.id))
    const fresh = parsed.workouts.filter((_, i) => !present[i])
    const usedIds = new Set(fresh.flatMap((w) => w.exerciseIds))
    const newExercises = parsed.newExercises.filter((e) => usedIds.has(e.id))
    await db.exercises.bulkAdd(newExercises)
    await db.workouts.bulkAdd(fresh)
    return {
      added: fresh.length,
      skipped: parsed.workouts.length - fresh.length,
      newExercises: newExercises.length,
    }
  })
}

export async function exportStrongCsv(): Promise<string> {
  const [workouts, exercises] = await Promise.all([db.workouts.toArray(), db.exercises.toArray()])
  return workoutsToStrongCsv(workouts, new Map(exercises.map((e) => [e.id, strongName(e)])))
}

export interface Backup {
  app: 'strong2'
  /** 1: before the exercise catalog (exercises named as in Strong). 2: exercises from the catalog. */
  version: 1 | 2
  exportedAt: number
  exercises: Exercise[]
  workouts: Workout[]
  templates: Template[]
  /** Copies made before there was cardio don't have it. */
  cardioSessions?: CardioSession[]
  cardioLogs?: CardioLog[]
  /** The maximum heart rate set by hand (lib/heartRate), if there is one. */
  maxHeartRate?: MaxHeartRateSetting
}

export async function createBackup(): Promise<Backup> {
  const [exercises, workouts, templates, cardioSessions, cardioLogs] = await Promise.all([
    db.exercises.toArray(),
    db.workouts.toArray(),
    db.templates.toArray(),
    db.cardioSessions.toArray(),
    db.cardioLogs.toArray(),
  ])
  const maxHeartRate = getMaxHeartRateSetting()
  return {
    app: 'strong2',
    version: 2,
    exportedAt: Date.now(),
    exercises,
    workouts,
    templates,
    cardioSessions,
    cardioLogs,
    ...(maxHeartRate && { maxHeartRate }),
  }
}

function isBackup(x: unknown): x is Backup {
  const b = x as Backup
  return (
    !!b &&
    b.app === 'strong2' &&
    Array.isArray(b.exercises) &&
    Array.isArray(b.workouts) &&
    Array.isArray(b.templates)
  )
}

/** Replace all data with the contents of a backup. */
export async function restoreBackup(text: string): Promise<{ workouts: number }> {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('El archivo no es una copia de seguridad válida.')
  }
  if (!isBackup(data)) throw new Error('El archivo no es una copia de seguridad de esta app.')
  // Older copies get the same changes the database got when the app updated: one set per side for
  // unilateral exercises (database version 2), one note per exercise (version 4) and, before the
  // catalog, its exercises (version 3).
  const current = {
    ...data,
    workouts: data.workouts.map((w) => mergeWorkoutNotes(expandWorkoutSides(w))),
    templates: data.templates.map((t) => mergeTemplateNotes(expandTemplateSides(t))),
  }
  const backup = (data.version ?? 1) < 2 ? migrateToCatalog(current) : current
  await db.transaction('rw', [db.exercises, db.workouts, db.templates, db.cardioSessions, db.cardioLogs], async () => {
    await clearAll()
    await db.exercises.bulkAdd(backup.exercises)
    await db.workouts.bulkAdd(backup.workouts)
    await db.templates.bulkAdd(backup.templates)
    await db.cardioSessions.bulkAdd(data.cardioSessions ?? [])
    await db.cardioLogs.bulkAdd(data.cardioLogs ?? [])
  })
  // A copy without a maximum heart rate leaves the one of this device.
  const maxHeartRate = validSetting(data.maxHeartRate)
  if (maxHeartRate) setMaxHeartRate(maxHeartRate)
  return { workouts: backup.workouts.length }
}

function clearAll(): Promise<unknown> {
  return Promise.all([db.exercises, db.workouts, db.templates, db.cardioSessions, db.cardioLogs].map((t) => t.clear()))
}

export async function deleteAllData(): Promise<void> {
  await db.transaction('rw', [db.exercises, db.workouts, db.templates, db.cardioSessions, db.cardioLogs], clearAll)
}

const LAST_BACKUP_KEY = 'strong2.lastBackup'

export function getLastBackup(): number | null {
  try {
    const v = localStorage.getItem(LAST_BACKUP_KEY)
    return v ? Number(v) : null
  } catch {
    return null
  }
}

export function markBackupDone(): void {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()))
  } catch {
    // ignore
  }
}

/**
 * Hand a file to the user. On iPhone this opens the share sheet ("Guardar en Archivos",
 * AirDrop, etc.); elsewhere it falls back to a regular download.
 * Returns false if the user cancelled the share sheet.
 */
export async function saveFile(name: string, content: string, type: string): Promise<boolean> {
  if (isNativeApp) return shareFile(name, content)
  const file = new File([content], name, { type })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return true
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return false
      // Fall through to download.
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return true
}

/**
 * The iPhone app can't share or download a file made in the page: it is written in the app's cache
 * and handed to the share sheet from there.
 */
async function shareFile(name: string, content: string): Promise<boolean> {
  const { uri } = await Filesystem.writeFile({ path: name, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 })
  try {
    await Share.share({ files: [uri] })
    return true
  } catch (e) {
    // Closed without choosing where.
    if (/cancel/i.test(e instanceof Error ? e.message : String(e))) return false
    throw e
  }
}

export function fileStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
