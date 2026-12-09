// Applies a queue of fixes, from factcheck-wikidata.ts or factcheck-sonar.ts, to the almanac. Each line is checked again
// first: a person whose value moved since the check is left alone. A club fix sets `mainClub` to the club of the almanac
// that holds the proposed club's Wikidata item, else to the one club whose name, full name, short name or former name it
// is; a nationality fix sets the format's code of the proposed country. A role fix and a birth-year fix are never applied here and go to scripts/out/held-<queue file>: a role
// moves the positions and the goalkeeping ratings with it (rate the player again with rate-player.ts), and a birth year
// moves the person's id, which a published almanac never changes.
// Usage: node scripts/apply-fixes.ts <fixes.jsonl> [--apply]   (without --apply it prints what it would write)
import path from 'node:path'
import { OUT, ROLE_LETTER, args, commit, countries, qidOf, readAlmanac, readJsonl, writeJsonl, type Change, type Doc } from './lib/almanac.ts'
import { currentMatches, fold } from './lib/factcheck.ts'

const { flags, rest } = args()
if (!rest[0]) {
  console.error('Usage: node scripts/apply-fixes.ts <fixes.jsonl> [--apply]')
  process.exit(2)
}
const lines = readJsonl(path.resolve(rest[0]))
const almanac = readAlmanac()
const { nameOf, codeOf } = countries()

const clubsByName = new Map<string, string[]>()
for (const [id, c] of almanac.clubs) {
  const names = new Set([c.name, c.fullName, c.shortName, ...(c.formerNames ?? []).map((f: Doc) => f.name)].filter(Boolean).map(fold))
  for (const n of names) clubsByName.set(n, [...(clubsByName.get(n) ?? []), id])
}

const live = (d: Doc, field: string): unknown =>
  field === 'club' ? almanac.clubs.get(d.player?.mainClub)?.name
    : field === 'birthYear' ? Number(String(d.born).slice(0, 4))
      : field === 'nationality' ? nameOf.get(d.nationality)
        : ROLE_LETTER[d.player?.role]

const changed = new Map<string, Doc>(), review: Doc[] = []
for (const line of lines) {
  const d = changed.get(line.playerId) ?? structuredClone(almanac.people.get(line.playerId))
  const hold = (reason: string) => review.push({ ...line, reason })
  if (!d) { hold('the person is no longer in the almanac'); continue }
  if (!currentMatches(line.field, line.current, live(d, line.field))) { hold(`moved since the check: now ${JSON.stringify(live(d, line.field))}`); continue }
  if (line.field === 'role') { hold('a role change moves the positions and the goalkeeping ratings: rate the player again'); continue }
  if (line.field === 'birthYear') { hold("a birth year moves the person's id: change it by hand if the almanac is not published"); continue }
  if (line.field === 'nationality') {
    const code = codeOf.get(String(line.proposed).toLowerCase())
    if (!code) { hold(`${line.proposed} is not a country of the format's list`); continue }
    d.nationality = code
  } else if (line.field === 'club') {
    const team = line.evidence?.qualifiers?.team
    const byQid = team ? [...almanac.clubs].filter(([, c]) => qidOf(c) === team).map(([id]) => id) : []
    const ids = byQid.length ? byQid : clubsByName.get(fold(line.proposed)) ?? []
    if (ids.length !== 1) { hold(ids.length ? `several clubs are named ${line.proposed}: ${ids.join(', ')}` : `no club of the almanac is named ${line.proposed}: add it with add-club.ts`); continue }
    if (ids[0] === d.player.mainClub) { console.log(`SAME ${line.playerId} club: ${line.proposed} is the club ${ids[0]} he already has`); continue }
    d.player.mainClub = ids[0]
  } else { hold(`unknown field ${line.field}`); continue }
  changed.set(line.playerId, d)
  console.log(`${flags.has('apply') ? 'WRITE' : 'WOULD WRITE'} ${line.playerId} ${line.field}: ${JSON.stringify(line.current)} → ${JSON.stringify(line.proposed)}`)
}

const held = path.join(OUT, `held-${path.basename(rest[0])}`)
writeJsonl(held, review)
console.log(`${changed.size} people to change; ${review.length} lines held, with the reason, in ${path.relative(process.cwd(), held)}.`)
if (!flags.has('apply')) {
  console.log('Nothing written: rerun with --apply to write.')
  process.exit(0)
}
const changes: Change[] = [...changed].map(([id, doc]) => ({ kind: 'person', id, doc }))
process.exit((await commit(changes)) ? 0 : 1)
