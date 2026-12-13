// Writes the approved league appearances and goals to the almanac: for each listed person, the apps and goals of the
// career rows whose index is given. A row is written only where it exists and has no apps yet; only apps and, when the
// fix gives one, goals are set, and no other field is touched. Everything goes to the canonical writer in one commit.
// Usage: node scripts/apply-career.ts [--apply]   (without --apply it prints what it would write)
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, commit, readAlmanac, type Change, type Doc } from './lib/almanac.ts'

const { flags } = args()
const apply = flags.has('apply')
const label = apply ? 'WRITE' : 'WOULD WRITE'

const almanac = readAlmanac()
const open = path.join(OUT, 'open')
const fixes = JSON.parse(fs.readFileSync(path.join(open, 'career-fixes.json'), 'utf8')) as { id: string; rows: Record<string, { apps: number; goals?: number }> }[]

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

let seasons = 0
for (const { id, rows } of fixes) {
  if (!almanac.people.has(id)) { console.log(`SKIP ${id}: no such person`); continue }
  for (const [index, fix] of Object.entries(rows)) {
    const source = almanac.people.get(id)!
    const career: Doc[] | undefined = Array.isArray(source.player?.career) ? source.player.career : undefined
    const row = career?.[Number(index)]
    if (!row) { console.log(`SKIP ${id} career[${index}]: no such row`); continue }
    if (row.apps !== undefined) { console.log(`SKIP ${id} career[${index}]: already has apps ${row.apps}`); continue }
    const r = edit(id)!.player.career[Number(index)]
    r.apps = fix.apps
    if (fix.goals !== undefined) r.goals = fix.goals
    seasons++
    console.log(`${label} ${id} career[${index}] ${row.season}: apps ${fix.apps}${fix.goals === undefined ? '' : `, goals ${fix.goals}`}`)
  }
}

console.log(`${seasons} seasons, ${changed.size} people.`)
const changes: Change[] = [...changed].map(([id, doc]) => ({ kind: 'person', id, doc }))
console.log(`${changes.length} people to change.`)
if (!apply) {
  console.log('Nothing written: rerun with --apply to write.')
  process.exit(0)
}
process.exit((await commit(changes)) ? 0 : 1)
