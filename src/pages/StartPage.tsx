import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { choose, confirmDialog, notify } from '../lib/dialog'
import { CardioSteps, CardioStrip } from '../components/CardioPlan'
import { ReorderList } from '../components/ReorderList'
import { Icon } from '../components/icons'
import { CloseButton } from '../components/Sheet'
import { db, type CardioLog, type CardioSession, type Template } from '../db'
import {
  applyCardioImport,
  hardest,
  INTENSITIES,
  lastLogs,
  newLog,
  prepareCardioImport,
  sessionSummary,
  sortCardioSessions,
  totalSeconds,
} from '../lib/cardio'
import { cardioRun, useCardioRun } from '../lib/cardioRun'
import { exerciseLabel } from '../lib/exercises'
import { useFilming } from '../lib/filming'
import { fmtDuration, fmtShortDate } from '../lib/format'
import { useMaxHeartRate } from '../lib/heartRate'
import { restTimer } from '../lib/restTimer'
import { SHOW_SET_ONCE } from '../lib/setOnce'
import { useOpenSheet } from '../lib/sheets'
import { CardioLogForm } from '../sheets/CardioLogSheet'
import { saveTemplateOrder, sortTemplates } from '../lib/templateOrder'
import { templateStats, type TemplateStats } from '../lib/templateStats'
import { discardWorkout, getActiveWorkout, startWorkout } from '../lib/workouts'

export function StartPage() {
  const navigate = useNavigate()
  const openSheet = useOpenSheet()
  const active = useLiveQuery(() => getActiveWorkout().then((w) => w ?? null), [])
  const templates = useLiveQuery(async () => sortTemplates(await db.templates.toArray()), [])
  const workoutCount = useLiveQuery(() => db.workouts.count(), [])
  const exerciseNames = useLiveQuery(
    async () => new Map((await db.exercises.toArray()).map((e) => [e.id, exerciseLabel(e)] as const)),
    [],
  )
  const [preview, setPreview] = useState<Template | null>(null)
  const filming = useFilming()
  // When each template was last done and how long it takes.
  const stats = useLiveQuery(async () => templateStats(await db.templates.toArray(), await db.workouts.toArray()), [])

  async function start(template?: Template) {
    setPreview(null)
    if (active) {
      const choice = await choose(
        'Ya tienes un entreno en curso',
        [
          { label: 'Continuar el entreno', value: 'resume', style: 'primary' },
          { label: 'Descartarlo y empezar otro', value: 'discard', style: 'danger' },
          { label: 'Cancelar', value: null },
        ],
        `«${active.name}» sigue abierto.`,
      )
      if (choice === 'resume') {
        openSheet(`/workout/${active.id}`)
        return
      }
      if (choice !== 'discard') return
      await discardWorkout(active.id)
      restTimer.stop()
    }
    const id = await startWorkout(template)
    openSheet(`/workout/${id}`)
  }

  const names = (t: Template) => t.exercises.map((e) => exerciseNames?.get(e.exerciseId) ?? '?').join(', ')

  return (
    <div className="page">
      <header className="page-header">
        <h1>Entrenar</h1>
      </header>

      <button className="btn primary full" onClick={() => void start()}>
        Empezar entreno vacío
      </button>

      {/* The exercises to film this week (the Monday reminder opens the same page). */}
      <button className="card filming-card" onClick={() => openSheet('/filming')}>
        <Icon name="camera" size={22} />
        <span className="filming-card-text">
          <strong>Grabar esta semana</strong>
          <span className="muted small-text">
            {filming.length
              ? filming.map(({ exerciseId }) => exerciseNames?.get(exerciseId) ?? '?').join(', ')
              : 'Elige qué ejercicios te toca grabar'}
          </span>
        </span>
        <Icon name="chevronRight" size={18} />
      </button>

      {SHOW_SET_ONCE && workoutCount === 0 && (
        <button className="card hint-card" onClick={() => navigate('/settings')}>
          <strong>¿Vienes de Strong?</strong>
          <span className="muted small-text">Importa tu historial y tus rutinas desde el CSV que exporta Strong.</span>
          <span className="link">Importar ›</span>
        </button>
      )}

      <div className="section-head">
        <h2>Plantillas</h2>
        <button className="link strong" onClick={() => openSheet('/templates/new')}>
          ＋ Nueva
        </button>
      </div>

      {templates?.length === 0 && (
        <p className="empty">Aún no tienes plantillas. Crea una, o guarda un entreno como plantilla al terminarlo.</p>
      )}

      {/* Hold a template and drag it to change the order. */}
      <ReorderList className="template-grid" items={templates ?? []} keyOf={(t) => t.id} onReorder={(ids) => void saveTemplateOrder(ids)}>
        {(t) => (
          <button className="card template-card" onClick={() => setPreview(t)}>
            <strong>{t.name}</strong>
            <span className="muted small-text template-exercises">{names(t)}</span>
            {stats?.get(t.id) && <span className="muted small-text">{statsText(stats.get(t.id)!)}</span>}
          </button>
        )}
      </ReorderList>

      <CardioSection />

      {preview && (
        <TemplatePreview
          template={preview}
          names={exerciseNames}
          stats={stats?.get(preview.id)}
          onClose={() => setPreview(null)}
          onEdit={() => {
            setPreview(null)
            openSheet(`/templates/${preview.id}`)
          }}
          onStart={() => void start(preview)}
        />
      )}
    </div>
  )
}

