// Applies the reviewed pace, acceleration and elevation corrections in scripts/pace-fixes.json to the almanac: for each
// listed person only the named physical values are set; stature and every other field stay as they are. Everything goes
// to the canonical writer in one commit.
// Usage: node scripts/apply-pace.ts [--write]   (without --write it prints what it would write)
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, args, commit, readAlmanac, type Change } from './lib/almanac.ts'
import { PACE_KEYS, applyPace, parsePaceFile } from './lib/pacefix.ts'

const { flags } = args()
const write = flags.has('write')

const almanac = readAlmanac()
const fixes = parsePaceFile(fs.readFileSync(path.join(ROOT, 'scripts', 'pace-fixes.json'), 'utf8'))
const { changed, unknown } = applyPace(almanac.people, fixes)

for (const [id, doc] of changed) {
  const fix = fixes[id]
  const before = almanac.people.get(id)!.player.attributes?.physical ?? {}
  const after = doc.player.attributes?.physical ?? {}
  const parts = PACE_KEYS.filter((key) => fix[key] !== undefined).map((key) => `${key} ${before[key]} -> ${after[key]}`)
  console.log(`${id}: ${parts.join(', ')}`)
}
for (const id of unknown) console.log(`UNKNOWN ${id}: no such person or no player`)
console.log(`${changed.size} people changed, ${unknown.length} unknown ids.`)
if (unknown.length) process.exit(1)

const changes: Change[] = [...changed].map(([id, doc]) => ({ kind: 'person', id, doc }))
if (!write) {
  console.log('Nothing written: rerun with --write to write.')
  process.exit(0)
}
process.exit((await commit(changes)) ? 0 : 1)
