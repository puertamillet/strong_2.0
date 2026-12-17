import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CardioSteps, CardioStrip, IntensityChip } from '../components/CardioPlan'
import { Icon } from '../components/icons'
import { CloseButton, MinimizeButton, Sheet } from '../components/Sheet'
import type { CardioLog } from '../db'
import { INTENSITIES, newLog, stepAt, totalSeconds, unroll } from '../lib/cardio'
import { activeTime, cardioRun, planTime, setCardioSound, useCardioRun, useCardioSound, type CardioRun } from '../lib/cardioRun'
import { confirmDialog } from '../lib/dialog'
import { fmtClock, fmtDuration } from '../lib/format'
import { useCloseSheet } from '../lib/sheets'
import { useNow } from '../lib/useNow'
import { CardioLogForm } from './CardioLogSheet'

/** /cardio-run — the cardio session under way, step by step. */
export function CardioRunRoute() {
  const run = useCardioRun()
  const close = useCloseSheet()
  if (!run) {
    return (
      <Sheet label="Cardio" left={<CloseButton onClick={close} />} onDismiss={close}>
        <p className="empty">No hay ninguna sesión de cardio en marcha.</p>
      </Sheet>
    )
  }
  return <CardioRunView run={run} />
}

/** Whole minutes done, for the log. */
const minutesDone = (run: CardioRun) => Math.round(activeTime(run, Date.now()) / 60_000)

/**
 * The session under way: the step to do now, big, with what to do, how hard and a countdown; then
 * what comes after, the whole session with where you are, and its steps. The ping sounds and the
 * iPhone vibrates at each change (lib/cardioRun). Terminar, or the end of the last step, asks how
 * it went and logs it.
 */
