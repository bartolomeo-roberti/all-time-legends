// The format's ten coach characteristics and the helpers that parse judges, merge values, estimate a value and fill
// every coach's missing characteristics.
import crypto from 'node:crypto'

const isObject = (value: unknown): value is Record<string, any> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** The six slider characteristics, integers 1 to 5, in the format's order. */
export const SLIDERS = ['tempo', 'width', 'pressing', 'lineHeight', 'passingStyle', 'mentality'] as const
/** The four trait characteristics, integers -2 to 2, in the format's order. */
export const TRAITS = ['discipline', 'reading', 'developing', 'motivating'] as const
/** The ten characteristics of the format, sliders first, traits second. */
export const CHARACTERISTICS = [...SLIDERS, ...TRAITS] as const

export type Slider = (typeof SLIDERS)[number]
export type Trait = (typeof TRAITS)[number]
export type Characteristic = (typeof CHARACTERISTICS)[number]

/** How a value of scripts/coach-styles.json was obtained. */
export const METHODS = ['italian-serie-b', 'judged', 'read', 'estimated'] as const
export type StyleMethod = (typeof METHODS)[number]

/** A judge's confidence level: K > P > U. */
export type JudgeLevel = 'K' | 'P' | 'U'

/** The values of the characteristics that are present; an absent kind has no value. */
export type CharacteristicValues = Partial<Record<Characteristic, number>>

export interface JudgeEntry {
  level: JudgeLevel
  values: CharacteristicValues
}

/** A judge file by coach id. */
export type JudgeFile = Map<string, JudgeEntry>

/** The values and methods of the characteristics this script added, by coach id. */
export interface StyleEntry {
  values: CharacteristicValues
  methods: Partial<Record<Characteristic, StyleMethod>>
}

export type StyleFile = Record<string, StyleEntry>
export type FixesFile = Record<string, CharacteristicValues>

const isSlider = (kind: string): boolean => (SLIDERS as readonly string[]).includes(kind)
const isTrait = (kind: string): boolean => (TRAITS as readonly string[]).includes(kind)

/** True when kind is a characteristic and value is an integer in its range. */
export function isCharacteristic(kind: unknown, value: unknown): boolean {
  if (typeof kind !== 'string' || typeof value !== 'number' || !Number.isInteger(value)) return false
  if (isSlider(kind)) return value >= 1 && value <= 5
  if (isTrait(kind)) return value >= -2 && value <= 2
  return false
}

/**
 * Parses a judge file: one `id|K|v v v v v v v v v v` line per coach, with level K, P or U, `-` for no value and
 * the values in CHARACTERISTICS order. Blank lines are skipped; a bad line throws naming it.
 */
export function parseJudge(text: string): JudgeFile {
  const out: JudgeFile = new Map()
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  lines.forEach((raw, index) => {
    if (raw.trim() === '') return
    const line = index + 1
    const where = `judge line ${line}`
    const parts = raw.split('|')
    if (parts.length !== 3) throw new Error(`${where}: expected id|level|values`)
    const id = parts[0].trim()
    if (!id) throw new Error(`${where}: id is missing`)
    const level = parts[1].trim()
    if (level !== 'K' && level !== 'P' && level !== 'U') {
      throw new Error(`${where}: level ${JSON.stringify(parts[1])} is not K, P or U`)
    }
    const field = parts[2].trim()
    const tokens = field === '' ? [] : field.split(/\s+/)
    if (tokens.length !== CHARACTERISTICS.length) {
      throw new Error(`${where}: ${tokens.length} values, expected ${CHARACTERISTICS.length}`)
    }
    const values: CharacteristicValues = {}
    tokens.forEach((token, position) => {
      const kind = CHARACTERISTICS[position]
      if (token === '-') return
      if (!/^[+-]?[0-9]+$/.test(token)) {
        throw new Error(`${where}: ${kind} value ${JSON.stringify(token)} is not an integer or -`)
      }
      const value = Number(token)
      if (!isCharacteristic(kind, value)) {
        throw new Error(`${where}: ${kind} value ${token} is out of range`)
      }
      values[kind] = value === 0 ? 0 : value
    })
    if (out.has(id)) throw new Error(`${where}: repeated id ${id}`)
    out.set(id, { level, values })
  })
  return out
}

const LEVEL_RANK: Record<JudgeLevel, number> = { K: 3, P: 2, U: 1 }

/**
 * Merges two judge values: both absent gives undefined, one gives it, a gap of two or more gives 'disagree', equal
 * gives the value, and a gap of one takes the higher level's value, or at equal levels the one nearer the middle.
 */
export function mergeValue(
  a: number | undefined,
  b: number | undefined,
  levelA: JudgeLevel,
  levelB: JudgeLevel,
  middle: number,
): number | 'disagree' | undefined {
  if (a === undefined && b === undefined) return undefined
  if (a === undefined) return b
  if (b === undefined) return a
  if (Math.abs(a - b) >= 2) return 'disagree'
  if (a === b) return a
  if (LEVEL_RANK[levelA] !== LEVEL_RANK[levelB]) return LEVEL_RANK[levelA] > LEVEL_RANK[levelB] ? a : b
  return Math.abs(a - middle) <= Math.abs(b - middle) ? a : b
}

