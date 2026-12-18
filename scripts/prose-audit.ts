// Read-only audit of the `playingStyle` and `careerSummary` texts against each player's own record: a club the player
// never played for, a year before he could play, a nationality that is not his, a line (goalkeeper, defender, forward)
// that is not his. Writes scripts/out/open/prose-findings.jsonl; changes nothing else.
// Usage: node scripts/prose-audit.ts [--out file]
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, readAlmanac, type Almanac, type Doc } from './lib/almanac.ts'
import { NATIONALITY_TABLE } from './lib/nationalities.ts'

export type Kind = 'club' | 'era' | 'nationality' | 'line' | 'last' | 'return' | 'prime'
export interface Finding { id: string; field: string; kind: Kind; words: string; contradicts: string }

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const PLAYER_NOUNS = new Set(['striker', 'defender', 'midfielder', 'goalkeeper', 'keeper', 'forward', 'winger', 'full', 'centre', 'center', 'captain', 'international', 'playmaker', 'wing', 'left', 'right', 'sweeper', 'libero', 'attacker', 'legend', 'icon', 'great', 'star', 'talent', 'player', 'style', 'target', 'poacher', 'stopper', 'regista', 'holding', 'defensive', 'attacking', 'central', 'box', 'creative', 'veteran', 'journeyman', 'goal', 'shot', 'number', 'no', 'classic', 'pioneer', 'born', 'hero'])
const SKIP_CLUB = new Set(['nice', 'reading', 'wolves', 'lens', 'hull', 'real', 'union', 'sporting', 'racing', 'victoria', 'central', 'nacional', 'national', 'olympic', 'olympique', 'city', 'united', 'town', 'rovers', 'rangers', 'wanderers', 'athletic', 'independiente', 'internacional', 'defensor', 'sparta', 'juventud', 'america', 'dynamo', 'spartak', 'lokomotiv', 'torpedo', 'olimpia', 'estudiantes', 'universidad', 'university', 'borussia', 'atletico', 'sport', 'sports', 'standard', 'brazil', 'england', 'spain', 'france', 'italy', 'germany'])

const RETURN_CUE = /\b(returned to|returns to|return to|returning to|rejoined|rejoining|rejoins|(?<!(?:left|right|full|centre|center|wing|half)) back at|back to|went back to)\b/g
const SECOND_SPELL = /\b(return|returned|returns|returning|rejoin|rejoined|rejoins|back|again|second spell|second stint|another spell|another stint|two spells|two stints|third spell)\b/

