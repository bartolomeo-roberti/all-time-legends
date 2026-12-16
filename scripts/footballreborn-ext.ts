// Gives a person without one the extensions.footballReborn block in the style of the others: next free person id, an unused
// three-letter dnaCode taken from the name, and (for a coach) the next free coach id with the person's own sources.
// Usage: node scripts/footballreborn-ext.ts <person-id> --reason "<starsReason>" [--write]
import { args, commit, readAlmanac, type Change } from './lib/almanac.ts'

const { rest, flags } = args()
const id = rest[0]
const reasonIdx = process.argv.indexOf('--reason')
const reason = reasonIdx > 0 ? process.argv[reasonIdx + 1] : undefined
const almanac = readAlmanac()
const p = almanac.people.get(id)
if (!p) { console.error(`no person ${id}`); process.exit(2) }
if (p.extensions?.footballReborn) { console.error(`${id} already has the block`); process.exit(2) }

const ids = new Set<number>(), coachIds = new Set<number>(), codes = new Set<string>()
for (const d of almanac.people.values()) {
  const e = d.extensions?.footballReborn
  if (!e) continue
  ids.add(e.id); codes.add(e.dnaCode)
  if (e.coach?.id !== undefined) coachIds.add(e.coach.id)
}
const next = (s: Set<number>) => Math.max(...s) + 1
const lastWord = (s?: string) => s?.trim().split(/\s+/).pop()
const letters = (p.name?.family ?? lastWord(p.name?.known) ?? lastWord(p.name?.full) ?? id).normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase()
const first = (p.name?.given ?? p.name?.known?.split(/\s+/)[0] ?? '').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase()
const candidates = [letters.slice(0, 3), first.slice(0, 1) + letters.slice(0, 2), letters.slice(0, 1) + letters.slice(-2), letters.slice(0, 2) + letters.slice(-1), letters.slice(0, 2) + first.slice(0, 1)]
const all = (letters + first).split('')
for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) for (let c = b + 1; c < all.length; c++) candidates.push(all[a] + all[b] + all[c])
const dnaCode = candidates.find((c) => c.length === 3 && !codes.has(c))
if (!dnaCode) { console.error('no free dnaCode among ' + candidates.join(',')); process.exit(1) }

const doc = structuredClone(p)
const block: Record<string, any> = { dnaCode, id: next(ids) }
if (p.coach) {
  if (!reason) { console.error('a coach needs --reason'); process.exit(2) }
  block.coach = { id: next(coachIds), sources: structuredClone(p.sources), starsReason: reason }
}
doc.extensions = { ...(doc.extensions ?? {}), footballReborn: block }
console.log(`${flags.has('write') ? 'WRITE' : 'WOULD WRITE'} ${id}: ${JSON.stringify(block)}`)
if (!flags.has('write')) process.exit(0)
const changes: Change[] = [{ kind: 'person', id, doc }]
process.exit((await commit(changes)) ? 0 : 1)
