// Read-only audit of the `playingStyle` and `careerSummary` texts against each player's own record: a club the player
// never played for, a year before he could play, a nationality that is not his, a line (goalkeeper, defender, forward)
// that is not his. Writes scripts/out/open/prose-findings.jsonl; changes nothing else.
// Usage: node scripts/prose-audit.ts [--out file]
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, readAlmanac, type Almanac, type Doc } from './lib/almanac.ts'
import { NATIONALITY_TABLE } from './lib/nationalities.ts'

export type Kind = 'club' | 'era' | 'nationality' | 'line'
export interface Finding { id: string; field: string; kind: Kind; words: string; contradicts: string }

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const PLAYER_NOUNS = new Set(['striker', 'defender', 'midfielder', 'goalkeeper', 'keeper', 'forward', 'winger', 'full', 'centre', 'center', 'captain', 'international', 'playmaker', 'wing', 'left', 'right', 'sweeper', 'libero', 'attacker', 'legend', 'icon', 'great', 'star', 'talent', 'player', 'style', 'target', 'poacher', 'stopper', 'regista', 'holding', 'defensive', 'attacking', 'central', 'box', 'creative', 'veteran', 'journeyman', 'goal', 'shot', 'number', 'no', 'classic', 'pioneer', 'born', 'hero'])
const SKIP_CLUB = new Set(['nice', 'reading', 'wolves', 'lens', 'hull', 'real', 'union', 'sporting', 'racing', 'victoria', 'central', 'nacional', 'national', 'olympic', 'olympique', 'city', 'united', 'town', 'rovers', 'rangers', 'wanderers', 'athletic', 'independiente', 'internacional', 'defensor', 'sparta', 'juventud', 'america', 'dynamo', 'spartak', 'lokomotiv', 'torpedo', 'olimpia', 'estudiantes', 'universidad', 'university', 'borussia', 'atletico', 'sport', 'sports', 'standard', 'brazil', 'england', 'spain', 'france', 'italy', 'germany'])