function CardioRunView({ run }: { run: CardioRun }) {
  const minimize = useCloseSheet()
  const navigate = useNavigate()
  const location = useLocation()
  const now = useNow(250)
  const sound = useCardioSound()
  const [logging, setLogging] = useState<CardioLog | null>(null)
  const steps = useMemo(() => unroll(run.blocks), [run.blocks])
  const total = totalSeconds(run.blocks)
  const at = planTime(run, now)
  const over = at >= total
  const index = stepAt(steps, at)
  const step = steps[index]
  const next = steps[index + 1]
  const left = step ? Math.max(0, step.end - at) : 0
  const running = run.since !== null

  function askHowItWent() {
    cardioRun.pause()
    setLogging(newLog({ id: run.sessionId, name: run.name, machine: run.machine }, run.startedAt, minutesDone(run)))
  }

  // When the last step is over, how it went (once: closing it leaves the session there to save later).
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    if (!over || asked) return
    setAsked(true)
    askHowItWent()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over, asked])

  async function finish() {
    if (!over) {
      const ok = await confirmDialog({
        title: '¿Terminar la sesión?',
        message: `Llevas ${fmtDuration(activeTime(run, Date.now()))}. Se guarda lo que has hecho.`,
        confirm: 'Terminar',
        cancel: 'Seguir',
      })
      if (!ok) return
    }
    askHowItWent()
  }

  async function discard() {
    const ok = await confirmDialog({
      title: '¿Descartar la sesión?',
      message: 'No se guardará en el historial.',
      confirm: 'Descartar sesión',
      cancel: 'Seguir',
      danger: true,
    })
    if (!ok) return
    cardioRun.clear()
    minimize()
  }

  return (
    <Sheet
      label="Sesión de cardio en marcha"
      left={<MinimizeButton onClick={minimize} />}
      title={<span className="sheet-clock">{fmtClock(activeTime(run, now) / 1000)}</span>}
      right={
        <button className="btn small finish" onClick={() => void finish()}>
          Terminar
        </button>
      }
      onDismiss={minimize}
    >
      <h1 className="sheet-heading cardio-heading">
        {run.name}
        {run.machine && (
          <span className="tags">
            <span className="tag">{run.machine}</span>
          </span>
        )}
      </h1>

      {over || !step ? (
        <section className="card cardio-now over" aria-live="polite">
          <span className="cardio-done-mark">
            <Icon name="check" size={30} />
          </span>
          <h2>Sesión terminada</h2>
          <p className="muted">{fmtDuration(activeTime(run, now))} de cardio. Guarda cómo ha ido.</p>
          <button className="btn finish full" onClick={askHowItWent}>
            Guardar cómo ha ido
          </button>
        </section>
      ) : (
        <section className={`card cardio-now int-${step.intensity}`}>
          <span className="cardio-now-label">
            {step.name}
            {step.times > 1 && ` · ${step.round} de ${step.times}`}
          </span>
          <p className="cardio-now-cue" aria-live="polite">
            {step.cue || INTENSITIES[step.intensity].name}
          </p>
          <IntensityChip level={step.intensity} />
          <div
            className={`cardio-countdown ${running ? '' : 'paused'}`}
            role="timer"
            aria-label={`Quedan ${fmtClock(Math.ceil(left))} de ${step.name}`}
          >
            {fmtClock(Math.ceil(left))}
          </div>
          <div className="cardio-step-progress" aria-hidden="true">
            <span className={`int-fill-${step.intensity}`} style={{ width: `${(left / step.seconds) * 100}%` }} />
          </div>
          {!running && <span className="cardio-paused muted small-text">En pausa</span>}
          <div className="cardio-controls">
            <button className="btn" aria-label="Paso anterior" onClick={() => cardioRun.previous()}>
              <Icon name="chevronLeft" size={26} />
            </button>
            {running ? (
              <button className="btn primary-outline" onClick={() => cardioRun.pause()}>
                Pausa
              </button>
            ) : (
              <button className="btn primary" onClick={() => cardioRun.resume()}>
                Seguir
              </button>
            )}
            <button className="btn" aria-label="Paso siguiente" onClick={() => cardioRun.next()}>
              <Icon name="chevronRight" size={26} />
            </button>
          </div>
        </section>
      )}

      {!over && step && (
        <div className="cardio-next">
          <span className="cardio-next-label">Después</span>
          {next ? (
            <span className="cardio-next-text">
              <span>
                <strong>{next.name}</strong> · {fmtClock(next.seconds)} <IntensityChip level={next.intensity} talk={false} />
              </span>
              {next.cue && <span className="muted small-text">{next.cue}</span>}
            </span>
          ) : (
            <span className="cardio-next-text">Nada más: es el último paso.</span>
          )}
        </div>
      )}

      <section className="card cardio-plan">
        <CardioStrip blocks={run.blocks} at={at} height={16} />
        <div className="cardio-plan-foot">
          <span className="muted small-text">
            {over ? `${steps.length} de ${steps.length} pasos` : `Paso ${index + 1} de ${steps.length} · quedan ${fmtClock(total - at)}`}
          </span>
          <button
            className="icon-btn"
            aria-label={sound ? 'Quitar el sonido de los cambios' : 'Poner el sonido de los cambios'}
            aria-pressed={sound}
            onClick={() => setCardioSound(!sound)}
          >
            <Icon name={sound ? 'sound' : 'soundOff'} size={20} />
          </button>
        </div>
      </section>

      {run.note && <p className="sticky-note pre-line">{run.note}</p>}

      <section className="card">
        <CardioSteps blocks={run.blocks} current={over ? null : step} />
      </section>

      <p className="muted small-text">
        {sound ? 'En cada cambio de paso suena el ping y vibra' : 'En cada cambio de paso vibra (el sonido está quitado)'}, con
        la app en pantalla, que no se apaga sola. Si bloqueas el iPhone o vas a otra app, la cuenta sigue, pero no avisa hasta
        que vuelvas.
      </p>

      <div className="stack">
        <button className="btn danger" onClick={() => void discard()}>
          Descartar sesión
        </button>
      </div>

      {logging && (
        <CardioLogForm
          log={logging}
          isNew
          onClose={() => setLogging(null)}
          onSaved={(saved) => {
            // Its page takes the place of this one, then the session under way goes.
            navigate(`/history/cardio/${saved.id}`, { replace: true, state: location.state })
            cardioRun.clear()
          }}
        />
      )}
    </Sheet>
  )
}
