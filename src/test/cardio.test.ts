import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, type CardioBlock, type CardioLog, type CardioSession } from '../db'
import { createBackup, restoreBackup } from '../lib/backup'
import {
  applyCardioImport,
  cardioCsv,
  cleanSession,
  fmtMinSec,
  hardest,
  heartRateText,
  lastLogs,
  logFigures,
  newLog,
  parseCardioCsv,
  parseDuration,
  parseIntensity,
  prepareCardioImport,
  sessionProblem,
  sessionSummary,
  stepAt,
  stepCount,
  totalSeconds,
  unroll,
} from '../lib/cardio'
import { weeklyStats } from '../lib/stats'

// A made-up session: 3 min warm-up, 6 × (30 s hard + 1 min easy), 2 min cool-down.
const blocks: CardioBlock[] = [
  { times: 1, steps: [{ name: 'Calentamiento', seconds: 180, intensity: 1 }] },
  {
    times: 6,
    steps: [
      { name: 'Trabajo', seconds: 30, intensity: 4, cue: 'Rápido' },
      { name: 'Recupera', seconds: 60, intensity: 1 },
    ],
  },
  { times: 1, steps: [{ name: 'Vuelta a la calma', seconds: 120, intensity: 2 }] },
]
const session: CardioSession = { id: 's1', name: 'Intervalos', machine: 'Remo', note: 'Sin soltar', blocks, updatedAt: 0 }

describe('a cardio session', () => {
  it('unrolls its blocks, round after round, with when each step starts', () => {
    const steps = unroll(blocks)
    expect(steps).toHaveLength(14)
    expect(stepCount(blocks)).toBe(14)
    expect(totalSeconds(blocks)).toBe(180 + 6 * 90 + 120)
    expect(steps[1]).toMatchObject({ name: 'Trabajo', block: 1, round: 1, times: 6, index: 0, start: 180, end: 210 })
    expect(steps[12]).toMatchObject({ name: 'Recupera', round: 6, index: 1, start: 660, end: 720 })
    expect(steps[13]).toMatchObject({ name: 'Vuelta a la calma', start: 720, end: 840 })
    expect(hardest(blocks)).toBe(4)
    expect(hardest([])).toBeNull()
    expect(sessionSummary(blocks)).toBe('14 min · 14 pasos')
    expect(sessionSummary([{ times: 1, steps: [blocks[0].steps[0]] }])).toBe('3 min · 1 paso')
  })

  it('knows the step under way at each second, the last one once over', () => {
    const steps = unroll(blocks)
    expect(stepAt(steps, 0)).toBe(0)
    expect(stepAt(steps, 179.9)).toBe(0)
    expect(stepAt(steps, 180)).toBe(1)
    expect(stepAt(steps, 839)).toBe(13)
    expect(stepAt(steps, 5000)).toBe(13)
    expect(stepAt([], 0)).toBe(-1)
  })

  it('is saved trimmed and without empty blocks, and says what keeps it from being saved', () => {
    expect(sessionProblem({ name: ' ', blocks })).toBe('Ponle un nombre a la sesión.')
    expect(sessionProblem({ name: 'A', blocks: [{ times: 2, steps: [] }] })).toBe('Añade al menos un paso.')
    expect(sessionProblem({ name: 'A', blocks: [{ times: 1, steps: [{ name: 'X', seconds: 0, intensity: 1 }] }] })).toBe(
      'Cada paso tiene que durar algo.',
    )
    expect(sessionProblem(session)).toBeNull()
    const messy: CardioSession = {
      id: 's2',
      name: ' Cinta ',
      machine: ' ',
      note: '',
      blocks: [{ times: 2.4, steps: [{ name: ' ', seconds: 60, intensity: 3, cue: '  ' }] }, { times: 3, steps: [] }],
      updatedAt: 1,
    }
    expect(cleanSession(messy)).toEqual({ id: 's2', name: 'Cinta', blocks: [{ times: 2, steps: [{ name: 'Fuerte', seconds: 60, intensity: 3 }] }], updatedAt: 1 })
  })
})