/** "Último: 12 nov · Duración media: 1 h 52 min", and how many sessions that is of with `count`. */
function statsText({ lastUsed, average }: TemplateStats, count = false): string {
  const last = `Último: ${fmtShortDate(lastUsed)}`
  if (!average) return last
  const of = average.sessions === 1 ? '1 sesión' : `últimas ${average.sessions} sesiones`
  return `${last} · Duración media: ${fmtDuration(average.ms)}${count ? ` (${of})` : ''}`
}

interface PreviewProps {
  template: Template
  names?: Map<string, string>
  stats?: TemplateStats
  onClose: () => void
  onEdit: () => void
  onStart: () => void
}

/** A template at a glance, like Strong: its exercises and working sets, Editar and Empezar. */
function TemplatePreview({ template, names, stats, onClose, onEdit, onStart }: PreviewProps) {
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog template-preview"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="preview-head">
          <CloseButton onClick={onClose} />
          <h2 id="preview-title">{template.name}</h2>
          <button className="link strong" onClick={onEdit}>
            Editar
          </button>
        </div>
        {stats && <p className="muted small-text">{statsText(stats, true)}</p>}
        <ul className="preview-list">
          {template.exercises.map((e, i) => {
            const working = e.sets.filter((s) => s.type !== 'warmup').length
            return (
              <li key={i}>
                <span className="preview-sets">{working} ×</span>
                <span>{names?.get(e.exerciseId) ?? 'Ejercicio eliminado'}</span>
              </li>
            )
          })}
        </ul>
        {template.exercises.length === 0 && <p className="muted small-text">Esta plantilla no tiene ejercicios.</p>}
        <button className="btn primary full" onClick={onStart}>
          Empezar entreno
        </button>
      </div>
    </div>
  )
}

/**
 * Cardio in Entrenar: the sessions, each one opening its preview (Empezar, Ya la he hecho, Editar),
 * Nueva to make one and Importar to load them from a CSV (lib/cardio).
 */
