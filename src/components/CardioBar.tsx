import { useLocation } from 'react-router-dom'
import { stepAt, totalSeconds, unroll } from '../lib/cardio'
import { activeTime, planTime, useCardioRun } from '../lib/cardioRun'
import { fmtClock } from '../lib/format'
import { useOpenSheet } from '../lib/sheets'
import { useNow } from '../lib/useNow'
import { Icon } from './icons'

/** The cardio session under way, minimised above the tab bar like a workout: tap to open it again. */
export function CardioBar() {
  const run = useCardioRun()
  const { pathname } = useLocation()
  const openSheet = useOpenSheet()
  const now = useNow(1000, Boolean(run))
  if (!run || pathname === '/cardio-run') return null
  const steps = unroll(run.blocks)
  const at = planTime(run, now)
  const step = steps[stepAt(steps, at)]
  const over = at >= totalSeconds(run.blocks) || !step
  const status = over ? 'Terminada' : run.since === null ? 'En pausa' : `${step.name} ${fmtClock(Math.ceil(step.end - at))}`

  return (
    <button className="workout-bar" onClick={() => openSheet('/cardio-run')} aria-label={`Abrir la sesión de cardio, ${run.name}`}>
      <Icon name="cardio" size={22} />
      <span className="workout-bar-text">
        <strong>{run.name}</strong>
        <span className="muted">{fmtClock(activeTime(run, now) / 1000)}</span>
      </span>
      <span className={`workout-bar-rest ${over || run.since === null ? '' : `int-${step.intensity}`}`}>{status}</span>
      <Icon name="chevronUp" size={22} />
    </button>
  )
}
