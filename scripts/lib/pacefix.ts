// Parses reviewed pace-fix files and applies them to people: only the named physical values are set, on a copy, so the
// input is never changed.
import { MIDPOINTS, type Doc } from './almanac.ts'

export const PACE_KEYS = ['pace', 'acceleration', 'elevation'] as const
export type PaceKey = (typeof PACE_KEYS)[number]

export interface PaceEntry {
  pace?: number
  acceleration?: number
  elevation?: number
  why: string
}

/** The fixes by person id. */
export type PaceFile = Record<string, PaceEntry>

const isObject = (value: unknown): value is Record<string, any> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const ALLOWED = new Set<string>([...PACE_KEYS, 'why'])

/** Parses a pace-fix file; malformed text or an entry throws naming the entry's id. */
export function parsePaceFile(text: string): PaceFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new Error(`pace file is not valid JSON: ${(error as Error).message}`)
  }
  if (!isObject(raw)) throw new Error('pace file must be an object keyed by person id')
  const out: PaceFile = {}
  for (const [id, entry] of Object.entries(raw)) {
    if (!isObject(entry)) throw new Error(`pace ${id}: entry is not an object`)
    for (const key of Object.keys(entry)) {
      if (!ALLOWED.has(key)) throw new Error(`pace ${id}: unknown key ${key}`)
    }
    const why = entry.why
    if (typeof why !== 'string' || why.trim() === '') throw new Error(`pace ${id}: why must be a non-empty string`)
    const fix: PaceEntry = { why }
    let any = false
    for (const key of PACE_KEYS) {
      const value = entry[key]
      if (value === undefined) continue
      if (typeof value !== 'number' || !MIDPOINTS.includes(value)) {
        throw new Error(`pace ${id}: ${key} ${JSON.stringify(value)} is not one of ${MIDPOINTS.join(', ')}`)
      }
      fix[key] = value
      any = true
    }
    if (!any) throw new Error(`pace ${id}: needs at least one of ${PACE_KEYS.join(', ')}`)
    out[id] = fix
  }
  return out
}

/** Applies the fixes to copies of the people; ids with no person or no player go to unknown. */
export function applyPace(
  people: ReadonlyMap<string, Doc>,
  fixes: PaceFile,
): { changed: Map<string, Doc>; unknown: string[] } {
  const changed = new Map<string, Doc>()
  const unknown: string[] = []
  for (const [id, fix] of Object.entries(fixes)) {
    const person = people.get(id)
    if (!person || !isObject(person.player)) {
      unknown.push(id)
      continue
    }
    const physical = person.player.attributes?.physical
    const before = isObject(physical) ? physical : {}
    const differs = PACE_KEYS.some((key) => fix[key] !== undefined && before[key] !== fix[key])
    if (!differs) continue
    const copy = structuredClone(person)
    const target = ((copy.player.attributes ??= {}).physical ??= {})
    for (const key of PACE_KEYS) if (fix[key] !== undefined) target[key] = fix[key]
    changed.set(id, copy)
  }
  return { changed, unknown }
}
