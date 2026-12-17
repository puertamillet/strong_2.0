import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { CardioProfile } from '../components/CardioPlan'
import { DurationWheels } from '../components/DurationWheels'
import { Icon } from '../components/icons'
import { CloseButton, Sheet } from '../components/Sheet'
import { SwipeToDelete } from '../components/SwipeToDelete'
import { db, newId, type CardioSession, type CardioStep } from '../db'
import {
  CARDIO_MACHINES,
  cleanSession,
  INTENSITIES,
  INTENSITY_LEVELS,
  sessionProblem,
  sessionSummary,
  STEP_NAMES,
  timesText,
} from '../lib/cardio'
import { confirmDialog, notify } from '../lib/dialog'
import { fmtClock } from '../lib/format'
import { haptic } from '../lib/haptics'
import { useCloseSheet } from '../lib/sheets'

/** /cardio/:id — create (id "new") or edit a cardio session. */
export function CardioSessionRoute() {
  const { id = 'new' } = useParams()
  return <CardioSessionEditor key={id} id={id} />
}

/**
 * The session's yellow note, as tall as its text: a long note is one line that wraps, so its rows
 * can't be counted, and in the sheet a text box would otherwise be squeezed to a sliver.
 */
function SessionNote({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  return (
    <textarea
      ref={ref}
      className="sticky-note cardio-edit-note"
      aria-label="Nota"
      placeholder="Nota: consejos para toda la sesión"
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

/** Most a block can be repeated. */
const MAX_TIMES = 99

/** The step being edited: of which block, and which one (null: a new one; block past the last: a new block). */
interface Editing {
  block: number
  step: number | null
}

function CardioSessionEditor({ id }: { id: string }) {
  const close = useCloseSheet()
  const isNew = id === 'new'
  const [draft, setDraft] = useState<CardioSession | null | undefined>(() =>
    isNew ? { id: newId(), name: '', blocks: [], updatedAt: Date.now() } : undefined,
  )
  const [original, setOriginal] = useState(() => (draft ? JSON.stringify(draft) : ''))
  const [editing, setEditing] = useState<Editing | null>(null)

  useEffect(() => {
    if (isNew) return
    void db.cardioSessions.get(id).then((s) => {
      setDraft(s ?? null)
      setOriginal(s ? JSON.stringify(s) : '')
    })
  }, [id, isNew])

  const update = (fn: (s: CardioSession) => void) =>
    setDraft((d) => {
      if (!d) return d
      const copy = structuredClone(d)
      fn(copy)
      return copy
    })

  async function onClose() {
    if (draft && JSON.stringify(draft) !== original) {
      const discard = await confirmDialog({
        title: '¿Descartar los cambios?',
        confirm: 'Descartar cambios',
        cancel: 'Seguir editando',
        danger: true,
      })
      if (!discard) return
    }
    close()
  }

  async function save() {
    if (!draft) return
    const problem = sessionProblem(draft)
    if (problem) {
      await notify('Falta algo', problem)
      return
    }
    await db.cardioSessions.put(cleanSession({ ...draft, updatedAt: Date.now() }))
    close()
  }

  async function remove() {
    if (!draft) return
    const ok = await confirmDialog({
      title: `¿Eliminar «${draft.name}»?`,
      message: 'Las veces que la hiciste se quedan en el historial.',
      confirm: 'Eliminar sesión',
      danger: true,
    })
    if (!ok) return
    await db.cardioSessions.delete(draft.id)
    close()
  }

  async function onBlockAction(bi: number, action: string) {
    if (action === 'up' || action === 'down') {
      const to = bi + (action === 'up' ? -1 : 1)
      update((s) => {
        const [block] = s.blocks.splice(bi, 1)
        s.blocks.splice(to, 0, block)
      })
    } else if (action === 'copy') {
      update((s) => {
        s.blocks.splice(bi + 1, 0, structuredClone(s.blocks[bi]))
      })
    } else if (action === 'remove') {
      const ok = await confirmDialog({ title: '¿Quitar este bloque?', message: 'Se quitan sus pasos.', confirm: 'Quitar', danger: true })
      if (!ok) return
      haptic()
      update((s) => {
        s.blocks.splice(bi, 1)
      })
    }
  }

  function saveStep(step: CardioStep) {
    if (!editing) return
    const { block, step: index } = editing
    update((s) => {
      if (block >= s.blocks.length) s.blocks.push({ times: 1, steps: [step] })
      else if (index === null) s.blocks[block].steps.push(step)
      else s.blocks[block].steps[index] = step
    })
    setEditing(null)
  }

  function removeStep(bi: number, si: number) {
    update((s) => {
      s.blocks[bi].steps.splice(si, 1)
      if (!s.blocks[bi].steps.length) s.blocks.splice(bi, 1)
    })
  }

  const title = isNew ? 'Nueva sesión de cardio' : 'Editar sesión'
  const machines: string[] = [...CARDIO_MACHINES]
  if (draft?.machine && !machines.includes(draft.machine)) machines.push(draft.machine)
  const editedStep = editing && draft && editing.step !== null ? draft.blocks[editing.block]?.steps[editing.step] : undefined

  return (
    <Sheet
      label={title}
      title={title}
      left={<CloseButton onClick={() => void onClose()} />}
      right={
        draft && (
          <button className="link strong" onClick={() => void save()}>
            Guardar
          </button>
        )
      }
    >
      {draft === undefined ? null : draft === null ? (
        <p className="empty">Esta sesión ya no existe.</p>
      ) : (
        <>
          <input
            className="title-input"
            placeholder="Nombre de la sesión"
            aria-label="Nombre de la sesión"
            value={draft.name}
            onChange={(e) => {
              const v = e.target.value
              update((s) => {
                s.name = v
              })
            }}
          />
          <div className="form">
            <label>
              Máquina
              <select
                value={draft.machine ?? ''}
                onChange={(e) => {
                  const v = e.target.value
                  update((s) => {
                    if (v) s.machine = v
                    else delete s.machine
                  })
                }}
              >
                <option value="">Ninguna</option>
                {machines.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
          </div>
          <SessionNote
            value={draft.note ?? ''}
            onChange={(v) =>
              update((s) => {
                s.note = v
              })
            }
          />

          {draft.blocks.length > 0 && (
            <div className="cardio-edit-summary">
              <CardioProfile blocks={draft.blocks} height={44} />
              <span className="muted small-text">{sessionSummary(draft.blocks)}</span>
            </div>
          )}

          {draft.blocks.map((b, bi) => (
            <section key={bi} className="card cardio-edit-block">
              <div className="cardio-edit-head">
                <div className="times-stepper">
                  <button
                    className="icon-btn"
                    aria-label="Una vez menos"
                    disabled={b.times <= 1}
                    onClick={() =>
                      update((s) => {
                        s.blocks[bi].times = Math.max(1, b.times - 1)
                      })
                    }
                  >
                    −
                  </button>
                  <span className="times-text">
                    {b.times > 1 && <Icon name="repeat" size={16} />}
                    {timesText(b.times)}
                  </span>
                  <button
                    className="icon-btn"
                    aria-label="Una vez más"
                    disabled={b.times >= MAX_TIMES}
                    onClick={() =>
                      update((s) => {
                        s.blocks[bi].times = Math.min(MAX_TIMES, b.times + 1)
                      })
                    }
                  >
                    +
                  </button>
                </div>
                <label className="select-chip" title="Más opciones">
                  ⋯
                  <select value="" onChange={(e) => void onBlockAction(bi, e.target.value)} aria-label="Opciones del bloque">
                    <option value="" disabled>
                      Opciones
                    </option>
                    {bi > 0 && <option value="up">Mover arriba</option>}
                    {bi < draft.blocks.length - 1 && <option value="down">Mover abajo</option>}
                    <option value="copy">Duplicar</option>
                    <option value="remove">Quitar</option>
                  </select>
                </label>
              </div>
              <ul className="cardio-edit-steps">
                {b.steps.map((st, si) => (
                  <li key={si}>
                    <SwipeToDelete label={`Borrar el paso ${st.name}`} onDelete={() => removeStep(bi, si)}>
                      <button className="cardio-step" onClick={() => setEditing({ block: bi, step: si })}>
                        <span className={`cardio-step-bar int-fill-${st.intensity}`} aria-hidden="true" />
                        <span className="cardio-step-text">
                          <span className="cardio-step-name">
                            {st.name}
                            <span className={`int-text-${st.intensity}`}> · {INTENSITIES[st.intensity].name}</span>
                          </span>
                          {st.cue && <span className="muted small-text">{st.cue}</span>}
                        </span>
                        <span className="cardio-step-time">{fmtClock(st.seconds)}</span>
                      </button>
                    </SwipeToDelete>
                  </li>
                ))}
              </ul>
              {/* A step on its own needs no more; once it repeats, the block can take more steps. */}
              {(b.times > 1 || b.steps.length > 1) && (
                <button className="btn ghost full" onClick={() => setEditing({ block: bi, step: null })}>
                  ＋ Añadir paso al bloque
                </button>
              )}
            </section>
          ))}

          {draft.blocks.length === 0 && (
            <p className="empty">
              Añade los pasos de la sesión. Para repetir unos pasos (8 × 40 s de trabajo y 20 s de recuperación), pulsa + en su
              bloque.
            </p>
          )}

          <div className="stack">
            <button className="btn primary-outline" onClick={() => setEditing({ block: draft.blocks.length, step: null })}>
              Añadir paso
            </button>
            {!isNew && (
              <button className="btn danger" onClick={() => void remove()}>
                Eliminar sesión
              </button>
            )}
          </div>
        </>
      )}
      {editing && (
        <StepEditor
          key={`${editing.block}-${editing.step}`}
          step={editedStep}
          onClose={() => setEditing(null)}
          onSave={saveStep}
          onDelete={
            editing.step !== null
              ? () => {
                  removeStep(editing.block, editing.step!)
                  setEditing(null)
                }
              : undefined
          }
        />
      )}
    </Sheet>
  )
}

const NEW_STEP: CardioStep = { name: 'Trabajo', seconds: 60, intensity: 3 }

/** Most a step can last: an hour. */
const MAX_STEP = 60 * 60

/** A step: its name, how long, how hard and what to do. */
function StepEditor({
  step,
  onClose,
  onSave,
  onDelete,
}: {
  /** The step to edit; none for a new one. */
  step?: CardioStep
  onClose: () => void
  onSave: (step: CardioStep) => void
  onDelete?: () => void
}) {
  const [draft, setDraft] = useState<CardioStep>(() => structuredClone(step ?? NEW_STEP))
  const set = (patch: Partial<CardioStep>) => setDraft((d) => ({ ...d, ...patch }))

  async function save() {
    if (!(draft.seconds > 0)) {
      await notify('¿Cuánto dura?', 'Elige el tiempo del paso.')
      return
    }
    const clean: CardioStep = { name: draft.name.trim() || INTENSITIES[draft.intensity].name, seconds: draft.seconds, intensity: draft.intensity }
    if (draft.cue?.trim()) clean.cue = draft.cue.trim()
    onSave(clean)
  }

  const title = step ? 'Editar paso' : 'Nuevo paso'
  return (
    <Sheet
      level={2}
      label={title}
      title={title}
      left={<CloseButton onClick={onClose} />}
      right={
        <button className="link strong" onClick={() => void save()}>
          Guardar
        </button>
      }
    >
      <div className="form">
        <label>
          Nombre
          <input value={draft.name} placeholder="Por ejemplo, Trabajo" onChange={(e) => set({ name: e.target.value })} />
        </label>
        <div className="chips">
          {STEP_NAMES.map((n) => (
            <button key={n} className="chip" aria-pressed={draft.name === n} onClick={() => set({ name: n })}>
              {n}
            </button>
          ))}
        </div>
        <div className="field">
          <span className="field-label">Duración</span>
          <DurationWheels seconds={draft.seconds} step={5} max={MAX_STEP} onChange={(seconds) => set({ seconds })} />
        </div>
        <div className="field">
          <span className="field-label" id="intensity-label">
            Intensidad
          </span>
          <div className="intensity-picker" role="radiogroup" aria-labelledby="intensity-label">
            {INTENSITY_LEVELS.map((l) => (
              <button key={l} role="radio" className={`int-${l}`} aria-checked={draft.intensity === l} onClick={() => set({ intensity: l })}>
                <span className="intensity-dot" aria-hidden="true" />
                <span className="intensity-name">{INTENSITIES[l].name}</span>
              </button>
            ))}
          </div>
          <p className="field-hint">{INTENSITIES[draft.intensity].talk}.</p>
        </div>
        <label>
          Qué hacer
          <textarea
            value={draft.cue ?? ''}
            placeholder="Por ejemplo, ritmo alto y constante"
            onChange={(e) => set({ cue: e.target.value })}
          />
        </label>
        {onDelete && (
          <button className="btn danger" onClick={onDelete}>
            Eliminar paso
          </button>
        )}
      </div>
    </Sheet>
  )
}
