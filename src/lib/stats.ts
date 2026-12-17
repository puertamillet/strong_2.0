import type { CardioLog, Exercise, Workout, WorkoutSet } from '../db'
import { isUnilateral, MUSCLES, type Muscle } from './catalog'
import { e1rmSet, sessionE1rm } from './workouts'

type SetLike = Pick<WorkoutSet, 'type' | 'weight' | 'reps'>

/** Total kg lifted (weight × reps), ignoring warm-ups. */
export function volume(w: Workout): number {
  return w.exercises.reduce((sum, e) => sum + setsVolume(e.sets), 0)
}

function setsVolume(sets: SetLike[]): number {
  return sets.reduce((sum, set) => (set.type === 'warmup' ? sum : sum + (set.weight ?? 0) * (set.reps ?? 0)), 0)
}

/** One exercise as performed in one workout, with its derived metrics. */
export interface Session {
  workoutId: string
  workoutName: string
  date: number
  sets: WorkoutSet[]
  /** Estimated 1RM (Epley) of the exercise, from its first set after the warm-ups (see `sessionE1rm`). */
  e1rm: number
  /** The set the 1RM comes from. */
  e1rmSet?: WorkoutSet
  maxWeight: number
  volume: number
  maxReps: number
}

/** Every finished session of an exercise, oldest first. */
export function exerciseSessions(workouts: Workout[], exerciseId: string): Session[] {
  const sessions: Session[] = []
  for (const w of workouts) {
    if (w.endedAt === null) continue
    const sets = w.exercises.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets)
    if (!sets.length) continue
    const working = sets.filter((s) => s.type !== 'warmup')
    sessions.push({
      workoutId: w.id,
      workoutName: w.name,
      date: w.startedAt,
      sets,
      e1rm: sessionE1rm(sets),
      e1rmSet: e1rmSet(sets),
      maxWeight: Math.max(0, ...working.map((s) => s.weight ?? 0)),
      volume: setsVolume(sets),
      maxReps: Math.max(0, ...working.map((s) => s.reps ?? 0)),
    })
  }
  return sessions.sort((a, b) => a.date - b.date)
}

export interface PersonalRecord {
  value: number
  date: number
  workoutId: string
  set?: WorkoutSet
}

export interface Records {
  /** The best session 1RM (`Session.e1rm`): the 1RM is one figure per session, not per set. */
  e1rm?: PersonalRecord
  maxWeight?: PersonalRecord
  maxVolume?: PersonalRecord
  bestSetVolume?: PersonalRecord
  maxReps?: PersonalRecord
  /** Best weight lifted for at least N reps, N = 1..12. */
  repMaxes: { reps: number; weight: number; date: number; actualReps: number }[]
}

export function personalRecords(sessions: Session[]): Records {
  const records: Records = { repMaxes: [] }
  const better = (current: PersonalRecord | undefined, value: number) => value > 0 && (!current || value > current.value)
  const bestForReps = new Map<number, { weight: number; date: number; actualReps: number }>()

  for (const s of sessions) {
    if (better(records.maxVolume, s.volume)) records.maxVolume = { value: s.volume, date: s.date, workoutId: s.workoutId }
    if (better(records.e1rm, s.e1rm)) records.e1rm = { value: s.e1rm, date: s.date, workoutId: s.workoutId, set: s.e1rmSet }
    for (const set of s.sets) {
      if (set.type === 'warmup') continue
      const w = set.weight ?? 0
      const r = set.reps ?? 0
      const rec = (value: number): PersonalRecord => ({ value, date: s.date, workoutId: s.workoutId, set })
      if (better(records.maxWeight, w)) records.maxWeight = rec(w)
      if (better(records.bestSetVolume, w * r)) records.bestSetVolume = rec(w * r)
      if (better(records.maxReps, r)) records.maxReps = rec(r)
      if (w > 0) {
        for (let n = 1; n <= Math.min(r, 12); n++) {
          const cur = bestForReps.get(n)
          if (!cur || w > cur.weight) bestForReps.set(n, { weight: w, date: s.date, actualReps: r })
        }
      }
    }
  }
  records.repMaxes = [...bestForReps.entries()].sort(([a], [b]) => a - b).map(([reps, v]) => ({ reps, ...v }))
  return records
}

/**
 * For each workout, how many exercises set a new best (estimated 1RM, see `sessionE1rm`, or
 * weight) compared with everything done before. First-ever sessions don't count.
 */
