// Lowers alternative positions the sources do not support. Reads rows {id, slot, level} (the level the evidence supports),
// and for each person whose stored level for that slot is higher, sets it to the row's level; the slot is never removed.
// Usage: node scripts/lower-slots.ts <rows.json> [--apply]   (without --apply it prints what it would write)
import fs from 'node:fs'
import path from 'node:path'
import { args, commit, readAlmanac, type Change, type Doc } from './lib/almanac.ts'

const { flags, rest } = args()
const apply = flags.has('apply')
const rows = JSON.parse(fs.readFileSync(path.resolve(rest[0]), 'utf8')) as { id: string; slot: string; level: number }[]
const almanac = readAlmanac()
const changed = new Map<string, Doc>()
let lowered = 0
for (const row of rows) {
  const source = changed.get(row.id) ?? structuredClone(almanac.people.get(row.id))
  const others = source?.player?.otherPositions as { position: string; level: number }[] | undefined
  const entry = others?.find((o) => o.position === row.slot)
  if (!source || !entry || entry.level <= row.level) continue
  entry.level = row.level
  changed.set(row.id, source)
  lowered++
}
console.log(`${lowered} slots lowered in ${changed.size} people.`)
if (!apply) {
  console.log('Nothing written: rerun with --apply to write.')
  process.exit(0)
}
const changes: Change[] = [...changed].map(([id, doc]) => ({ kind: 'person', id, doc }))
process.exit((await commit(changes)) ? 0 : 1)
