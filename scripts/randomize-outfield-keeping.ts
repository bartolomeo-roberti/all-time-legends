// Gives every outfield player slightly varied goalkeeping attributes: each of the ten is a seeded draw of 0.5, 1.0 or
// 1.5 stars (file values 7, 23 or 42) at 60/25/15 percent, deterministic from the player's id and the attribute's name.
// A player with any goalkeeping value above 42 is a known exception and stays untouched. The derived categories are left
// out, so the format recomputes them. Nothing is written unless --write is given: then the changed players go through the
// canonical writer.
// Usage: node scripts/randomize-outfield-keeping.ts [--write]
import { args, commit, readAlmanac, type Change } from './lib/almanac.ts'
import { CATEGORY_GROUPS } from './lib/dna.ts'
import { outfieldKeepingValue } from './lib/evidence-rating.ts'

const { flags } = args()
const almanac = readAlmanac()

const changes: Change[] = []
const counts = new Map<number, number>([[7, 0], [23, 0], [42, 0]])
let exceptions = 0
for (const [id, doc] of almanac.people) {
  const player = doc.player
  if (!player || player.role === 'goalkeeper') continue
  const keeping = player.attributes?.goalkeeping
  if (!keeping) continue
  if (CATEGORY_GROUPS.goalkeeping.some((a) => Number(keeping[a]) > 42)) { exceptions++; continue }
  const next = structuredClone(doc)
  for (const attr of CATEGORY_GROUPS.goalkeeping) {
    const value = outfieldKeepingValue(id, attr)
    next.player.attributes.goalkeeping[attr] = value
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  delete next.player.categories
  changes.push({ kind: 'person', id, doc: next })
}

const total = [...counts.values()].reduce((a, b) => a + b, 0)
const share = (value: number) => (total ? ((counts.get(value)! / total) * 100).toFixed(1) : '0.0')
console.log(`${changes.length} outfield players changed, ${exceptions} exceptions left untouched.`)
console.log(`goalkeeping values: 7 ${share(7)}%, 23 ${share(23)}%, 42 ${share(42)}% (${total} values).`)
if (!flags.has('write')) {
  console.log(`${changes.length} players would change; nothing written: rerun with --write to write.`)
  process.exit(0)
}
process.exit((await commit(changes)) ? 0 : 1)
