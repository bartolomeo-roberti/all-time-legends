// Writes the approved role fixes to the almanac: the new main positions of the listed players, and the wide-midfield
// alternative of the attacking full-backs. A position change is applied only where the person's main position still
// matches the checked one; it sets the role from the new position's line, removes the new main from the player's other
// positions, keeps the old main as a third-level alternative when the change stays in the same line, and deletes the list
// if it ends empty. A full-back gains the slot at level 2 unless a wide position is already listed. Everything goes to the
// canonical writer in one commit.
// Usage: node scripts/apply-role-fixes.ts [--apply] [--roles <file>]   (without --apply it prints what it would write)
// --roles <file> reads the position rows from <file> (absolute or relative to the cwd) instead of
// scripts/out/open/roles-final.json, and skips the full-back part entirely.
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, commit, readAlmanac, type Change, type Doc } from './lib/almanac.ts'

const { flags } = args()
const apply = flags.has('apply')
const label = apply ? 'WRITE' : 'WOULD WRITE'

const almanac = readAlmanac()
const open = path.join(OUT, 'open')
const rolesFlag = flags.get('roles')
if (rolesFlag === true) {
  console.error('--roles needs a file path')
  process.exit(1)
}
const rolesPath = rolesFlag === undefined ? path.join(open, 'roles-final.json') : path.resolve(rolesFlag)
const roleRows = JSON.parse(fs.readFileSync(rolesPath, 'utf8')) as { id: string; main: string; pos: string; kind: 'line' | 'slot'; why: string }[]
const fullbackRows: [string, string, string, string, number][] = rolesFlag === undefined
  ? JSON.parse(fs.readFileSync(path.join(open, 'fullbacks.json'), 'utf8'))
  : []

/** The line each position belongs to, as the role the format stores. */
const LINE: Record<string, string> = {
  GK: 'goalkeeper',
  LDF: 'defender', CDF: 'defender', RDF: 'defender',
  LDM: 'midfielder', CDM: 'midfielder', RDM: 'midfielder',
  LMF: 'midfielder', CMF: 'midfielder', RMF: 'midfielder',
  LAM: 'midfielder', CAM: 'midfielder', RAM: 'midfielder',
  LFW: 'forward', CFW: 'forward', RFW: 'forward',
}
/** Any of these already counts as a wide-midfield alternative. */
const WIDE = new Set(['LMF', 'RMF', 'LAM', 'RAM', 'LFW', 'RFW'])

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

const rerated: string[] = []
for (const row of roleRows) {
  const source = almanac.people.get(row.id)
  if (!source) { console.log(`SKIP ${row.id} mainPosition: no such person`); continue }
  const oldMain = source.player.mainPosition
  if (oldMain !== row.main) { console.log(`SKIP ${row.id} mainPosition: is ${oldMain}, expected ${row.main}`); continue }
  const oldRole = source.player.role
  const newRole = LINE[row.pos]
  const p = edit(row.id)!.player
  p.mainPosition = row.pos
  let others: Doc[] = Array.isArray(p.otherPositions) ? p.otherPositions : []
  others = others.filter((o: Doc) => o.position !== row.pos)
  if (row.kind === 'slot' && oldMain !== row.pos && !others.some((o: Doc) => o.position === oldMain)) others.push({ position: oldMain, level: 3 })
  if (others.length) p.otherPositions = others
  else delete p.otherPositions
  p.role = newRole
  rerated.push(row.id)
  console.log(`${label} ${row.id} mainPosition: ${oldMain} → ${row.pos}; role: ${oldRole} → ${newRole}`)
}

let slotted = 0
for (const [id, , mainPosition, slot] of fullbackRows) {
  const source = almanac.people.get(id)
  if (!source) { console.log(`SKIP ${id} otherPositions: no such person`); continue }
  if (source.player.mainPosition !== mainPosition) { console.log(`SKIP ${id} otherPositions: is ${source.player.mainPosition}, expected ${mainPosition}`); continue }
  const current = changed.get(id) ?? source
  const others: Doc[] = Array.isArray(current.player.otherPositions) ? current.player.otherPositions : []
  if (others.some((o: Doc) => WIDE.has(o.position))) { console.log(`SKIP ${id} otherPositions: already has a wide position`); continue }
  const p = edit(id)!.player
  p.otherPositions = [...others, { position: slot, level: 2 }]
  slotted++
  console.log(`${label} ${id} otherPositions: + ${slot} (level 2)`)
}

fs.mkdirSync(open, { recursive: true })
fs.writeFileSync(path.join(open, 'rerate-ids.txt'), `${rerated.join(',')}\n`)

console.log(`${rerated.length} main-position changes, ${slotted} wide-midfield slots.`)
const changes: Change[] = [...changed].map(([id, doc]) => ({ kind: 'person', id, doc }))
console.log(`${changes.length} people to change.`)
if (!apply) {
  console.log('Nothing written: rerun with --apply to write.')
  process.exit(0)
}
process.exit((await commit(changes)) ? 0 : 1)
