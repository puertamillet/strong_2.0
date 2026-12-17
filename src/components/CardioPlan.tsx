import type { CardioBlock, Intensity } from '../db'
import { hardest, INTENSITIES, timesText, totalSeconds, unroll, type PlannedStep } from '../lib/cardio'
import { fmtClock, fmtDuration } from '../lib/format'
import { Icon } from './icons'

/** Width of the profile in its own units; it stretches to the width of the card. */
const W = 1000
/** Space between two steps, in the same units. */
const GAP = 4

/**
 * A cardio session at a glance: a bar per step, as wide as it is long and as tall as it is hard,
 * in the colour of its intensity. With `at` (seconds into the session), what is done is paler and
 * a line marks where it is.
 */
export function CardioProfile({ blocks, at, height = 56 }: { blocks: CardioBlock[]; at?: number; height?: number }) {
  const steps = unroll(blocks)
  const total = totalSeconds(blocks)
  if (!total) return null
  const x = (t: number) => (t / total) * W
  const top = hardest(blocks)
  return (
    <svg
      className="cardio-profile"
      viewBox={`0 0 ${W} ${height}`}
      preserveAspectRatio="none"
      height={height}
      role="img"
      aria-label={`Perfil de la sesión: ${fmtDuration(total * 1000)}${top ? `, hasta ${INTENSITIES[top].name.toLowerCase()}` : ''}`}
    >
      {steps.map((s, i) => {
        const h = (s.intensity / 5) * height
        return (
          <rect
            key={i}
            className={`int-fill-${s.intensity} ${at !== undefined && s.end <= at ? 'done' : ''}`}
            x={x(s.start)}
            y={height - h}
            width={Math.max(1, x(s.end) - x(s.start) - GAP)}
            height={h}
          />
        )
      })}
      {at !== undefined && at < total && <line className="cardio-marker" x1={x(at)} x2={x(at)} y1={0} y2={height} vectorEffect="non-scaling-stroke" />}
    </svg>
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