describe('a cardio log', () => {
  const log = (id: string, sessionId: string | undefined, startedAt: number, minutes: number | null = 30): CardioLog => ({
    ...newLog(sessionId ? { id: sessionId, name: 'Intervalos' } : null, startedAt, minutes),
    id,
  })

  it('starts empty, with the session it comes from', () => {
    expect(newLog(session, 5, 14)).toMatchObject({
      sessionId: 's1',
      name: 'Intervalos',
      machine: 'Remo',
      startedAt: 5,
      minutes: 14,
      feeling: null,
      distance: null,
      avgHeartRate: null,
      maxHeartRate: null,
    })
    expect(newLog(null, 5, null)).not.toHaveProperty('sessionId')
  })

  it('shows only what was written down', () => {
    expect(logFigures({ minutes: 28, distance: 5.2 })).toEqual(['28 min', '5,2 km'])
    expect(logFigures({ minutes: null, distance: null })).toEqual([])
    expect(heartRateText({ avgHeartRate: 140, maxHeartRate: 168 })).toBe('140 de media · 168 máx.')
    expect(heartRateText({ avgHeartRate: null, maxHeartRate: 168 })).toBe('168 máx.')
    expect(heartRateText({ avgHeartRate: null, maxHeartRate: null })).toBeNull()
  })

  it('knows the last time each session was done', () => {
    const last = lastLogs([log('a', 's1', 10), log('b', 's1', 30), log('c', 's2', 20), log('d', undefined, 40)])
    expect([...last].map(([id, l]) => [id, l.id])).toEqual([
      ['s1', 'b'],
      ['s2', 'c'],
    ])
  })

  it('counts in the weekly stats: sessions and minutes, a session without minutes too', () => {
    const at = (day: number) => new Date(2026, 0, day, 8).getTime()
    const logs = [log('a', 's1', at(5), 28), log('b', 's1', at(6), null), log('c', 's1', at(-12))] // c: 19 Dec, before the weeks shown
    const [before, week, current] = weeklyStats([], [], 3, at(14), logs)
    expect(before).toMatchObject({ cardioSessions: 0, cardioMinutes: 0 })
    expect(week).toMatchObject({ week: new Date(2026, 0, 5).getTime(), cardioSessions: 2, cardioMinutes: 28, workouts: 0 })
    expect(current).toMatchObject({ cardioSessions: 0, cardioMinutes: 0 })
  })
})