/** The three order rules of a career text: the last club named is the club of the last row; a return needs an earlier spell; a prime spell at a club he came back to says so. */
function careerOrder(f: string, stints: string[], phrasesOf: (k: string) => string[], mainClub?: string): { kind: Kind; words: string; contradicts: string }[] {
  const out: { kind: Kind; words: string; contradicts: string }[] = []
  if (stints.length < 2) return out
  const keys = [...new Set(stints)]
  const at = (k: string) => Math.max(-1, ...phrasesOf(k).map((ph) => f.lastIndexOf(' ' + ph + ' ')))
  const pos = keys.map((k) => [k, at(k)] as const).filter(([, i]) => i >= 0)
  if (pos.length >= 2) {
    const last = pos.reduce((a, b) => (b[1] > a[1] ? b : a))[0], final = stints[stints.length - 1]
    if (last !== final && !stints.slice(-2).includes(last)) out.push({ kind: 'last', words: last, contradicts: `last row is ${final}` })
  }
  for (const m of f.matchAll(RETURN_CUE)) {
    const tail = f.slice(m.index! + m[0].length, m.index! + m[0].length + 45)
    const k = keys.find((x) => phrasesOf(x).some((ph) => tail.trimStart().startsWith(ph + ' ')))
    if (k && stints.filter((x) => x === k).length < 2) out.push({ kind: 'return', words: `${m[0]} ${k}`, contradicts: 'no earlier spell there' })
  }
  const twoRanges = (k: string) => phrasesOf(k).some((ph) => new RegExp(' ' + ph + '[^.;]{0,40}\\b(19|20)\\d\\d \\d{4}\\b[^.;]{0,25}\\band\\b[^.;]{0,6}\\b(19|20)\\d\\d').test(f) || (f.split(' ' + ph + ' ').length > 2))
  if (mainClub && stints.filter((x) => x === mainClub).length >= 2 && !SECOND_SPELL.test(f) && !twoRanges(mainClub)) out.push({ kind: 'prime', words: mainClub, contradicts: 'prime club he returned to, text does not say so' })
  return out
}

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
  // the almanac uses ISO codes where the table uses FIFA ones
  const CODE_ALIAS: Record<string, string> = { NGA: 'NGR', NLD: 'NED', DEU: 'GER', CHE: 'SUI', PRT: 'POR', HRV: 'CRO', DNK: 'DEN', GRC: 'GRE', SVN: 'SLO', LVA: 'LAT', BGR: 'BUL', ZAF: 'RSA', ARE: 'UAE', DZA: 'ALG', IDN: 'IDN' }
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
    // a year that is part of one of his own clubs' names is not a date; nor is a club phrase that is his own name
    const ownYears = new Set<string>(); for (const n of ownNames) for (const y of n.match(/\b\d{4}\b/g) ?? []) ownYears.add(y)
    for (const cid of own) for (const y of cid.match(/\d{4}/g) ?? []) ownYears.add(y)
    for (const r of p.career ?? []) { const y = String(r.season).slice(0, 4); ownYears.add(y); ownYears.add(String(Number(y) + 1)) }
    const nameFold = fold(`${d.name.known} ${d.name.given ?? ''} ${d.name.family ?? ''}`)
    const born = Number(String(d.born).slice(0, 4))
    const firstSeason = Math.min(...((p.career ?? []).map((r: Doc) => Number(String(r.season).slice(0, 4))).filter(Number.isFinite)), 9999)
    const line = p.mainPosition === 'GK' ? 'GK' : /DF|CB|LIB/.test(p.mainPosition) ? 'D' : /FW/.test(p.mainPosition) ? 'F' : 'M'
    // his career as contiguous stints (a return to a club is a new stint), each with the phrases that name its club
    const rows = [...(p.career ?? [])].filter((r: Doc) => r.club).sort((a: Doc, b: Doc) => Number(String(a.season).slice(0, 4)) - Number(String(b.season).slice(0, 4)))
    const keyOf = (r: Doc) => r.club ?? fold(r.clubName)
    const stints: string[] = []
    for (const r of rows) { const k = keyOf(r); if (stints[stints.length - 1] !== k) stints.push(k) }
    const phrasesOf = (k: string): string[] => { const c = clubs.get(k); return (c ? [fold(c.name), c.fullName ? fold(c.fullName) : ''] : [k]).filter((x) => x.length >= 4 && !SKIP_CLUB.has(x)) }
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
        if (seen.has(ph) || (' ' + nameFold + ' ').includes(' ' + ph + ' ')) continue
        seen.add(ph)
        findings.push({ id, field, kind: 'club', words: ph, contradicts: 'not among his career clubs' })
      }
      // era: a year inside a club's name (1860 München, Lyn 1896) is not a date
      const eraText = text.replace(/\b(1[89]\d\d)(?=\s+[A-ZÀ-Ý])/g, ' ').replace(/\b(?<=[A-ZÀ-Ý][\wÀ-ÿ]+\s)(1[89]\d\d)\b(?=\s+(?:FK|FC|SC|AC|IF|BK|SK))/g, ' ')
      for (const m of eraText.matchAll(/\b(1[89]\d\d|20[0-3]\d)\b(?!\s*(?:-|–)\s*\d)/g)) {
        const y = Number(m[1])
        if (ownYears.has(m[1])) continue
        if (Number.isFinite(born) && y < born + 12) findings.push({ id, field, kind: 'era', words: m[1], contradicts: `born ${born}` })
        else if (firstSeason < 9999 && y < firstSeason - 3 && y >= born + 12 && !/born|b\.|since/.test(eraText.slice(Math.max(0, m.index! - 12), m.index!))) findings.push({ id, field, kind: 'era', words: m[1], contradicts: `first season ${firstSeason}` })
      }
      for (const m of text.matchAll(/\b(1[89]\d0|20[0-3]0)s\b/g)) {
        const y = Number(m[1])
        if (Number.isFinite(born) && y + 9 < born + 12) findings.push({ id, field, kind: 'era', words: m[0], contradicts: `born ${born}` })
        else if (firstSeason < 9999 && y + 9 < firstSeason - 3) findings.push({ id, field, kind: 'era', words: m[0], contradicts: `first season ${firstSeason}` })
      }
      // nationality: a demonym that is not his, outside a club name
      const natCode = CODE_ALIAS[d.nationality] ?? d.nationality
      const mine = natByCode.get(natCode)
      const mineSet = new Set(mine ? [...mine.demonyms, ...mine.names].map(fold) : [])
      const ownCountryDemonyms = new Set<string>()
      for (const e of NATIONALITY_TABLE) if (e.code === d.nationality) continue
      const stripped = f.split(' ').length ? f : f
      let clubless = stripped
      for (const ph of sorted) if (clubless.includes(' ' + ph + ' ')) clubless = clubless.split(' ' + ph + ' ').join('  ')
      for (const e of NATIONALITY_TABLE) {
        if (e.code === natCode) continue
        for (const dm of e.demonyms) {
          const fd = fold(dm)
          if (mineSet.has(fd) || !clubless.includes(' ' + fd + ' ')) continue
          // "Austrian league", "Dutch football" name a competition, not the player; the player is "a Dutch striker"
          const after = clubless.split(' ' + fd + ' ')[1]?.trim().split(' ')[0] ?? ''
          if (!PLAYER_NOUNS.has(after)) continue
          if (['german', 'irish', 'british', 'dutch', 'soviet', 'yugoslav', 'czech', 'serbian', 'korean'].includes(fd)) { if (['GER', 'FRG', 'GDR', 'NIR', 'IRL', 'ENG', 'SCO', 'WAL', 'NED', 'URS', 'RUS', 'UKR', 'YUG', 'SRB', 'CRO', 'BIH', 'MNE', 'MKD', 'SLO', 'CZE', 'SVK', 'TCH', 'KOR', 'PRK'].includes(natCode)) continue }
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
      if (field === 'careerSummary') for (const x of careerOrder(f, stints, phrasesOf, p.mainClub)) findings.push({ id, field, ...x })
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
