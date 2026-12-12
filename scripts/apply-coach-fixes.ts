// Writes the approved coach-characteristic fixes to the almanac: one value for each listed person's characteristic, set
// only where that characteristic is still the format's unknown marker (-2). Everything goes to the canonical writer in one
// commit.
// Usage: node scripts/apply-coach-fixes.ts [--apply]   (without --apply it prints what it would write)
import { args, commit, readAlmanac, type Change, type Doc } from './lib/almanac.ts'

const { flags } = args()
const apply = flags.has('apply')
const label = apply ? 'WRITE' : 'WOULD WRITE'

/** The approved fixes, in the order they were listed: person id, characteristic, new value. */
const FIXES: [id: string, key: string, value: number][] = [
  ['arsene-wenger-1949', 'discipline', -1],
  ['arsene-wenger-1949', 'reading', 0],
  ['arteta-1982', 'reading', 0],
  ['felix-magath-1953', 'reading', 0],
  ['leslie-lievesley-1911', 'reading', 0],
  ['amorim-1985', 'reading', 1],
  ['bearzot-1927', 'discipline', 0],
  ['cruyff-1947', 'discipline', 0],
  ['joachim-low-1960', 'discipline', 0],
  ['hidalgo-1933', 'discipline', -1],
  ['jurgen-klopp-1967', 'discipline', -1],
  ['abel-ferreira-1978', 'discipline', 1],
  ['antonio-mohamed-1970', 'discipline', 1],
  ['jorge-sampaoli-1960', 'discipline', 1],
  ['manlio-scopigno-1925', 'discipline', 1],
  ['maurizio-sarri-1959', 'discipline', 1],
  ['takis-lemonis-1960', 'discipline', 1],
  ['oscar-garcia-1973', 'discipline', 1],
  ['alfredo-foni-1911', 'developing', 0],
  ['aymore-moreira-1912', 'developing', 0],
  ['beckenbauer-1945', 'developing', 0],
  ['karel-petru-1891', 'developing', 0],
  ['suppici-1898', 'developing', 0],
  ['gyorgy-sarosi-1912', 'developing', 1],
  ['scaloni-1978', 'developing', 1],
]

const almanac = readAlmanac()
const changed = new Map<string, Doc>()
/** A working copy of a person, added to the commit only once something is set. */
const edit = (id: string): Doc | undefined => {
  let d = changed.get(id)
  if (!d) {
    const source = almanac.people.get(id)
    if (!source) return undefined
    d = structuredClone(source)
    changed.set(id, d)
  }
  return d
}

let total = 0
for (const [id, key, value] of FIXES) {
  const source = almanac.people.get(id)
  if (!source) { console.log(`SKIP ${id} ${key}: no such person`); continue }
  if (!source.coach) { console.log(`SKIP ${id} ${key}: no coach profile`); continue }
  const old = source.coach.characteristics?.[key]
  if (old !== -2) { console.log(`SKIP ${id} ${key}: ${JSON.stringify(old)}, expected -2`); continue }
  const d = edit(id)!
  d.coach.characteristics[key] = value
  total++
  console.log(`${label} ${id} ${key}: ${old} → ${value}`)
}

const changes: Change[] = [...changed].map(([id, doc]) => ({ kind: 'person', id, doc }))
console.log(`${total} characteristics to change across ${changes.length} people.`)
if (!apply) {
  console.log('Nothing written: rerun with --apply to write.')
  process.exit(0)
}
process.exit((await commit(changes)) ? 0 : 1)