function CardioSection() {
  const openSheet = useOpenSheet()
  const sessions = useLiveQuery(async () => sortCardioSessions(await db.cardioSessions.toArray()), [])
  const last = useLiveQuery(async () => lastLogs(await db.cardioLogs.toArray()), [])
  const run = useCardioRun()
  const max = useMaxHeartRate()
  const [preview, setPreview] = useState<CardioSession | null>(null)
  const [logging, setLogging] = useState<CardioLog | null>(null)

  async function onImport(file: File) {
    try {
      const plan = await prepareCardioImport(await file.text())
      const n = plan.sessions.length
      const ok = await confirmDialog({
        title: `¿Importar ${n} ${n === 1 ? 'sesión' : 'sesiones'} de cardio?`,
        message: [
          plan.sessions.map((s) => `«${s.name}» (${sessionSummary(s.blocks)})`).join(', ') + '.',
          plan.replaced.length ? `Sustituyen a las que ya tienes con el mismo nombre: ${plan.replaced.join(', ')}.` : '',
        ]
          .filter(Boolean)
          .join(' '),
        confirm: 'Importar',
      })
      if (ok) await applyCardioImport(plan)
    } catch (e) {
      await notify('No se ha podido importar', (e as Error).message)
    }
  }

  async function start(session: CardioSession) {
    setPreview(null)
    if (run) {
      const choice = await choose(
        'Ya tienes una sesión de cardio en marcha',
        [
          { label: 'Seguir con ella', value: 'resume', style: 'primary' },
          { label: 'Descartarla y empezar esta', value: 'discard', style: 'danger' },
          { label: 'Cancelar', value: null },
        ],
        `«${run.name}» sigue abierta.`,
      )
      if (choice === 'resume') openSheet('/cardio-run')
      if (choice !== 'discard') return
    }
    cardioRun.start(session)
    openSheet('/cardio-run')
  }

  return (
    <>
      <div className="section-head">
        <h2>Cardio</h2>
        <span className="section-actions">
          {/* A label, not a button that clicks the field: the iPhone opens Files only from a tap on it. */}
          <label className="link strong">
            Importar
            <input
              type="file"
              accept=".csv,text/csv,text/comma-separated-values"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void onImport(f)
              }}
            />
          </label>
          <button className="link strong" onClick={() => openSheet('/cardio/new')}>
            ＋ Nueva
          </button>
        </span>
      </div>

      {sessions?.length === 0 && (
        <p className="empty">Aún no tienes sesiones de cardio. Crea una, o impórtala de un CSV con una fila por paso.</p>
      )}

      <div className="template-grid">
        {sessions?.map((s) => {
          const top = hardest(s.blocks)
          const done = last?.get(s.id)
          return (
            <button key={s.id} className="card template-card cardio-card" onClick={() => setPreview(s)}>
              <span className="cardio-card-title">
                <strong>{s.name}</strong>
                {s.machine && (
                  <span className="tags">
                    <span className="tag">{s.machine}</span>
                  </span>
                )}
              </span>
              <span className="muted small-text">
                {sessionSummary(s.blocks)}
                {top && ` · hasta ${INTENSITIES[top].name.toLowerCase()}`}
              </span>
              <CardioStrip blocks={s.blocks} height={10} />
              {run?.sessionId === s.id ? (
                <span className="small-text link">En marcha</span>
              ) : (
                done && <span className="muted small-text">Última: {fmtShortDate(done.startedAt)}</span>
              )}
            </button>
          )
        })}
      </div>

      {preview && (
        <div className="dialog-backdrop" onClick={() => setPreview(null)}>
          <div
            className="dialog template-preview cardio-preview"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cardio-preview-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="preview-head">
              <CloseButton onClick={() => setPreview(null)} />
              <h2 id="cardio-preview-title">{preview.name}</h2>
              <button
                className="link strong"
                onClick={() => {
                  setPreview(null)
                  openSheet(`/cardio/${preview.id}`)
                }}
              >
                Editar
              </button>
            </div>
            <p className="muted small-text">
              {[preview.machine, sessionSummary(preview.blocks)].filter(Boolean).join(' · ')}
              {last?.get(preview.id) && ` · Última: ${fmtShortDate(last.get(preview.id)!.startedAt)}`}
            </p>
            <CardioStrip blocks={preview.blocks} height={14} />
            {preview.note && <p className="sticky-note pre-line">{preview.note}</p>}
            <CardioSteps blocks={preview.blocks} max={max?.bpm} />
            <button className="btn primary full" onClick={() => void start(preview)}>
              Empezar
            </button>
            <button
              className="btn full"
              onClick={() => {
                setPreview(null)
                setLogging(newLog(preview, Date.now(), Math.round(totalSeconds(preview.blocks) / 60), max?.bpm ?? null))
              }}
            >
              Ya la he hecho: guardarla
            </button>
          </div>
        </div>
      )}

      {logging && (
        <CardioLogForm
          log={logging}
          isNew
          level={1}
          onClose={() => setLogging(null)}
          onSaved={(saved) => {
            setLogging(null)
            openSheet(`/history/cardio/${saved.id}`)
          }}
        />
      )}
    </>
  )
}
