// Fills every coach's ten characteristics from the values already in the files, the Italian Serie B almanac, the hand
// decisions and two judges, else estimates them; scripts/coach-styles.json says how each added value was obtained.
// Usage: node scripts/coach-styles.ts check <judge-a> <judge-b>
//        node scripts/coach-styles.ts fill <judge-a> <judge-b> [--write]
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, args, commit, qidOf, readAlmanac, starsOf, type Change, type Doc } from './lib/almanac.ts'
import {
  CHARACTERISTICS,
  METHODS,
  SLIDERS,
  agreement,
  fillStyles,
  isCharacteristic,
  parseJudge,
  rerunCharacteristics,
  type Characteristic,
  type CharacteristicValues,
  type EstimateFacts,
  type FixesFile,
  type StyleEntry,
  type StyleFile,
} from './lib/coachstyles.ts'

const FIXES_FILE = path.join(ROOT, 'scripts', 'coach-style-fixes.json')
const STYLES_FILE = path.join(ROOT, 'scripts', 'coach-styles.json')
const SIBLING_DIR = path.join(ROOT, '..', 'serie-b-almanac', 'people')

/** The valid characteristic values in a raw characteristics object. */
function characteristicsOf(raw: unknown): CharacteristicValues | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: CharacteristicValues = {}
  for (const kind of CHARACTERISTICS) {
    const value = (raw as Record<string, unknown>)[kind]
    if (isCharacteristic(kind, value)) out[kind] = value as number
  }
  return Object.keys(out).length ? out : undefined
}

/** The estimate facts of one coach from his people file. */
function coachFacts(id: string, person: Doc): EstimateFacts {
  const coach = person.coach
  const bornYear = Number.parseInt(String(person.born ?? ''), 10)
  const born = Number.isFinite(bornYear) ? bornYear : 0
  const middles: number[] = []
  for (const spell of Array.isArray(coach.spells) ? coach.spells : []) {
    const from = typeof spell?.from === 'number' ? spell.from : typeof spell?.to === 'number' ? spell.to : undefined
    const to = typeof spell?.to === 'number' ? spell.to : typeof spell?.from === 'number' ? spell.from : undefined
    if (from === undefined || to === undefined) continue
    middles.push((from + to) / 2)
  }
  if (!middles.length && !born) throw new Error(`coach ${id}: has no dated spell and no born year`)
  const midYear = middles.length ? Math.round(middles.reduce((sum, value) => sum + value, 0) / middles.length) : born + 45
  const titles = Array.isArray(coach.honours) ? coach.honours.length : 0
  const formations = [coach.formation, ...(Array.isArray(coach.otherFormations) ? coach.otherFormations : [])]
    .filter((formation): formation is string => typeof formation === 'string' && formation.length > 0)
  return {
    midYear,
    born,
    stars: typeof coach.stature === 'number' ? starsOf(coach.stature) : 0,
    titles,
    formations,
  }
}

function readStyles(file: string): StyleFile {
  if (!fs.existsSync(file)) return {}
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`styles file ${file}: not a JSON object`)
  }
  return parsed as StyleFile
}

function readFixes(file: string): FixesFile {
  if (!fs.existsSync(file)) return {}
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`fixes file ${file}: not a JSON object`)
  }
  return parsed as FixesFile
}

/** The sibling almanac's values by coach id, or the italian-serie-b values of the styles file when it is missing. */
function siblingValues(people: Map<string, Doc>, styles: StyleFile): Map<string, CharacteristicValues> {
  const out = new Map<string, CharacteristicValues>()
  if (fs.existsSync(SIBLING_DIR)) {
    const byQ = new Map<string, CharacteristicValues>()
    for (const file of fs.readdirSync(SIBLING_DIR).filter((name) => name.endsWith('.json')).sort()) {
      const doc = JSON.parse(fs.readFileSync(path.join(SIBLING_DIR, file), 'utf8')) as Doc
      const qid = qidOf(doc)
      if (!qid) continue
      const values = characteristicsOf(doc.coach?.characteristics)
      if (values && !byQ.has(qid)) byQ.set(qid, values)
    }
    for (const [id, person] of people) {
      if (!person.coach) continue
      const qid = qidOf(person)
      const values = qid ? byQ.get(qid) : undefined
      if (values) out.set(id, values)
    }
  } else {
    for (const [id, entry] of Object.entries(styles)) {
      const values: CharacteristicValues = {}
      for (const kind of CHARACTERISTICS) {
        if (entry.methods?.[kind] === 'italian-serie-b' && entry.values?.[kind] !== undefined) {
          values[kind] = entry.values[kind]!
        }
      }
      if (Object.keys(values).length) out.set(id, values)
    }
  }
  return out
}

/** The coaches to fill: file values after the rerun rule and their estimate facts. */
function buildCoaches(
  people: Map<string, Doc>,
  styles: StyleFile,
): Map<string, { characteristics?: CharacteristicValues; facts: EstimateFacts }> {
  const out = new Map<string, { characteristics?: CharacteristicValues; facts: EstimateFacts }>()
  for (const [id, person] of people) {
    if (!person.coach) continue
    const raw = characteristicsOf(person.coach.characteristics)
    out.set(id, { characteristics: rerunCharacteristics(raw, styles[id]?.values), facts: coachFacts(id, person) })
  }
  return out
}

