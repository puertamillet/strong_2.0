import type { CardioBlock, Intensity } from '../db'
import { hardest, INTENSITIES, INTENSITY_LEVELS, stepAt, timesText, totalSeconds, unroll, type PlannedStep } from '../lib/cardio'
import { fmtClock, fmtDuration } from '../lib/format'
import { askMaxHeartRate, fmtZone, zoneRange, ZONES, type MaxHeartRate } from '../lib/heartRate'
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

/**
 * How hard a step is, by the talk test: «Muy fuerte · Solo palabras sueltas». With the maximum heart
 * rate, also its pulse: «Suave ♥ 93–111».
 */
export function IntensityChip({ level, talk = true, max }: { level: Intensity; talk?: boolean; max?: number | null }) {
  const { name, talk: text } = INTENSITIES[level]
  return (
    <span className={`intensity-chip int-${level}`}>
      <span className="intensity-dot" aria-hidden="true" />
      {name}
      {talk && <span className="intensity-talk"> · {text}</span>}
      {max != null && <HeartRange max={max} level={level} />}
    </span>
  )
}

/** «♥ 148–167»: the pulse of an intensity, for a maximum heart rate. */
function HeartRange({ max, level }: { max: number; level: Intensity }) {
  return (
    <span className={`heart-range int-${level}`}>
      <Icon name="heart" size={12} />
      {fmtZone(zoneRange(max, level))}
    </span>
  )
}

/** The five zones for a maximum heart rate: each intensity, its share of the maximum and its pulse. */
export function ZoneTable({ max }: { max: number }) {
  return (
    <ol className="zone-table" aria-label="Tus zonas de pulsaciones">
      {INTENSITY_LEVELS.map((l) => (
        <li key={l} className={`int-${l}`}>
          <span className="intensity-dot" aria-hidden="true" />
          <span className="zone-name">
            <span className="zone-number">Z{l}</span> <strong className={`int-text-${l}`}>{INTENSITIES[l].name}</strong>
          </span>
          <span className="zone-share">
            {ZONES[l].from}–{ZONES[l].to} %
          </span>
          <span className="zone-range">{fmtZone(zoneRange(max, l))}</span>
        </li>
      ))}
    </ol>
  )
}

/**
 * The pulse to go at in the step under way, from the maximum heart rate. Without one, the button to
 * set it; nothing while it loads.
 */
export function HeartRateTarget({ max, level }: { max: MaxHeartRate | null | undefined; level: Intensity }) {
  if (max === undefined) return null
  if (max === null) {
    return (
      <button className="link heart-target-set" onClick={() => void askMaxHeartRate(null)}>
        <Icon name="heart" size={16} />
        ¿A qué pulsaciones? Pon tu máximo
      </button>
    )
  }
  const [low, high] = zoneRange(max.bpm, level)
  return (
    <span className="heart-target">
      <Icon name="heart" size={22} />
      <strong>{fmtZone([low, high])}</strong>
      <span className="heart-target-unit">ppm</span>
    </span>
  )
}

/**
 * The session's steps, block by block: a block repeated says how many times. While it is being
 * done (`current`), the step under way stands out and the blocks before it are paler. With the
 * maximum heart rate (`max`), each step also has its pulse under its time.
 */
export function CardioSteps({ blocks, current, max }: { blocks: CardioBlock[]; current?: PlannedStep | null; max?: number | null }) {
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
                  <span className="cardio-step-side">
                    <span className="cardio-step-time">{fmtClock(s.seconds)}</span>
                    {max != null && <HeartRange max={max} level={s.intensity} />}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        )
      })}
    </ol>
  )
}
