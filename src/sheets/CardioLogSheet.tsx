import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { CardioSteps, CardioStrip } from '../components/CardioPlan'
import { NumInput } from '../components/NumInput'
import { CloseButton, Sheet } from '../components/Sheet'
import { db, type CardioLog } from '../db'
import { FEELING_LEVELS, FEELINGS, heartRateText, logFigures } from '../lib/cardio'
import { confirmDialog } from '../lib/dialog'
import { fmtDate, fmtDuration, fmtNumber } from '../lib/format'
import { currentMax, MAX_HR_LIMITS, maxChange, useHeartRateLogs, useMaxHeartRate, useMaxHeartRateSetting } from '../lib/heartRate'
import { useCloseSheet } from '../lib/sheets'

/** "2026-12-17T14:42", local time, for a datetime-local field. */
function localInput(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** A number typed in the form: nothing, or less than nothing, is no value. */
const positive = (v: number | null) => (v !== null && v > 0 ? v : null)

/** Heart rates are whole beats per minute. */
const beats = (v: number | null) => {
  const n = positive(v)
  return n === null ? null : Math.round(n)
}

/** The log as saved: only positive figures, whole heart rates, and the note without blank space around. */
function cleanLog(log: CardioLog): CardioLog {
  const clean: CardioLog = {
    ...log,
    minutes: positive(log.minutes),
    distance: positive(log.distance),
    avgHeartRate: beats(log.avgHeartRate),
    maxHeartRate: beats(log.maxHeartRate),
  }
  if (log.notes?.trim()) clean.notes = log.notes.trim()
  else delete clean.notes
  return clean
}

interface FormProps {
  log: CardioLog
  /** A session just done (or logged afterwards), not one from the history. */
  isNew: boolean
  level?: number
  onClose: () => void
  onSaved: (log: CardioLog) => void
  onDeleted?: () => void
}

/**
 * «¿Qué tal ha ido?»: how a cardio session felt, from 1 (muy dura) to 5 (muy cómoda), and, if they
 * are at hand, the minutes, the distance and the heart rate, and a note. Every field is optional.
 * Also for editing a session of the history.
 */
export function CardioLogForm({ log, isNew, level = 2, onClose, onSaved, onDeleted }: FormProps) {
  const [draft, setDraft] = useState(log)
  const [original] = useState(() => JSON.stringify(log))
  /** A new log is logged once saved; what it does to the maximum heart rate, as if it were now. */
  const [openedAt] = useState(Date.now)
  // Last time's figures of the same session, as a reminder.
  const last = useLiveQuery(async () => {
    if (!log.sessionId) return null
    const logs = await db.cardioLogs.where('sessionId').equals(log.sessionId).toArray()
    return logs.filter((l) => l.id !== log.id && l.startedAt < log.startedAt).sort((a, b) => b.startedAt - a.startedAt)[0] ?? null
  }, [log.sessionId, log.id, log.startedAt])
  const set = (patch: Partial<CardioLog>) => setDraft((d) => ({ ...d, ...patch }))

  async function close() {
    if (JSON.stringify(draft) !== original) {
      const discard = await confirmDialog({
        title: isNew ? '¿Salir sin guardarla?' : '¿Descartar los cambios?',
        message: isNew ? 'La sesión no se guardará en el historial todavía.' : undefined,
        confirm: isNew ? 'Salir sin guardar' : 'Descartar cambios',
        cancel: 'Seguir aquí',
        danger: true,
      })
      if (!discard) return
    }
    onClose()
  }

  async function save() {
    const clean = cleanLog(draft)
    if (isNew) clean.loggedAt = Date.now()
    await db.cardioLogs.put(clean)
    onSaved(clean)
  }

  async function remove() {
    const ok = await confirmDialog({
      title: '¿Eliminar esta sesión?',
      message: 'Se borrará del historial.',
      confirm: 'Eliminar sesión',
      danger: true,
    })
    if (!ok) return
    await db.cardioLogs.delete(log.id)
    onDeleted?.()
  }

  const lastText = last && [...logFigures(last), heartRateText(last)].filter(Boolean).join(' · ')
  const title = isNew ? '¿Qué tal ha ido?' : 'Editar sesión'

  // The maximum heart rate: what saving the session would do to it (a new one counts from now).
  const maxSetting = useMaxHeartRateSetting()
  const logs = useHeartRateLogs()
  const max = logs ? currentMax(maxSetting, logs) : null
  const typedMax = beats(draft.maxHeartRate)
  const change = logs ? maxChange(maxSetting, logs, { ...draft, maxHeartRate: typedMax, loggedAt: isNew ? openedAt : draft.loggedAt }) : null
  const maxHint = change
    ? { text: `Al guardar, tu máximo pasa de ${change[0]} a ${change[1]} y se recalculan todas tus zonas de pulsaciones.`, kind: 'change' }
    : typedMax !== null && typedMax > MAX_HR_LIMITS.max
      ? { text: `Más de ${MAX_HR_LIMITS.max} pulsaciones no parece real: no cambiará tu máximo.`, kind: 'warn' }
      : isNew && max && typedMax === max.bpm
        ? { text: 'Viene puesto tu máximo. Si hoy has llegado más alto, cámbialo y se recalcularán tus zonas de pulsaciones.', kind: '' }
        : null

  return (
    <Sheet
      level={level}
      label={title}
      title={title}
      left={<CloseButton onClick={() => void close()} />}
      right={
        <button className="link strong" onClick={() => void save()}>
          Guardar
        </button>
      }
    >
      <div>
        <h1 className="sheet-heading cardio-heading">
          {draft.name}
          {draft.machine && (
            <span className="tags">
              <span className="tag">{draft.machine}</span>
            </span>
          )}
        </h1>
        {isNew && <p className="muted small-text">Lo que más cuenta es la sensación; lo demás, si lo tienes a mano.</p>}
      </div>
      <div className="form">
        <div className="field">
          <span className="field-label" id="feeling-label">
            Sensación
          </span>
          <div className="feeling-picker" role="radiogroup" aria-labelledby="feeling-label">
            {FEELING_LEVELS.map((f) => (
              <button
                key={f}
                role="radio"
                aria-checked={draft.feeling === f}
                onClick={() => set({ feeling: draft.feeling === f ? null : f })}
              >
                <strong>{f}</strong>
                <span>{FEELINGS[f]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="form-grid">
          <label>
            Minutos
            <NumInput value={draft.minutes} placeholder="—" onChange={(v) => set({ minutes: v })} />
          </label>
          <label>
            Distancia (km)
            <NumInput value={draft.distance} placeholder="—" onChange={(v) => set({ distance: v })} />
          </label>
          <label>
            Pulsaciones medias
            <NumInput value={draft.avgHeartRate} decimal={false} placeholder="—" onChange={(v) => set({ avgHeartRate: v })} />
          </label>
          <label>
            Pulsaciones máximas
            <NumInput value={draft.maxHeartRate} decimal={false} placeholder="—" onChange={(v) => set({ maxHeartRate: v })} />
          </label>
        </div>
        {maxHint && <p className={`field-hint ${maxHint.kind && `max-hint ${maxHint.kind}`}`}>{maxHint.text}</p>}
        {lastText && <p className="field-hint">La última vez: {lastText}.</p>}
        <label>
          Nota
          <textarea
            value={draft.notes ?? ''}
            placeholder="Cómo te has notado, qué cambiar la próxima vez…"
            onChange={(e) => set({ notes: e.target.value })}
          />
        </label>
        <label>
          Cuándo
          <input
            type="datetime-local"
            value={localInput(draft.startedAt)}
            onChange={(e) => {
              const t = new Date(e.target.value).getTime()
              if (Number.isFinite(t)) set({ startedAt: t })
            }}
          />
        </label>
        {!isNew && (
          <button className="btn danger" onClick={() => void remove()}>
            Eliminar del historial
          </button>
        )}
      </div>
    </Sheet>
  )
}

/** /history/cardio/:id — a cardio session done: what it was, how it went, and Editar. */
export function CardioLogRoute() {
  const { id = '' } = useParams()
  const close = useCloseSheet()
  const log = useLiveQuery(() => db.cardioLogs.get(id).then((l) => l ?? null), [id])
  // The session followed, if it is still there.
  const session = useLiveQuery(
    async () => (log?.sessionId ? ((await db.cardioSessions.get(log.sessionId)) ?? null) : null),
    [log?.sessionId],
  )
  const [editing, setEditing] = useState(false)
  const max = useMaxHeartRate()

  return (
    <Sheet
      label="Sesión de cardio"
      left={<CloseButton onClick={close} />}
      right={
        log && (
          <button className="link strong" onClick={() => setEditing(true)}>
            Editar
          </button>
        )
      }
      onDismiss={close}
    >
      {log === undefined ? null : log === null ? (
        <p className="empty">Esta sesión ya no está en el historial.</p>
      ) : (
        <>
          <div>
            <h1 className="sheet-heading cardio-heading">
              {log.name}
              <span className="tags">
                <span className="tag">{log.machine ?? 'Cardio'}</span>
              </span>
            </h1>
            <p className="muted small-text">{fmtDate(log.startedAt)}</p>
          </div>
          <div className="stat-grid">
            <div className="card stat">
              <span className="stat-label">Duración</span>
              <span className="stat-value">{log.minutes !== null ? fmtDuration(log.minutes * 60_000) : '—'}</span>
            </div>
            <div className="card stat">
              <span className="stat-label">Distancia</span>
              <span className="stat-value">{log.distance !== null ? `${fmtNumber(log.distance)} km` : '—'}</span>
            </div>
            <div className="card stat">
              <span className="stat-label">Sensación</span>
              <span className="stat-value">{log.feeling ? FEELINGS[log.feeling] : '—'}</span>
              {log.feeling && <span className="stat-note">{log.feeling} de 5</span>}
            </div>
            <div className="card stat">
              <span className="stat-label">Pulsaciones</span>
              <span className="stat-value">{log.avgHeartRate ?? log.maxHeartRate ?? '—'}</span>
              {log.avgHeartRate !== null && <span className="stat-note">De media{log.maxHeartRate !== null && ` · máx. ${log.maxHeartRate}`}</span>}
              {log.avgHeartRate === null && log.maxHeartRate !== null && <span className="stat-note">Máximas</span>}
              {max?.from?.id === log.id && <span className="stat-note max-hint change">Es tu máximo</span>}
            </div>
          </div>
          {log.notes && <p className="card pre-line">{log.notes}</p>}
          {session && (
            <section className="card chart-card">
              <div className="chart-head">
                <h2>La sesión</h2>
                <span className="muted small-text">Como está ahora</span>
              </div>
              <CardioStrip blocks={session.blocks} />
              <CardioSteps blocks={session.blocks} max={max?.bpm} />
            </section>
          )}
          {editing && <CardioLogForm log={log} isNew={false} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} onDeleted={close} />}
        </>
      )}
    </Sheet>
  )
}
