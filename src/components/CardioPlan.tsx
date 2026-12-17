import type { CardioBlock, Intensity } from '../db'
import { hardest, INTENSITIES, stepAt, timesText, totalSeconds, unroll, type PlannedStep } from '../lib/cardio'
import { fmtClock, fmtDuration } from '../lib/format'
import { Icon } from './icons'

/** Space between two steps of the strip, in px (also in the CSS: .cardio-strip-steps). */
const GAP = 2

/**
 * A cardio session at a glance: a strip with a piece per step, as wide as the step is long, in the
 * colour of its intensity; all the same height. With `at` (seconds into the session), what is done
 * is paler and a line marks where it is.
 */
export function CardioStrip({ blocks, at, height = 12 }: { blocks: CardioBlock[]; at?: number; height?: number }) {
  const steps = unroll(blocks)
  const total = totalSeconds(blocks)
  if (!total) return null
  const top = hardest(blocks)
  // The steps share what the gaps leave, in proportion to their time: where `at` falls is that share
  // of the time gone, plus the gaps before its step.
  const marker =
    at !== undefined && at < total ? `calc((100% - ${(steps.length - 1) * GAP}px) * ${at / total} + ${stepAt(steps, at) * GAP}px)` : null
  return (
    <div
      className="cardio-strip"
      style={{ height }}
      role="img"
      aria-label={`La sesión: ${fmtDuration(total * 1000)}${top ? `, hasta ${INTENSITIES[top].name.toLowerCase()}` : ''}`}
    >
      <div className="cardio-strip-steps">
        {steps.map((s, i) => (
          <span
            key={i}
            className={`int-fill-${s.intensity} ${at !== undefined && s.end <= at ? 'done' : ''}`}
            style={{ flexGrow: s.seconds }}
          />
        ))}
      </div>
      {marker && <span className="cardio-strip-marker" style={{ left: marker }} />}
    </div>
  )
}

/** How hard a step is, by the talk test: «Muy fuerte · Solo palabras sueltas». */
export function IntensityChip({ level, talk = true }: { level: Intensity; talk?: boolean }) {
  const { name, talk: text } = INTENSITIES[level]
  return (
    <span className={`intensity-chip int-${level}`}>
      <span className="intensity-dot" aria-hidden="true" />
      {name}
      {talk && <span className="intensity-talk"> · {text}</span>}
    </span>
  )
}

/**
 * The session's steps, block by block: a block repeated says how many times. While it is being
 * done (`current`), the step under way stands out and the blocks before it are paler.
 */
export function CardioSteps({ blocks, current }: { blocks: CardioBlock[]; current?: PlannedStep | null }) {
  return (
    <ol className="cardio-steps">
      {blocks.map((b, bi) => {
        const state = current ? (bi < current.block ? 'done' : bi === current.block ? 'now' : '') : ''
        return (
          <li key={bi} className={`cardio-block ${b.times > 1 ? 'repeated' : ''} ${state}`}>
            {b.times > 1 && (
              <div className="cardio-block-head">
                <Icon name="repeat" size={16} />
                {timesText(b.times)}
                {state === 'now' && current && <span className="muted"> · vas por la {current.round}.ª</span>}
              </div>
            )}
            <ul>
              {b.steps.map((s, si) => (
                <li key={si} className={`cardio-step ${state === 'now' && current?.index === si ? 'now' : ''}`}>
                  <span className={`cardio-step-bar int-fill-${s.intensity}`} aria-hidden="true" />
                  <span className="cardio-step-text">
                    <span className="cardio-step-name">
                      {s.name}
                      <span className={`int-text-${s.intensity}`}> · {INTENSITIES[s.intensity].name}</span>
                    </span>
                    {s.cue && <span className="muted small-text">{s.cue}</span>}
                  </span>
                  <span className="cardio-step-time">{fmtClock(s.seconds)}</span>
                </li>
              ))}
            </ul>
          </li>
        )
      })}
    </ol>
  )
}
