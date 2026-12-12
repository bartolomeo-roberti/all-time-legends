// Writes the approved open-queue fixes to the almanac: the full names of the kept people, the new main positions of the
// listed players, and one appearance fix. A name is applied only where the person's known name still matches the checked
// one; a position change removes the new main from the player's other positions, keeps the old main as a third-level
// alternative when the change stays in the same line, and sets the role from the new position's line. Everything goes to
// the canonical writer in one commit.
// Usage: node scripts/apply-open-fixes.ts [--apply]   (without --apply it prints what it would write)
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, commit, readAlmanac, type Change, type Doc } from './lib/almanac.ts'

const { flags } = args()
const apply = flags.has('apply')
const label = apply ? 'WRITE' : 'WOULD WRITE'

const almanac = readAlmanac()
const open = path.join(OUT, 'open')
const nameRows = JSON.parse(fs.readFileSync(path.join(open, 'name-changes.json'), 'utf8')) as [number, string, string, string, string][]
const keep = new Set(fs.readFileSync(path.join(open, 'keep.txt'), 'utf8').split(/\s+/).filter(Boolean))

/** The new main position of each player, from the approved open-queue table. */
const POSITIONS: Record<string, string> = {
  'bonet-1977': 'RDF',
  'fuenzalida-1985': 'RMF',
  'kanchelskis-1969': 'RMF',
  'israel-reyes-2000': 'CDF',
  'kapellmann-1949': 'CDM',
  'mcculloch-1978': 'LMF',
  'morais-1935': 'RDF',
  'pavon-1996': 'RFW',
  'sallai-1997': 'RFW',
  'ziegler-1986': 'LDF',
  'zebec-1929': 'LMF',
}

/** The line each position belongs to, as the role the format stores. */
const LINE: Record<string, string> = {
  GK: 'goalkeeper',
  LDF: 'defender', CDF: 'defender', RDF: 'defender',
  LDM: 'midfielder', CDM: 'midfielder', RDM: 'midfielder',
  LMF: 'midfielder', CMF: 'midfielder', RMF: 'midfielder',
  LAM: 'midfielder', CAM: 'midfielder', RAM: 'midfielder',
  LFW: 'forward', CFW: 'forward', RFW: 'forward',
}
const DEFENDERS = new Set(['LDF', 'CDF', 'RDF'])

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

for (const [, id, old, next] of nameRows) {
  if (!keep.has(id)) continue
  const source = almanac.people.get(id)
  if (!source) { console.log(`SKIP ${id} name: no such person`); continue }
  if (source.name.known !== old) { console.log(`SKIP ${id} name: known is ${JSON.stringify(source.name.known)}, expected ${JSON.stringify(old)}`); continue }
  const d = edit(id)!
  d.name.known = next
  console.log(`${label} ${id} name: ${JSON.stringify(old)} → ${JSON.stringify(next)}`)
}

for (const [id, newMain] of Object.entries(POSITIONS)) {
  const source = almanac.people.get(id)
  if (!source) { console.log(`SKIP ${id} mainPosition: no such person`); continue }
  const oldMain = source.player.mainPosition
  const oldRole = source.player.role
  const newRole = LINE[newMain]
  if (oldMain === newMain && oldRole === newRole) { console.log(`SKIP ${id} mainPosition: already ${newMain} (${newRole})`); continue }
  const p = edit(id)!.player
  p.mainPosition = newMain
  let others: Doc[] = Array.isArray(p.otherPositions) ? p.otherPositions : []
  others = others.filter((o: Doc) => o.position !== newMain)
  if (oldMain !== newMain && DEFENDERS.has(oldMain) && DEFENDERS.has(newMain) && !others.some((o: Doc) => o.position === oldMain)) others.push({ position: oldMain, level: 3 })
  if (others.length) p.otherPositions = others
  else delete p.otherPositions
  p.role = newRole
  console.log(`${label} ${id} mainPosition: ${oldMain} → ${newMain}; role: ${oldRole} → ${newRole}`)
}

const margasSource = almanac.people.get('margas-1969')
if (!margasSource) console.log('SKIP margas-1969 appearance: no such person')
else {
  const fields: Record<string, string> = { skinTone: 'light', hairColour: 'dark-brown', beardStyle: 'none' }
  let margas: Doc | undefined
  for (const [field, value] of Object.entries(fields)) {
    if (margasSource.appearance?.[field] !== undefined) { console.log(`SKIP margas-1969 appearance.${field}: already ${JSON.stringify(margasSource.appearance[field])}`); continue }
    margas ??= edit('margas-1969')!
    margas.appearance ??= {}
    margas.appearance[field] = value
    console.log(`${label} margas-1969 appearance.${field}: ${JSON.stringify(value)}`)
  }
}

const gullitSource = almanac.people.get('gullit-1962')
if (!gullitSource) console.log('SKIP gullit-1962 appearance: no such person')
else {
  const fields: Record<string, string> = { skinTone: 'dark', hairColour: 'black', beardColour: 'black' }
  let gullit: Doc | undefined
  for (const [field, value] of Object.entries(fields)) {
    if (gullitSource.appearance?.[field] === value) { console.log(`SKIP gullit-1962 appearance.${field}: already ${JSON.stringify(value)}`); continue }
    gullit ??= edit('gullit-1962')!
    gullit.appearance ??= {}
    gullit.appearance[field] = value
    console.log(`${label} gullit-1962 appearance.${field}: ${JSON.stringify(value)}`)
  }
}

const changes: Change[] = [...changed].map(([id, doc]) => ({ kind: 'person', id, doc }))
console.log(`${changes.length} people to change.`)
if (!apply) {
  console.log('Nothing written: rerun with --apply to write.')
  process.exit(0)
}
process.exit((await commit(changes)) ? 0 : 1)
