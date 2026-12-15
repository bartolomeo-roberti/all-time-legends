// Removes people from the almanac: deletes their files, then validates and builds. When the almanac is refused, the files
// come back. Nothing else may refer to a person (the check below refuses when a club or person file mentions the id).
// Usage: node scripts/remove-person.ts <id> [<id> ...] [--write]
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, args, build, readAlmanac } from './lib/almanac.ts'

const { flags, rest } = args()
if (!rest.length) { console.error('Usage: node scripts/remove-person.ts <id> [<id> ...] [--write]'); process.exit(2) }
const almanac = readAlmanac()
const files = new Map<string, string>()
for (const id of rest) {
  const file = path.join(ROOT, 'people', `${id}.json`)
  if (!almanac.people.has(id) || !fs.existsSync(file)) { console.error(`No person ${id}.`); process.exit(1) }
  files.set(file, fs.readFileSync(file, 'utf8'))
}
for (const dir of ['people', 'clubs']) for (const f of fs.readdirSync(path.join(ROOT, dir))) {
  const text = fs.readFileSync(path.join(ROOT, dir, f), 'utf8')
  for (const id of rest) if (!f.startsWith(`${id}.`) && text.includes(`"${id}"`)) { console.error(`${dir}/${f} refers to ${id}.`); process.exit(1) }
}
for (const id of rest) console.log(`${flags.has('write') ? 'REMOVE' : 'WOULD REMOVE'} ${id} (${almanac.people.get(id)!.name?.known})`)
if (!flags.has('write')) { console.log('Nothing removed: rerun with --write.'); process.exit(0) }
for (const file of files.keys()) fs.rmSync(file)
if (await build()) process.exit(0)
for (const [file, text] of files) fs.writeFileSync(file, text)
console.error('Every file is back as it was.')
process.exit(1)
