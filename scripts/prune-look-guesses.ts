// Undoes the look values an appearance batch filled without evidence, so the game draws those fields at random again.
// For each saved proposal in scripts/out/old/appearance and its player, a guessed hair style whose before value was
// empty and whose stored value is still the proposal's is removed from appearance; a guessed beard style is removed the
// same way, except a guessed none, and a removed beard style takes its colour with it. A guessed hair colour is kept: a
// nationality-based colour is a reasonable prior, and a random draw could make a Ghanaian blond. A guessed light skin on
// a sub-Saharan player becomes dark; every other skin stays as it is. height, build, features and other keys are never
// touched. Nothing is written unless --write is given: then the changed players go through the canonical writer.
// Usage: node scripts/prune-look-guesses.ts [--write]
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, commit, readAlmanac, type Change, type Doc } from './lib/almanac.ts'
import { pruneLook } from './lib/appearance.ts'

const APPEARANCE = path.join(OUT, 'old', 'appearance')
const { flags } = args()
const almanac = readAlmanac()

const FIELDS = ['skinTone', 'hairStyle', 'beardStyle', 'beardColour'] as const
const counts = new Map<string, number>(FIELDS.map((f) => [f, 0]))
const changes: Change[] = []
const first: string[] = []

if (!fs.existsSync(APPEARANCE)) {
  console.error(`No saved proposals in ${path.relative(process.cwd(), APPEARANCE)}: nothing to prune.`)
  process.exit(0)
}

for (const file of fs.readdirSync(APPEARANCE).filter((f) => f.endsWith('.json')).sort()) {
  const id = file.slice(0, -5)
  const doc = almanac.people.get(id)
  if (!doc?.player) continue
  let proposal: Doc
  try {
    proposal = JSON.parse(fs.readFileSync(path.join(APPEARANCE, file), 'utf8'))
  } catch {
    console.error(`  ${id}: not valid JSON, skipped`)
    continue
  }
  const stored = doc.appearance ?? {}
  const appearance = pruneLook(stored, proposal, doc.nationality)
  if (!appearance) continue

  const parts: string[] = []
  for (const field of FIELDS) {
    if ((stored[field] ?? undefined) === (appearance[field] ?? undefined)) continue
    counts.set(field, (counts.get(field) ?? 0) + 1)
    parts.push(appearance[field] === undefined ? `${field} removed` : `${field} ${stored[field]}->${appearance[field]}`)
  }
  const next = structuredClone(doc)
  next.appearance = appearance
  changes.push({ kind: 'person', id, doc: next })
  if (first.length < 10) first.push(`${id}: ${parts.join(', ')}`)
}

console.log(`Field changes: ${FIELDS.map((f) => `${f} ${counts.get(f) ?? 0}`).join(', ')}.`)
if (first.length) {
  console.log('First changes:')
  for (const line of first) console.log(`  ${line}`)
}
if (!flags.has('write')) {
  console.log(`${changes.length} files changed (dry run; rerun with --write to write).`)
  process.exit(0)
}
if (!changes.length) {
  console.log('No changes to write.')
  process.exit(0)
}
process.exit((await commit(changes)) ? 0 : 1)