export function workoutPRCounts(workouts: Workout[]): Map<string, number> {
  const best = new Map<string, { e1rm: number; weight: number }>()
  const counts = new Map<string, number>()
  const finished = workouts.filter((w) => w.endedAt !== null).sort((a, b) => a.startedAt - b.startedAt)
  for (const w of finished) {
    let n = 0
    // Each exercise's sets in this workout; the same exercise twice in a workout is one session.
    const byExercise = new Map<string, WorkoutSet[]>()
    for (const e of w.exercises) byExercise.set(e.exerciseId, [...(byExercise.get(e.exerciseId) ?? []), ...e.sets])
    const seen = new Map<string, { e1rm: number; weight: number }>()
    for (const [id, sets] of byExercise) {
      const working = sets.filter((s) => s.type !== 'warmup')
      if (!working.length) continue
      seen.set(id, { e1rm: sessionE1rm(sets), weight: Math.max(0, ...working.map((s) => s.weight ?? 0)) })
    }
    for (const [id, today] of seen) {
      const prev = best.get(id)
      if (prev && (today.e1rm > prev.e1rm + 1e-9 || today.weight > prev.weight)) n++
      best.set(id, {
        e1rm: Math.max(prev?.e1rm ?? 0, today.e1rm),
        weight: Math.max(prev?.weight ?? 0, today.weight),
      })
    }
    if (n) counts.set(w.id, n)
  }
  return counts
}

/** Start of the ISO week (Monday 00:00, local time). */
export function weekStart(ts: number): number {
  const d = new Date(ts)
  const day = (d.getDay() + 6) % 7 // Monday = 0
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day).getTime()
}

/** Starts of the last `weeks` weeks, oldest first, the current one last. */
export function weekStarts(weeks: number, now: number): number[] {
  const d = new Date(weekStart(now))
  return Array.from({ length: weeks }, (_, i) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7 * (weeks - 1 - i)).getTime(),
  )
}

/**
 * Sets of an exercise in a workout that count: done, without warm-ups. A unilateral exercise is
 * logged one side at a time, so each pair of sides is one set.
 */
export function realSets(sets: Pick<WorkoutSet, 'type' | 'done'>[], unilateral: boolean): number {
  const n = sets.filter((s) => s.done && s.type !== 'warmup').length
  return unilateral ? Math.ceil(n / 2) : n
}

/** What was done in one week. Sets are real sets (see `realSets`). */
export interface WeekStats {
  /** Monday 00:00, local time. */
  week: number
  workouts: number
  sets: number
  /** kg lifted, without warm-ups. */
  volume: number
  /** Time training, in ms. */
  duration: number
  /** Sets per muscle: an exercise counts for each of its primary muscles. */
  muscles: Record<Muscle, number>
  /** Sets of exercises without primary muscles, which count for no muscle. */
  unassigned: number
  /** Cardio sessions logged, and their minutes (those logged without minutes count none). */
  cardioSessions: number
  cardioMinutes: number
}

/**
 * Figures of each of the last `weeks` weeks (oldest first, the current one last), from finished
 * workouts and the cardio logged.
 */
export function weeklyStats(
  workouts: Workout[],
  exercises: Exercise[],
  weeks: number,
  now: number,
  cardio: CardioLog[] = [],
): WeekStats[] {
  const byId = new Map(exercises.map((e) => [e.id, e]))
  const stats = weekStarts(weeks, now).map(
    (week): WeekStats => ({
      week,
      workouts: 0,
      sets: 0,
      volume: 0,
      duration: 0,
      muscles: Object.fromEntries(MUSCLES.map((m) => [m, 0])) as Record<Muscle, number>,
      unassigned: 0,
      cardioSessions: 0,
      cardioMinutes: 0,
    }),
  )
  const byWeek = new Map(stats.map((s) => [s.week, s]))
  for (const w of workouts) {
    if (w.endedAt === null) continue
    const s = byWeek.get(weekStart(w.startedAt))
    if (!s) continue
    s.workouts++
    s.volume += volume(w)
    s.duration += Math.max(0, w.endedAt - w.startedAt)
    for (const we of w.exercises) {
      const exercise = byId.get(we.exerciseId)
      const n = realSets(we.sets, isUnilateral(exercise))
      s.sets += n
      const muscles = (exercise?.primary ?? []).filter((m) => m in s.muscles)
      if (!muscles.length) s.unassigned += n
      for (const m of muscles) s.muscles[m] += n
    }
  }
  for (const log of cardio) {
    const s = byWeek.get(weekStart(log.startedAt))
    if (!s) continue
    s.cardioSessions++
    s.cardioMinutes += log.minutes ?? 0
  }
  return stats
}