const valuesOf = (kind: Characteristic): number[] =>
  (SLIDERS as readonly string[]).includes(kind) ? [1, 2, 3, 4, 5] : [-2, -1, 0, 1, 2]

async function main(): Promise<number> {
  const { flags, rest } = args()
  const [mode, judgeAFile, judgeBFile] = rest
  if ((mode !== 'check' && mode !== 'fill') || !judgeAFile || !judgeBFile) {
    console.error('Usage: node scripts/coach-styles.ts check <judge-a> <judge-b> | fill <judge-a> <judge-b> [--write]')
    return 2
  }

  const almanac = readAlmanac()
  const judgeA = parseJudge(fs.readFileSync(judgeAFile, 'utf8'))
  const judgeB = parseJudge(fs.readFileSync(judgeBFile, 'utf8'))
  const fixes = readFixes(FIXES_FILE)
  const oldStyles = readStyles(STYLES_FILE)
  const siblings = siblingValues(almanac.people, oldStyles)
  const coaches = buildCoaches(almanac.people, oldStyles)

  let result
  try {
    result = fillStyles({ coaches, siblings, judgeA, judgeB, fixes })
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 1
  }

  if (mode === 'check') {
    for (const [side, judge] of [['a', judgeA], ['b', judgeB]] as const) {
      const rows = agreement({ coaches, judge })
      console.log(`judge ${side} vs files`)
      for (const row of rows) {
        console.log(`${row.kind}: compared ${row.compared}, equal ${row.equal}, within 1 ${row.withinOne}`)
      }
      const total = rows.reduce(
        (sum, row) => ({
          compared: sum.compared + row.compared,
          equal: sum.equal + row.equal,
          withinOne: sum.withinOne + row.withinOne,
        }),
        { compared: 0, equal: 0, withinOne: 0 },
      )
      console.log(`total: compared ${total.compared}, equal ${total.equal}, within 1 ${total.withinOne}`)
    }
    console.log('disagreements left')
    if (result.disagreements.length === 0) console.log('none')
    else for (const d of result.disagreements) console.log(`${d.id} ${d.kind} ${d.a} ${d.b}`)
    return 0
  }

  if (result.disagreements.length) {
    for (const d of result.disagreements) console.error(`${d.id} ${d.kind} ${d.a} ${d.b}`)
    console.error(`${result.disagreements.length} disagreements left; settle them in scripts/coach-style-fixes.json.`)
    return 1
  }

  console.log(`values by method: ${METHODS.map((method) => `${method} ${result.counts[method]}`).join(' · ')}`)

  let onlyEstimated = 0
  let someEstimated = 0
  let noEstimated = 0
  for (const id of coaches.keys()) {
    const entry = result.added.get(id)
    const methods = entry ? Object.values(entry.methods) : []
    const estimated = methods.filter((method) => method === 'estimated').length
    if (methods.length > 0 && estimated === methods.length) onlyEstimated++
    else if (estimated > 0) someEstimated++
    else noEstimated++
  }
  console.log(
    `coaches: only estimated additions ${onlyEstimated}, with some estimated ${someEstimated}, with none estimated ${noEstimated}`,
  )

  const distribution = {} as Record<Characteristic, Record<number, number>>
  for (const kind of CHARACTERISTICS) {
    distribution[kind] = Object.fromEntries(valuesOf(kind).map((value) => [value, 0])) as Record<number, number>
  }
  for (const [id, coach] of coaches) {
    const entry = result.added.get(id)
    for (const kind of CHARACTERISTICS) {
      const value = coach.characteristics?.[kind] ?? entry?.values[kind]
      if (value === undefined) continue
      distribution[kind][value] = (distribution[kind][value] ?? 0) + 1
    }
  }
  for (const kind of CHARACTERISTICS) {
    console.log(`${kind}: ${valuesOf(kind).map((value) => `${value}:${distribution[kind][value] ?? 0}`).join(' ')}`)
  }

  if (!flags.has('write')) return 0

  const sorted: StyleFile = {}
  for (const id of [...result.added.keys()].sort()) sorted[id] = result.added.get(id)!
  const before = fs.existsSync(STYLES_FILE) ? fs.readFileSync(STYLES_FILE, 'utf8') : null
  fs.writeFileSync(STYLES_FILE, `${JSON.stringify(sorted, null, 2)}\n`)
  const changes: Change[] = []
  for (const id of Object.keys(sorted)) {
    const person = almanac.people.get(id)!
    const doc = structuredClone(person)
    const entry = result.added.get(id)!
    const characteristics: Record<string, number> = {}
    for (const kind of CHARACTERISTICS) {
      const value = coaches.get(id)!.characteristics?.[kind] ?? entry.values[kind]
      if (value === undefined) throw new Error(`coach ${id}: ${kind} has no final value`)
      characteristics[kind] = value
    }
    doc.coach.characteristics = characteristics
    changes.push({ kind: 'person', id, doc })
  }
  if (!(await commit(changes))) {
    if (before === null) fs.rmSync(STYLES_FILE, { force: true })
    else fs.writeFileSync(STYLES_FILE, before)
    return 1
  }
  return 0
}

process.exitCode = await main()