describe('the cardio sessions CSV', () => {
  it('reads sessions written in a spreadsheet: blocks, repeats, names or numbers for intensity', () => {
    const csv = [
      '\ufeffSesión;Máquina;Nota;Bloque;Veces;Paso;Duración;Intensidad;Qué hacer',
      'Intervalos;;;1;;Calentamiento;3:00;suave;',
      'Intervalos;Remo;"Sin soltar";2;;Trabajo;30;MUY FUERTE;Rápido',
      'Intervalos;;;2;6;Recupera;1:00;1;',
      'Intervalos;;;;;Vuelta a la calma;2:00;Media;',
      'Cinta fácil;Cinta;;;;Paseo;75:00;2;Con algo de cuesta',
    ].join('\r\n')
    expect(parseCardioCsv(csv)).toEqual([
      { name: 'Intervalos', machine: 'Remo', note: 'Sin soltar', blocks },
      { name: 'Cinta fácil', machine: 'Cinta', blocks: [{ times: 1, steps: [{ name: 'Paseo', seconds: 4500, intensity: 2, cue: 'Con algo de cuesta' }] }] },
    ])
  })

  it('a block is the same number of consecutive rows; the same number later is another block', () => {
    const csv = ['Sesión,Bloque,Veces,Paso,Duración,Intensidad', 'A,1,2,X,10,1', 'A,2,,Y,10,2', 'A,1,3,Z,10,3'].join('\n')
    expect(parseCardioCsv(csv)[0].blocks.map((b) => [b.times, b.steps.map((s) => s.name)])).toEqual([
      [2, ['X']],
      [1, ['Y']],
      [3, ['Z']],
    ])
  })

  it('writes what it reads, also steps of an hour or more', () => {
    const long: CardioSession = { id: 's3', name: 'Larga, "de domingo"', blocks: [{ times: 1, steps: [{ name: 'Rodaje', seconds: 4500, intensity: 2 }] }], updatedAt: 0 }
    const text = cardioCsv([session, long])
    expect(text.split('\n')[0]).toBe('Sesión,Máquina,Nota,Bloque,Veces,Paso,Duración,Intensidad,Qué hacer')
    expect(text).toContain(',75:00,')
    expect(parseCardioCsv(text)).toEqual([
      { name: 'Intervalos', machine: 'Remo', note: 'Sin soltar', blocks },
      { name: 'Larga, "de domingo"', blocks: long.blocks },
    ])
  })

  it('reads durations as m:ss or seconds, and intensities by name or number', () => {
    expect([fmtMinSec(40), fmtMinSec(300), fmtMinSec(3600), fmtMinSec(4505)]).toEqual(['0:40', '5:00', '60:00', '75:05'])
    expect(['0:40', '5:00', '90:00', '40', ' 1:05 '].map(parseDuration)).toEqual([40, 300, 5400, 40, 65])
    // 5:00:00 is what a spreadsheet makes of 5:00: refused rather than read as five hours.
    expect(['', '0', '0:00', '1:75', '5:00:00', '1.5', 'abc'].map(parseDuration)).toEqual(Array(7).fill(null))
    expect(['Suave', 'medio', 'Muy  fuerte', 'MAXIMO', '3', 'media'].map(parseIntensity)).toEqual([1, 2, 4, 5, 3, 2])
    expect(['', '0', '6', 'fácil'].map(parseIntensity)).toEqual([null, null, null, null])
  })

  it('says which row is wrong', () => {
    const head = 'Sesión,Bloque,Veces,Paso,Duración,Intensidad'
    const parse = (...rows: string[]) => () => parseCardioCsv([head, ...rows].join('\n'))
    expect(() => parseCardioCsv(head)).toThrow('El archivo no tiene ninguna sesión.')
    expect(() => parseCardioCsv('Sesión,Paso\nA,X')).toThrow('Faltan columnas: Duración, Intensidad.')
    expect(parse(',1,,X,10,1')).toThrow('Fila 2: falta el nombre de la sesión.')
    expect(parse('A,1,,,10,1')).toThrow('Fila 2: falta el nombre del paso')
    expect(parse('A,1,,X,10,1', 'A,1,,Y,5:00:00,1')).toThrow('Fila 3: la duración «5:00:00» no vale.')
    expect(parse('A,1,,X,10,fácil')).toThrow('Fila 2: la intensidad «fácil» no vale. Puede ser Suave, Medio, Fuerte, Muy fuerte, Máximo.')
    expect(parse('A,1,0,X,10,1')).toThrow('Fila 2: «Veces» tiene que ser un número de 1 a 99.')
    expect(parse('A,1,2,X,10,1', 'A,1,3,Y,10,1')).toThrow('Fila 3: el bloque 1 se repite 2 veces en otra fila.')
  })
})

describe('importing and backing up cardio', () => {
  beforeEach(async () => {
    await Promise.all([db.cardioSessions.clear(), db.cardioLogs.clear()])
  })

  it('a session with the name of one already there takes its place and keeps its id', async () => {
    await db.cardioSessions.add(session)
    const plan = await prepareCardioImport('Sesión,Paso,Duración,Intensidad\nintervalos,Trabajo,1:00,4\nNueva,Paseo,10:00,1')
    expect(plan.replaced).toEqual(['Intervalos'])
    expect(plan.sessions.map((s) => [s.id === 's1', s.name])).toEqual([
      [true, 'intervalos'],
      [false, 'Nueva'],
    ])
    await applyCardioImport(plan)
    expect(await db.cardioSessions.count()).toBe(2)
    expect((await db.cardioSessions.get('s1'))?.blocks).toEqual([{ times: 1, steps: [{ name: 'Trabajo', seconds: 60, intensity: 4 }] }])
  })

  it('the full backup has the cardio; a backup from before it leaves none', async () => {
    const logged: CardioLog = { ...newLog(session, 10, 14), id: 'l1', feeling: 2, avgHeartRate: 150, notes: 'Bien' }
    await db.cardioSessions.add(session)
    await db.cardioLogs.add(logged)
    const backup = await createBackup()
    expect(backup).toMatchObject({ cardioSessions: [session], cardioLogs: [logged] })

    await Promise.all([db.cardioSessions.clear(), db.cardioLogs.clear()])
    await restoreBackup(JSON.stringify(backup))
    expect(await db.cardioSessions.toArray()).toEqual([session])
    expect(await db.cardioLogs.toArray()).toEqual([logged])

    const { cardioSessions: _s, cardioLogs: _l, ...before } = backup
    await restoreBackup(JSON.stringify(before))
    expect(await db.cardioSessions.count()).toBe(0)
    expect(await db.cardioLogs.count()).toBe(0)
  })
})