/** The facts the estimate reads: era, stars, titles and the first formation. */
export interface EstimateFacts {
  midYear: number
  born: number
  stars: number
  titles: number
  formations: readonly string[]
}

const FORMATION_SHIFT: Record<string, Partial<Record<Slider, number>>> = {
  '4-3-3': { width: 0.7, mentality: 0.6, pressing: 0.3 },
  '3-4-3': { width: 0.7, mentality: 0.6, pressing: 0.3 },
  '4-2-4': { width: 0.7, mentality: 0.6, pressing: 0.3 },
  '3-3-1-3': { width: 0.7, mentality: 0.6, pressing: 0.3 },
  '3-5-2': { width: 0.4 },
  '3-4-2-1': { width: 0.4 },
  '3-4-1-2': { width: 0.4 },
  '5-3-2': { lineHeight: -0.7, mentality: -0.7, width: -0.1 },
  '5-4-1': { lineHeight: -0.7, mentality: -0.7, width: -0.1 },
  '4-5-1': { lineHeight: -0.7, mentality: -0.7, width: -0.1 },
  '4-1-4-1': { lineHeight: -0.7, mentality: -0.7, width: -0.1 },
  '4-3-1-2': { width: -0.7, passingStyle: -0.4 },
  '4-3-2-1': { width: -0.7, passingStyle: -0.4 },
  '4-1-2-1-2': { width: -0.7, passingStyle: -0.4 },
  '4-2-2-2': { width: -0.7, passingStyle: -0.4 },
  '1-3-3-3': { lineHeight: -1, mentality: -0.7, passingStyle: 0.4 },
  '1-3-3-1-2': { lineHeight: -1, mentality: -0.7, passingStyle: 0.4 },
  '2-3-5': { width: 0.5, mentality: 0.4 },
  '3-2-2-3': { width: 0.5, mentality: 0.4 },
  '2-3-2-3': { width: 0.5, mentality: 0.4 },
  '4-2-3-1': { width: 0.3, passingStyle: -0.3 },
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/**
 * A deterministic estimate of one characteristic from the coach's facts and a seeded step in [-1, 1), rounded and
 * clamped to the characteristic's range.
 */
export function estimate(
  coach: string | { id?: unknown },
  kind: Characteristic,
  facts: EstimateFacts,
): number {
  if (!(CHARACTERISTICS as readonly string[]).includes(kind)) {
    throw new Error(`unknown characteristic ${JSON.stringify(kind)}`)
  }
  const coachId = typeof coach === 'string' ? coach : typeof coach?.id === 'string' ? coach.id : ''
  const slider = isSlider(kind)
  const min = slider ? 1 : -2
  const max = slider ? 5 : 2
  let base = slider ? 3 : 0

  const formation = facts.formations?.[0]
  if (formation) {
    const shift = FORMATION_SHIFT[formation]
    if (shift && kind in shift) base += shift[kind as Slider] ?? 0
  }

  if (facts.midYear >= 1960 && facts.midYear <= 1985) {
    if (kind === 'lineHeight') base -= 0.4
    else if (kind === 'mentality') base -= 0.3
    else if (kind === 'pressing') base -= 0.2
  } else if (facts.midYear >= 2012) {
    if (kind === 'pressing') base += 0.4
    else if (kind === 'passingStyle') base -= 0.4
    else if (kind === 'lineHeight') base += 0.3
  }

  const d = facts.titles <= 0 ? 0 : facts.titles <= 4 ? 1 : 2
  if (kind === 'mentality') base += 0.15 * d
  else if (kind === 'motivating') base += 0.4 * d

  if (kind === 'reading') base += clamp(0.4 * (facts.stars - 4), -0.8, 0.8)
  else if (kind === 'discipline' && facts.born < 1935) base += 0.4

  const digest = crypto.createHash('sha256').update(`${coachId}:${kind}`).digest()
  const u = (digest.readUInt32BE(0) / 2 ** 32) * 2 - 1
  const value = clamp(Math.round(base + u), min, max)
  return value === 0 ? 0 : value
}

/**
 * The file values a rerun uses: a kind listed in the styles file whose file value equals the listed one counts as not
 * in the file, so it is computed again; a kind whose file value differs was corrected by hand and is kept.
 */
export function rerunCharacteristics(
  characteristics: CharacteristicValues | undefined,
  listed: CharacteristicValues | undefined,
): CharacteristicValues | undefined {
  if (!characteristics) return undefined
  const out: CharacteristicValues = {}
  for (const kind of CHARACTERISTICS) {
    const value = characteristics[kind]
    if (value === undefined) continue
    if (listed?.[kind] === value) continue
    out[kind] = value
  }
  return out
}

export interface CoachInput {
  characteristics?: CharacteristicValues
  facts: EstimateFacts
}

export interface FillInput {
  coaches: ReadonlyMap<string, CoachInput>
  siblings?: ReadonlyMap<string, CharacteristicValues>
  judgeA: JudgeFile
  judgeB: JudgeFile
  fixes?: FixesFile
}

export interface Disagreement {
  id: string
  kind: Characteristic
  a: number
  b: number
}

export interface FillResult {
  added: Map<string, StyleEntry>
  counts: Record<StyleMethod, number>
  disagreements: Disagreement[]
}

/**
 * Fills each coach's missing characteristics: the file value stays, else the sibling value, else a hand fix, else the
 * merged judges, else the estimate. A missing judge, a bad fix or a fix on a value the file or sibling gives throws.
 */
export function fillStyles(input: FillInput): FillResult {
  const { coaches, siblings = new Map(), judgeA, judgeB, fixes = {} } = input
  const problems: string[] = []

  for (const [id, entry] of Object.entries(fixes)) {
    const coach = coaches.get(id)
    if (!coach) problems.push(`fixes ${id}: unknown coach`)
    if (!isObject(entry)) {
      problems.push(`fixes ${id}: entry is not an object`)
      continue
    }
    for (const [kind, value] of Object.entries(entry)) {
      if (!(CHARACTERISTICS as readonly string[]).includes(kind)) {
        problems.push(`fixes ${id}: unknown characteristic ${kind}`)
        continue
      }
      if (!isCharacteristic(kind, value)) {
        problems.push(`fixes ${id}: ${kind} ${JSON.stringify(value)} is not an integer in range`)
        continue
      }
      if (coach?.characteristics?.[kind as Characteristic] !== undefined) {
        problems.push(`coach ${id}: fix on ${kind} conflicts with the file value`)
      }
      if (siblings.get(id)?.[kind as Characteristic] !== undefined) {
        problems.push(`coach ${id}: fix on ${kind} conflicts with the sibling value`)
      }
    }
  }

  const ids = [...coaches.keys()].sort()
  for (const id of ids) {
    if (!judgeA.has(id)) problems.push(`coach ${id}: missing from judge a`)
    if (!judgeB.has(id)) problems.push(`coach ${id}: missing from judge b`)
  }
  if (problems.length) throw new Error(problems.join('\n'))

  const added = new Map<string, StyleEntry>()
  const counts: Record<StyleMethod, number> = { 'italian-serie-b': 0, judged: 0, read: 0, estimated: 0 }
  const disagreements: Disagreement[] = []

  for (const id of ids) {
    const coach = coaches.get(id)!
    const file = coach.characteristics ?? {}
    const sibling = siblings.get(id) ?? {}
    const fix = fixes[id] ?? {}
    const aEntry = judgeA.get(id)!
    const bEntry = judgeB.get(id)!
    const values: CharacteristicValues = {}
    const methods: Partial<Record<Characteristic, StyleMethod>> = {}
    let any = false
    for (const kind of CHARACTERISTICS) {
      if (file[kind] !== undefined) continue
      let value: number
      let method: StyleMethod
      if (sibling[kind] !== undefined) {
        value = sibling[kind]!
        method = 'italian-serie-b'
      } else if (fix[kind] !== undefined) {
        value = fix[kind]!
        method = 'read'
      } else {
        const middle = isSlider(kind) ? 3 : 0
        const merged = mergeValue(aEntry.values[kind], bEntry.values[kind], aEntry.level, bEntry.level, middle)
        if (merged === 'disagree') {
          disagreements.push({ id, kind, a: aEntry.values[kind]!, b: bEntry.values[kind]! })
          continue
        }
        if (merged === undefined) {
          value = estimate(id, kind, coach.facts)
          method = 'estimated'
        } else {
          value = merged
          method = 'judged'
        }
      }
      values[kind] = value
      methods[kind] = method
      counts[method]++
      any = true
    }
    if (any) added.set(id, { values, methods })
  }
  return { added, counts, disagreements }
}

export interface AgreementRow {
  kind: Characteristic
  compared: number
  equal: number
  withinOne: number
}

/** Compares a judge with the values already in the files, per kind. */
export function agreement(input: {
  coaches: ReadonlyMap<string, { characteristics?: CharacteristicValues }>
  judge: JudgeFile
}): AgreementRow[] {
  const { coaches, judge } = input
  const ids = [...coaches.keys()].sort()
  return CHARACTERISTICS.map((kind) => {
    let compared = 0
    let equal = 0
    let withinOne = 0
    for (const id of ids) {
      const fileValue = coaches.get(id)?.characteristics?.[kind]
      if (fileValue === undefined) continue
      const value = judge.get(id)?.values[kind]
      if (value === undefined) continue
      compared++
      if (value === fileValue) equal++
      if (Math.abs(value - fileValue) <= 1) withinOne++
    }
    return { kind, compared, equal, withinOne }
  })
}