export function audit(almanac: Almanac = readAlmanac(), only?: Set<string>): Finding[] {
  const { people, clubs } = almanac
  // every club name as a phrase, longest first
  const phrases = new Map<string, Set<string>>() // folded phrase -> club ids
  const add = (phrase: string | undefined, id: string) => {
    if (!phrase) return
    const f = fold(phrase)
    if (f.length < 4 || SKIP_CLUB.has(f) || f.split(' ').length === 1 && f.length < 5) return
    if (!phrases.has(f)) phrases.set(f, new Set())
    phrases.get(f)!.add(id)
  }
  for (const [id, c] of clubs) { add(c.name, id); add(c.fullName, id) }
  const sorted = [...phrases.keys()].sort((a, b) => b.length - a.length)
  const natByCode = new Map(NATIONALITY_TABLE.map((e) => [e.code, e]))
  const findings: Finding[] = []

  for (const [id, d] of people) {
    const p = d.player
    if (!p || (only && !only.has(id))) continue
    const own = new Set<string>(), ownNames: string[] = []
    const addOwn = (cid?: string, name?: string) => {
      if (cid) { own.add(cid); const c = clubs.get(cid); if (c) { ownNames.push(fold(c.name)); if (c.fullName) ownNames.push(fold(c.fullName)) } }
      if (name) ownNames.push(fold(name))
    }
    addOwn(p.mainClub)
    for (const r of p.career ?? []) addOwn(r.club, r.clubName)
    const born = Number(String(d.born).slice(0, 4))
    const firstSeason = Math.min(...((p.career ?? []).map((r: Doc) => Number(String(r.season).slice(0, 4))).filter(Number.isFinite)), 9999)
    const line = p.mainPosition === 'GK' ? 'GK' : /DF|CB|LIB/.test(p.mainPosition) ? 'D' : /FW/.test(p.mainPosition) ? 'F' : 'M'
    for (const field of ['playingStyle', 'careerSummary']) {
      const text: string = p[field] ?? ''
      if (!text) continue
      const f = ' ' + fold(text) + ' '
      // clubs: longest match first, consumed so a short name inside a longer one is not read twice
      let rest = f
      const seen = new Set<string>()
      for (const ph of sorted) {
        if (!rest.includes(' ' + ph + ' ')) continue
        rest = rest.split(' ' + ph + ' ').join('  ')
        const ids = phrases.get(ph)!
        if ([...ids].some((c) => own.has(c))) continue
        if (ownNames.some((n) => n === ph || n.includes(ph) || ph.includes(n) && n.length >= 5)) continue
        if (seen.has(ph)) continue
        seen.add(ph)
        findings.push({ id, field, kind: 'club', words: ph, contradicts: 'not among his career clubs' })
      }
      // era
      for (const m of text.matchAll(/\b(1[89]\d\d|20[0-3]\d)\b(?!\s*(?:-|–)\s*\d)/g)) {
        const y = Number(m[1])
        if (Number.isFinite(born) && y < born + 12) findings.push({ id, field, kind: 'era', words: m[1], contradicts: `born ${born}` })
        else if (firstSeason < 9999 && y < firstSeason - 3 && y >= born + 12 && !/born|b\.|since/.test(text.slice(Math.max(0, m.index! - 12), m.index!))) findings.push({ id, field, kind: 'era', words: m[1], contradicts: `first season ${firstSeason}` })
      }
      for (const m of text.matchAll(/\b(1[89]\d0|20[0-3]0)s\b/g)) {
        const y = Number(m[1])
        if (Number.isFinite(born) && y + 9 < born + 12) findings.push({ id, field, kind: 'era', words: m[0], contradicts: `born ${born}` })
        else if (firstSeason < 9999 && y + 9 < firstSeason - 3) findings.push({ id, field, kind: 'era', words: m[0], contradicts: `first season ${firstSeason}` })
      }
      // nationality: a demonym that is not his, outside a club name
      const mine = natByCode.get(d.nationality)
      const mineSet = new Set(mine ? [...mine.demonyms, ...mine.names].map(fold) : [])
      const ownCountryDemonyms = new Set<string>()
      for (const e of NATIONALITY_TABLE) if (e.code === d.nationality) continue
      const stripped = f.split(' ').length ? f : f
      let clubless = stripped
      for (const ph of sorted) if (clubless.includes(' ' + ph + ' ')) clubless = clubless.split(' ' + ph + ' ').join('  ')
      for (const e of NATIONALITY_TABLE) {
        if (e.code === d.nationality) continue
        for (const dm of e.demonyms) {
          const fd = fold(dm)
          if (mineSet.has(fd) || !clubless.includes(' ' + fd + ' ')) continue
          // "Austrian league", "Dutch football" name a competition, not the player; the player is "a Dutch striker"
          const after = clubless.split(' ' + fd + ' ')[1]?.trim().split(' ')[0] ?? ''
          if (!PLAYER_NOUNS.has(after)) continue
          if (['german', 'irish', 'british', 'dutch', 'soviet', 'yugoslav', 'czech', 'serbian', 'korean'].includes(fd)) { if (['GER', 'FRG', 'GDR', 'NIR', 'IRL', 'ENG', 'SCO', 'WAL', 'NED', 'URS', 'RUS', 'UKR', 'YUG', 'SRB', 'CRO', 'BIH', 'MNE', 'MKD', 'SLO', 'CZE', 'SVK', 'TCH', 'KOR', 'PRK'].includes(d.nationality)) continue }
          findings.push({ id, field, kind: 'nationality', words: dm, contradicts: `nationality ${d.nationality}` })
        }
      }
      // line
      const words = (w: string) => f.includes(' ' + w + ' ') && !(w === 'sweeper' && /sweeper keeper/.test(f))
      const bad: string[] = []
      if (line !== 'GK') for (const w of ['goalkeeper', 'keeper', 'goalie', 'shot stopper']) if (words(w)) bad.push(w)
      if (line === 'GK') for (const w of ['defender', 'centre back', 'center back', 'full back', 'sweeper', 'libero', 'striker', 'centre forward', 'center forward', 'poacher', 'midfielder', 'winger']) if (words(w)) bad.push(w)
      if (line === 'F') for (const w of ['defender', 'centre back', 'center back', 'full back', 'libero']) if (words(w)) bad.push(w)
      if (line === 'D') for (const w of ['striker', 'centre forward', 'center forward', 'poacher', 'target man']) if (words(w)) bad.push(w)
      for (const w of bad) findings.push({ id, field, kind: 'line', words: w, contradicts: `${p.mainPosition} (${line})` })
    }
  }
  return findings
}

if (process.argv[1]?.endsWith('prose-audit.ts')) {
  const { flags } = args()
  const out = String(flags.get('out') ?? path.join(OUT, 'open', 'prose-findings.jsonl'))
  const findings = audit()
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, findings.map((x) => JSON.stringify(x)).join('\n') + (findings.length ? '\n' : ''))
  const by: Record<string, number> = {}
  for (const x of findings) by[x.kind] = (by[x.kind] ?? 0) + 1
  const texts = new Set(findings.map((x) => x.id + x.field)), players = new Set(findings.map((x) => x.id))
  console.log(`${findings.length} findings in ${texts.size} texts of ${players.size} players`, by)
}
