import { describe, expect, it } from 'vitest'
import type { CardioBlock } from '../db'
import { activeTime, endedRun, isOver, movedRun, nextStep, pausedRun, planTime, previousStep, resumedRun, startRun } from '../lib/cardioRun'
import { stepAt, unroll } from '../lib/cardio'

// 60 s warm-up, 2 × (20 s hard + 10 s easy), 30 s cool-down: 150 s.
const blocks: CardioBlock[] = [
  { times: 1, steps: [{ name: 'Calentamiento', seconds: 60, intensity: 1 }] },
  {
    times: 2,
    steps: [
      { name: 'Trabajo', seconds: 20, intensity: 5 },
      { name: 'Recupera', seconds: 10, intensity: 1 },
    ],
  },
  { times: 1, steps: [{ name: 'Vuelta a la calma', seconds: 30, intensity: 1 }] },
]
const T0 = 1_000_000
const at = (s: number) => T0 + s * 1000
const run = startRun({ id: 's', name: 'Prueba', machine: 'Air bike', blocks }, T0)
const step = (r: typeof run, s: number) => stepAt(unroll(blocks), planTime(r, at(s)))

describe('a cardio session under way', () => {
  it('runs through the plan with the clock, and stops counting at its end', () => {
    expect(run).toMatchObject({ sessionId: 's', name: 'Prueba', machine: 'Air bike', at: 0, since: T0, activeMs: 0 })
    expect(run).not.toHaveProperty('note')
    expect(planTime(run, at(65))).toBe(65)
    expect(step(run, 65)).toBe(1)
    expect(isOver(run, at(149))).toBe(false)
    expect(isOver(run, at(150))).toBe(true)
    expect(planTime(run, at(400))).toBe(150)
    expect(activeTime(run, at(400))).toBe(150_000)
  })

  it('a pause stops the plan and the time done; going on starts from there', () => {
    const paused = pausedRun(run, at(30))
    expect(paused).toMatchObject({ at: 30, since: null, activeMs: 30_000 })
    expect(planTime(paused, at(500))).toBe(30)
    expect(pausedRun(paused, at(600))).toBe(paused)
    const resumed = resumedRun(paused, at(100))
    expect(planTime(resumed, at(110))).toBe(40)
    expect(activeTime(resumed, at(110))).toBe(40_000)
    expect(resumedRun(resumed, at(120))).toBe(resumed)
  })

  it('skips to the next step and back to the start of the one before', () => {
    const skipped = nextStep(run, at(10)) // from the warm-up to the first hard step
    expect(skipped).toMatchObject({ at: 60, since: at(10), activeMs: 10_000 })
    expect(step(skipped, 15)).toBe(1)
    const back = previousStep(skipped, at(25)) // 15 s into the hard step: back to the warm-up
    expect(back).toMatchObject({ at: 0, since: at(25), activeMs: 25_000 })
    expect(previousStep(back, at(26)).at).toBe(0) // the first step has none before
    // Paused, it stays paused where it lands.
    expect(nextStep(pausedRun(run, at(5)), at(50))).toMatchObject({ at: 60, since: null, activeMs: 5000 })
  })

  it('skipping the last step ends it; once over, back goes to the last step, paused', () => {
    const last = movedRun(run, 120, at(10))
    const over = nextStep(last, at(20))
    expect(over).toMatchObject({ at: 150, since: null, activeMs: 20_000 })
    expect(isOver(over, at(20))).toBe(true)
    expect(resumedRun(over, at(30))).toBe(over)
    expect(previousStep(over, at(30))).toMatchObject({ at: 120, since: null })
    expect(movedRun(run, -5, at(1)).at).toBe(0)
  })

  it('ends at the end of the plan with the time done up to there', () => {
    const paused = pausedRun(run, at(50))
    expect(endedRun(paused, at(80))).toBe(paused) // paused, it doesn't run out
    const running = resumedRun(pausedRun(run, at(50)), at(70)) // 20 s paused
    const done = endedRun(running, at(500))
    expect(done).toMatchObject({ at: 150, since: null, activeMs: 150_000 })
    expect(endedRun(done, at(600))).toBe(done)
  })
})
