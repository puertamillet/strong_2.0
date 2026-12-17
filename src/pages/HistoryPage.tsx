import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Icon } from '../components/icons'
import { db, type CardioLog, type Workout } from '../db'
import { FEELINGS, heartRateText, logFigures } from '../lib/cardio'
import { exerciseLabel } from '../lib/exercises'
import { useOpenSheet } from '../lib/sheets'
import { fmtDate, fmtDuration, fmtInt, fmtSet } from '../lib/format'
import { volume, workoutPRCounts } from '../lib/stats'
import { e1rmSet } from '../lib/workouts'

const PAGE = 30

const count = (n: number) => `${fmtInt(n)} ${n === 1 ? 'entreno' : 'entrenos'}`

/** The history is workouts and cardio sessions, newest first. */
type Entry = { kind: 'workout'; item: Workout } | { kind: 'cardio'; item: CardioLog }

export function HistoryPage() {
  const openSheet = useOpenSheet()
  const [limit, setLimit] = useState(PAGE)
  const workouts = useLiveQuery(
    () =>
      db.workouts
        .orderBy('startedAt')
        .reverse()
        .filter((w) => w.endedAt !== null)
        .limit(limit)
        .toArray(),
    [limit],
  )
  const cardio = useLiveQuery(() => db.cardioLogs.orderBy('startedAt').reverse().limit(limit).toArray(), [limit])
  const names = useLiveQuery(
    async () => new Map((await db.exercises.toArray()).map((e) => [e.id, exerciseLabel(e)] as const)),
    [],
  )
  // Records per workout, from the whole history.
  const summary = useLiveQuery(async () => {
    const all = (await db.workouts.toArray()).filter((w) => w.endedAt !== null)
    return { total: all.length, cardio: await db.cardioLogs.count(), prs: workoutPRCounts(all) }
  }, [])
  // The first `limit` of both, by date: each list has at least as many as are shown of it.
  const entries: Entry[] | undefined =
    workouts &&
    cardio &&
    [
      ...workouts.map((item): Entry => ({ kind: 'workout', item })),
      ...cardio.map((item): Entry => ({ kind: 'cardio', item })),
    ]
      .sort((a, b) => b.item.startedAt - a.item.startedAt)
      .slice(0, limit)

  return (
    <div className="page">
      <header className="page-header">
        <h1>Historial</h1>
        {summary && summary.total + summary.cardio > 0 && (
          <span className="muted small-text">
            {count(summary.total)}
            {summary.cardio > 0 && ` · ${fmtInt(summary.cardio)} de cardio`}
          </span>
        )}
      </header>

      {entries?.length === 0 && <p className="empty">Todavía no hay entrenos terminados.</p>}
      {entries?.map((entry) => {
        if (entry.kind === 'cardio') return <CardioEntry key={entry.item.id} log={entry.item} />
        const w = entry.item
        const prs = summary?.prs.get(w.id) ?? 0
        return (
          <button key={w.id} className="card history-card" onClick={() => openSheet(`/history/${w.id}`)}>
            <span className="history-title">
              <strong>{w.name}</strong>
              {prs > 0 && (
                <span className="pr-badge" aria-label={`${prs} ${prs === 1 ? 'récord' : 'récords'}`}>
                  <Icon name="trophy" size={16} /> {prs}
                </span>
              )}
            </span>
            <span className="muted small-text">
              {fmtDate(w.startedAt)} · {fmtDuration((w.endedAt ?? w.startedAt) - w.startedAt)} · {fmtInt(volume(w))} kg
            </span>
            <ul className="history-exercises">
              {w.exercises.map((e, i) => {
                // The set of most performance: the first after the warm-ups, the one the 1RM comes from.
                const first = e1rmSet(e.sets)
                return (
                  <li key={i}>
                    <span>
                      {e.sets.length} × {names?.get(e.exerciseId) ?? '?'}
                    </span>
                    <span className="muted">{first ? fmtSet(first) : ''}</span>
                  </li>
                )
              })}
            </ul>
          </button>
        )
      })}
      {entries && summary && entries.length >= limit && limit < summary.total + summary.cardio && (
        <button className="btn full" onClick={() => setLimit((l) => l + PAGE)}>
          Ver más
        </button>
      )}
    </div>
  )
}

/** A cardio session in the history: what, when, how long and far, how it felt and the heart rate. */
function CardioEntry({ log }: { log: CardioLog }) {
  const openSheet = useOpenSheet()
  const heart = heartRateText(log)
  return (
    <button className="card history-card" onClick={() => openSheet(`/history/cardio/${log.id}`)}>
      <span className="cardio-card-title">
        <strong>{log.name}</strong>
        <span className="tags">
          <span className="tag">{log.machine ?? 'Cardio'}</span>
        </span>
      </span>
      <span className="muted small-text">{[fmtDate(log.startedAt), ...logFigures(log)].join(' · ')}</span>
      {(log.feeling || heart) && (
        <ul className="history-exercises">
          {log.feeling && (
            <li>
              <span>Sensación</span>
              <span className="muted">{FEELINGS[log.feeling]}</span>
            </li>
          )}
          {heart && (
            <li>
              <span>Pulsaciones</span>
              <span className="muted">{heart}</span>
            </li>
          )}
        </ul>
      )}
    </button>
  )
}
