// Finds the seasons missing inside players' careers and fills them from cached per-game data and
// Wikipedia career tables/infoboxes. Reads caches once; never writes people/ unless `apply --write` is given.
// Usage: node scripts/career-gaps.ts measure
//        node scripts/career-gaps.ts plan
//        node scripts/career-gaps.ts calibrate [--sample N] [--show]
//        node scripts/career-gaps.ts apply [--write]
import fs from 'node:fs'
import path from 'node:path'
import { OUT, args, commit, qidOf, readAlmanac, type Almanac, type Change, type Doc } from './lib/almanac.ts'
import { clubKey } from './lib/current.ts'
import {
  fits, fullNameKey, gameRows, insertRows, labelHalves, learnClubs, learnLabels, learnSourceClubs, learnTrust, mergeSources,
  missingCount, missingYears, pageRows, parseInfobox, parseSquadre, resolveSourceTarget, resolveSpellTarget, sameTarget,
  sourceVotesExcluding, spellKey, trustedExcluding,
  type CareerRow, type Conflict, type GapRow, type LabelLearner, type ParsedSpell, type SourceClubLearner, type SourcedRow,
  type Target, type TmGame, type TrustLearner,
} from './lib/careergaps.ts'

const { rest, flags } = args()
const mode = rest[0]
const openDir = path.join(OUT, 'open')
const tmCache = path.join(OUT, 'cache', 'tm')
const pagesCache = path.join(OUT, 'cache', 'pages')
const tmIdsFile = path.join(openDir, 'tm-ids.json')
const titlesFile = path.join(openDir, 'gap-titles.json')
const planFile = path.join(openDir, 'career-gaps.json')
const conflictsFile = path.join(openDir, 'career-gaps-conflicts.json')

/** Learned page names read by hand and found to be another club: they keep the page's name. */
const WRONG_VOTES = ['El Mansoura SC', 'Pelita Jaya', 'CDUC', 'U.S. Tempio', 'Racing Levallois 92', 'FC Vigor Senigallia', 'ASC Niarry Tally', 'C.A. Basañez', 'Lanceros Boyacá', "Sant'Anna d'Alfaedo", 'Atletico Junior', 'Olympic Beirut', 'FC Craiova', 'A.S. Gualdo Calcio', 'Providence Clamdiggers (soccer)']
  .map((n) => `en:${n}`).concat(['El Mansoura', 'Sopot', 'Proleter Novi Sad', 'Shizuoka', 'FC Craiova', 'Gualdo', 'Olympic Beirut', 'Vigor Senigallia', 'Sao Cristovao', 'Rennes 2', 'Venezia-Mestre', 'Tolosa 2', 'Eagle Cement', 'Lanceros', 'Lidingo', 'Providence', 'Schwarz-Weiß Bülse', 'Plus Ultra', 'Al Ahly Doha', 'Union', 'Siviglia Atletico', 'Etoile Morne'].map((n) => `it:${n}`))
const WRONG_SOURCE_VOTES = ['Durban City Football Club', 'Vigor Campagnano GialloBlu', 'SK Odessa (-1999)', 'NK Inker']

type Titles = Record<string, { en?: string; it?: string }>
type PlanEntry = { id: string; rows: SourcedRow[] }
type ConflictEntry = Conflict & { id: string }

const readJson = <T>(file: string, fallback: T): T => {
  if (!fs.existsSync(file)) return fallback
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T } catch { return fallback }
}
const pageFile = (lang: 'en' | 'it', title: string) => path.join(pagesCache, lang, `${encodeURIComponent(title)}.json`)
const readPageText = (lang: 'en' | 'it', title: string): string | undefined => {
  const file = pageFile(lang, title)
  if (!fs.existsSync(file)) return undefined
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8')) as { title?: string; text?: string }
    return typeof d.text === 'string' ? d.text : undefined
  } catch { return undefined }
}
const bornYear = (doc: Doc): number | undefined => {
  const m = /^\s*(\d{4})/.exec(String(doc?.born ?? ''))
  return m ? Number(m[1]) : undefined
}

type Context = {
  almanac: Almanac
  gapTitles: Titles
  tmNames: Record<string, string>
  tmIds: Record<string, string>
  gamesById: Map<string, TmGame[]>
  cachedPageIds: Set<string>
  longest: Map<string, number>
  learner: LabelLearner
  trust: TrustLearner
  sourceClubs: SourceClubLearner
  tmIdMap: Map<string, string>
  clubNamesOf: (clubId: string) => string[]
  clubFilesByKey: Map<string, string[]>
  votes: Map<string, Target>
  parsedPages: Map<string, { en?: ParsedSpell[]; it?: ParsedSpell[] }>
  rowsFor: (target: Target) => CareerRow[]
  keyEn: (s: ParsedSpell) => string | undefined
  keyIt: (s: ParsedSpell) => string | undefined
}

function loadTmClubMap(almanac: Almanac): { idMap: Map<string, string>; idsOfClub: Map<string, Set<string>> } {
  const idMap = new Map<string, string>(), idsOfClub = new Map<string, Set<string>>()
  for (const [id, doc] of almanac.clubs) {
    const q = qidOf(doc)
    if (!q) continue
    const file = path.join(OUT, 'cache', 'wikidata', 'tmclub', `${q}.json`)
    if (!fs.existsSync(file)) continue
    let ent: any
    try { ent = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { continue }
    const vals = ((ent?.claims?.P7223 ?? []) as any[])
      .filter((c) => c.rank !== 'deprecated')
      .map((c) => c.mainsnak?.datavalue?.value)
      .filter((v): v is string => typeof v === 'string' && /^\d+$/.test(v))
    if (!vals.length) continue
    const set = new Set(vals)
    idsOfClub.set(id, set)
    for (const v of set) if (!idMap.has(v)) idMap.set(v, id)
  }
  return { idMap, idsOfClub }
}

function buildContext(almanac: Almanac, gapTitles: Titles): Context {
  const tmIds = readJson<Record<string, string>>(tmIdsFile, {})
  const tmNames = readJson<Record<string, string>>(path.join(tmCache, 'clubs.json'), {})
  const { idMap: tmIdMap, idsOfClub } = loadTmClubMap(almanac)

  const namesCache = new Map<string, string[]>()
  const clubNamesOf = (id: string): string[] => {
    const cached = namesCache.get(id)
    if (cached) return cached
    const d = almanac.clubs.get(id)
    let names = d ? [d.name, d.fullName, d.shortName].filter((x: unknown): x is string => typeof x === 'string' && x.length > 0) : []
    if (!names.length) names = [id]
    namesCache.set(id, names)
    return names
  }
  const byFullKey = new Map<string, Set<string>>()
  for (const [id, doc] of almanac.clubs) {
    for (const n of [doc.name, doc.fullName, doc.shortName]) {
      if (typeof n !== 'string' || !n) continue
      const k = fullNameKey(n)
      if (!k) continue
      const set = byFullKey.get(k) ?? new Set<string>()
      set.add(id)
      byFullKey.set(k, set)
    }
  }
  const clubFilesByKey = new Map<string, string[]>()
  for (const [k, set] of byFullKey) clubFilesByKey.set(k, [...set])

  const rowsByClub = new Map<string, CareerRow[]>(), rowsByName = new Map<string, CareerRow[]>()
  for (const [, doc] of almanac.people) {
    for (const row of (doc.player?.career ?? []) as CareerRow[]) {
      if (typeof row.club === 'string' && row.club) {
        const a = rowsByClub.get(row.club) ?? []
        a.push(row); rowsByClub.set(row.club, a)
      }
      if (typeof row.clubName === 'string' && row.clubName) {
        const k = clubKey(row.clubName)
        if (k) { const a = rowsByName.get(k) ?? []; a.push(row); rowsByName.set(k, a) }
      }
    }
  }
  const rowsFor = (target: Target): CareerRow[] => target.club
    ? rowsByClub.get(target.club) ?? []
    : rowsByName.get(clubKey(target.clubName ?? '')) ?? []

  const gamesById = new Map<string, TmGame[]>()
  const longest = new Map<string, number>()
  for (const [id, tm] of Object.entries(tmIds)) {
    if (!almanac.people.has(id)) continue
    const file = path.join(tmCache, `${tm}.json`)
    if (!fs.existsSync(file)) continue
    let games: TmGame[]
    try { games = JSON.parse(fs.readFileSync(file, 'utf8')) as TmGame[] } catch { continue }
    if (!Array.isArray(games)) continue
    gamesById.set(id, games)
    for (const e of games) {
      const k = `${e.k}|${e.s}`
      const n = Number(e.n) || 0
      if ((longest.get(k) ?? 0) < n) longest.set(k, n)
    }
  }
  const labelPlayers = []
  for (const [id, games] of gamesById) {
    const doc = almanac.people.get(id)
    const career = doc?.player?.career as CareerRow[] | undefined
    if (!career) continue
    labelPlayers.push({
      id,
      career,
      games,
      tmName: (c: string) => tmNames[c] ?? '',
      clubNames: (row: CareerRow) => {
        const names: string[] = []
        if (row.club) names.push(...clubNamesOf(row.club))
        if (row.clubName) names.push(row.clubName)
        return names
      },
      clubIds: (row: CareerRow) => (row.club ? [...(idsOfClub.get(row.club) ?? [])] : []),
    })
  }
  const learner = learnLabels(labelPlayers)
  const trust = learnTrust(labelPlayers, learner.lookup, { longest, full: 0.95 })
  const sourceClubs = learnSourceClubs(labelPlayers, learner.lookup)

  const parsedPages = new Map<string, { en?: ParsedSpell[]; it?: ParsedSpell[] }>()
  const cachedPageIds = new Set<string>()
  for (const [id, titles] of Object.entries(gapTitles)) {
    const doc = almanac.people.get(id)
    if (!doc?.player) continue
    const p: { en?: ParsedSpell[]; it?: ParsedSpell[] } = {}
    let cached = false
    if (titles?.en) {
      const text = readPageText('en', titles.en)
      if (text !== undefined) { cached = true; p.en = parseInfobox(text) }
    }
    if (titles?.it) {
      const text = readPageText('it', titles.it)
      if (text !== undefined) { cached = true; p.it = parseSquadre(text) }
    }
    if (cached) { cachedPageIds.add(id); parsedPages.set(id, p) }
  }
  const enPlayers: { career: CareerRow[]; spells: ParsedSpell[] }[] = []
  const itPlayers: { career: CareerRow[]; spells: ParsedSpell[] }[] = []
  for (const [id, p] of parsedPages) {
    const career = (almanac.people.get(id)?.player?.career ?? []) as CareerRow[]
    if (p.en) enPlayers.push({ career, spells: p.en })
    if (p.it) itPlayers.push({ career, spells: p.it })
  }
  const votes = new Map<string, Target>()
  const keyEn = spellKey('en'), keyIt = spellKey('it')
  for (const [k, v] of learnClubs(enPlayers, keyEn)) votes.set(k, v)
  for (const [k, v] of learnClubs(itPlayers, keyIt)) votes.set(k, v)

  for (const k of WRONG_VOTES) votes.delete(k)
  for (const c of [...sourceClubs.votes.keys()]) if (WRONG_SOURCE_VOTES.includes(tmNames[c] ?? '')) sourceClubs.votes.delete(c)

  return {
    almanac, gapTitles, tmNames, tmIds, gamesById, cachedPageIds, longest, learner, trust, sourceClubs, tmIdMap,
    clubNamesOf, clubFilesByKey, votes, parsedPages, rowsFor, keyEn, keyIt,
  }
}

type PlanOptions = { career?: CareerRow[]; trusted?: (competition: string, seasonId: number) => boolean; sourceVotes?: Map<string, Target> }
function planPlayer(id: string, doc: Doc, ctx: Context, opts: PlanOptions = {}): { rows: SourcedRow[]; conflicts: Conflict[] } {
  const career = opts.career ?? ((doc.player?.career ?? []) as CareerRow[])
  const born = bornYear(doc)
  const halves = missingYears(career, born)
  if (!halves.size) return { rows: [], conflicts: [] }
  const games = ctx.gamesById.get(id) ?? []
  const goalkeeper = doc.player?.role === 'goalkeeper'
  const targetCtx = {
    career,
    clubNamesOf: ctx.clubNamesOf,
    votes: ctx.votes,
    sourceVotes: opts.sourceVotes ?? ctx.sourceClubs.votes,
    idMap: ctx.tmIdMap,
    clubFilesByKey: ctx.clubFilesByKey,
  }
  const game = games.length
    ? gameRows(games, {
      halves,
      lookup: ctx.learner.lookup,
      tmName: (c) => ctx.tmNames[c] ?? '',
      resolveClub: (c, name) => resolveSourceTarget(c, name, targetCtx),
      goalkeeper,
      longest: ctx.longest,
      full: 0.95,
      trusted: opts.trusted ?? ctx.trust.trusted,
    })
    : []
  const pages = ctx.parsedPages.get(id) ?? {}
  const en = pages.en?.length
    ? pageRows({
      halves, career, spells: pages.en,
      resolve: (s) => resolveSpellTarget(s, targetCtx, ctx.keyEn),
      rowsFor: ctx.rowsFor, goalkeeper,
    })
    : []
  const it = pages.it?.length
    ? pageRows({
      halves, career, spells: pages.it,
      resolve: (s) => resolveSpellTarget(s, targetCtx, ctx.keyIt),
      rowsFor: ctx.rowsFor, goalkeeper,
    })
    : []
  const merged = mergeSources({ career, born }, game, en, it, ctx.clubNamesOf)
  return { rows: merged.rows, conflicts: merged.conflicts }
}

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function seededSample<T>(arr: T[], n: number, seed = 12345): T[] {
  if (n >= arr.length) return arr.slice()
  const a = arr.slice(), rnd = mulberry32(seed)
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(rnd() * (a.length - i))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a.slice(0, n)
}

if (mode === 'measure') {
  const almanac = readAlmanac()
  const tmIds = readJson<Record<string, string>>(tmIdsFile, {})
  const gapTitles = readJson<Titles>(titlesFile, {})
  let players = 0, seasons = 0, withId = 0, withGames = 0, withPages = 0
  for (const [id, doc] of almanac.people) {
    const career = doc.player?.career as CareerRow[] | undefined
    if (!career) continue
    const born = bornYear(doc)
    const halves = missingYears(career, born)
    if (!halves.size) continue
    players++
    seasons += missingCount(career, born)
    const tm = tmIds[id]
    if (tm) {
      withId++
      if (fs.existsSync(path.join(tmCache, `${tm}.json`))) withGames++
    }
    const t = gapTitles[id]
    if ((t?.en && fs.existsSync(pageFile('en', t.en))) || (t?.it && fs.existsSync(pageFile('it', t.it)))) withPages++
  }
  console.log(`players missing seasons: ${players}`)
  console.log(`seasons missing: ${seasons}`)
  console.log(`with a source id: ${withId}`)
  console.log(`with cached games: ${withGames}`)
  console.log(`with cached pages: ${withPages}`)
} else if (mode === 'plan') {
  const almanac = readAlmanac()
  const gapTitles = readJson<Titles>(titlesFile, {})
  const ctx = buildContext(almanac, gapTitles)
  const plan: PlanEntry[] = []
  const conflicts: ConflictEntry[] = []
  let before = 0, after = 0
  const bySource = { games: 0, en: 0, it: 0 }
  let figures = 0, noFigures = 0, clubFile = 0, clubName = 0
  for (const [id, doc] of almanac.people) {
    const career = doc.player?.career as CareerRow[] | undefined
    if (!career) continue
    const born = bornYear(doc)
    const halves = missingYears(career, born)
    if (!halves.size) continue
    before += missingCount(career, born)
    const res = planPlayer(id, doc, ctx)
    const clean = res.rows.map(({ source: _source, ...row }) => row)
    after += missingCount(clean.length ? insertRows(career, clean) : career, born)
    if (res.rows.length) plan.push({ id, rows: res.rows })
    for (const c of res.conflicts) conflicts.push({ id, ...c })
    for (const r of res.rows) {
      bySource[r.source]++
      if (r.apps !== undefined) figures++; else noFigures++
      if (r.club) clubFile++; else if (r.clubName) clubName++
    }
  }
  fs.mkdirSync(openDir, { recursive: true })
  fs.writeFileSync(planFile, JSON.stringify(plan))
  fs.writeFileSync(conflictsFile, JSON.stringify(conflicts))
  const total = bySource.games + bySource.en + bySource.it
  console.log(`rows: ${total} (games ${bySource.games}, en ${bySource.en}, it ${bySource.it}); with figures ${figures}, without ${noFigures}; with club file ${clubFile}, with clubName ${clubName}`)
  console.log(`conflicts: ${conflicts.length}; seasons missing before ${before}, after ${after}`)
} else if (mode === 'calibrate') {
  const almanac = readAlmanac()
  const gapTitles = readJson<Titles>(titlesFile, {})
  const ctx = buildContext(almanac, gapTitles)
  type Candidate = { id: string; doc: Doc; career: CareerRow[]; idx: number; row: CareerRow; h: [number, number] }
  const candidates: Candidate[] = []
  for (const [id, doc] of almanac.people) {
    if (!ctx.gamesById.has(id) && !ctx.cachedPageIds.has(id)) continue
    const career = doc.player?.career as CareerRow[] | undefined
    if (!career?.length) continue
    const halvesByRow = career.map((r) => labelHalves(String(r.season)))
    const count = new Map<number, number>()
    let minHalf = Infinity, maxHalf = -Infinity
    for (const h of halvesByRow) {
      if (!h) continue
      for (const x of h) count.set(x, (count.get(x) ?? 0) + 1)
      if (h[0] < minHalf) minHalf = h[0]
      if (h[1] > maxHalf) maxHalf = h[1]
    }
    const born = bornYear(doc)
    for (let i = 0; i < career.length; i++) {
      const row = career[i], h = halvesByRow[i]
      if (!h || row.apps === undefined) continue
      if ((count.get(h[0]) ?? 0) !== 1 || (count.get(h[1]) ?? 0) !== 1) continue
      if (!(minHalf < h[0] && maxHalf > h[1])) continue
      const y0 = Math.floor(h[0] / 2), y1 = Math.floor(h[1] / 2)
      if ((y0 >= 1914 && y0 <= 1918) || (y0 >= 1939 && y0 <= 1945) || (y1 >= 1914 && y1 <= 1918) || (y1 >= 1939 && y1 <= 1945)) continue
      if (born !== undefined && (y0 < born + 15 || y1 < born + 15)) continue
      candidates.push({ id, doc, career, idx: i, row, h })
    }
  }
  const rawSample = flags.get('sample')
  const sampleN = typeof rawSample === 'string' && Number.isFinite(Number(rawSample)) ? Math.max(0, Math.floor(Number(rawSample))) : 3000
  const sample = seededSample(candidates, sampleN)
  type Stat = { returned: number; sameClub: number; sameLabel: number; fig: number; sameApps: number; within1: number; ok: number; extra: number }
  const stats: Record<'games' | 'en' | 'it', Stat> = {
    games: { returned: 0, sameClub: 0, sameLabel: 0, fig: 0, sameApps: 0, within1: 0, ok: 0, extra: 0 },
    en: { returned: 0, sameClub: 0, sameLabel: 0, fig: 0, sameApps: 0, within1: 0, ok: 0, extra: 0 },
    it: { returned: 0, sameClub: 0, sameLabel: 0, fig: 0, sameApps: 0, within1: 0, ok: 0, extra: 0 },
  }
  const mismatches: string[] = []
  const show = flags.has('show')
  for (const c of sample) {
    const reduced = c.career.filter((_, i) => i !== c.idx)
    const ck = `${c.id}:${c.idx}`
    const trustExcl = trustedExcluding(ctx.trust, ctx.trust.contributions.get(ck) ?? [])
    const sourceVotesExcl = sourceVotesExcluding(ctx.sourceClubs, ctx.sourceClubs.contributions.get(ck) ?? [])
    const res = planPlayer(c.id, c.doc, ctx, { career: reduced, trusted: trustExcl, sourceVotes: sourceVotesExcl })
    for (const source of ['games', 'en', 'it'] as const) {
      const list = res.rows.filter((r) => {
        if (r.source !== source) return false
        const rh = labelHalves(r.season)
        return !!rh && (rh[0] === c.h[0] || rh[0] === c.h[1] || rh[1] === c.h[0] || rh[1] === c.h[1])
      })
      if (!list.length) continue
      const st = stats[source]
      st.returned++
      const flagsSame = list.map((r) => sameTarget({ club: c.row.club, clubName: c.row.clubName }, { club: r.club, clubName: r.clubName }, ctx.clubNamesOf))
      const clubHit = flagsSame.some(Boolean)
      if (clubHit) {
        st.sameClub++
        for (const f of flagsSame) if (!f) st.extra++
      }
      const sameL = list.some((r) => r.season === c.row.season)
      if (sameL) st.sameLabel++
      const preferred = list.find((r, i) => flagsSame[i] && r.season === c.row.season)
        ?? (clubHit ? list[flagsSame.findIndex(Boolean)] : list.find((r) => r.season === c.row.season) ?? list[0])
      let appsOk = true
      if (preferred.apps !== undefined) {
        st.fig++
        if (preferred.apps === c.row.apps) st.sameApps++
        if (c.row.apps !== undefined && Math.abs(preferred.apps - c.row.apps) <= 1) st.within1++
        if (preferred.apps !== c.row.apps) appsOk = false
      }
      const ok = clubHit && sameL && appsOk
      if (ok) st.ok++
      else if (show && mismatches.length < 25) mismatches.push(`${c.id} ${source} removed ${JSON.stringify(c.row)} returned ${JSON.stringify(list)} club=${clubHit} label=${sameL} apps=${appsOk}`)
    }
  }
  for (const source of ['games', 'en', 'it'] as const) {
    const st = stats[source]
    const precision = st.returned ? `${((100 * st.ok) / st.returned).toFixed(1)}%` : 'n/a'
    console.log(`${source}: returned ${st.returned}, same club ${st.sameClub}, same label ${st.sameLabel}, same apps ${st.sameApps}/${st.fig}, within 1 ${st.within1}, extra clubs ${st.extra}, precision ${precision}`)
  }
  console.log(`${sample.length} of ${candidates.length} rows sampled (seed 12345)`)
  if (show) for (const m of mismatches) console.log(`MISMATCH ${m}`)
} else if (mode === 'apply') {
  const almanac = readAlmanac()
  const plan = readJson<PlanEntry[]>(planFile, [])
  const changes: Change[] = []
  let accepted = 0, refused = 0
  for (const entry of plan) {
    const source = almanac.people.get(entry.id)
    if (!source?.player) continue
    const working = structuredClone(source)
    const originalCareer = (working.player.career ?? []) as CareerRow[]
    const sources = working.extensions?.footballReborn?.player?.careerSources
    const active = Array.isArray(sources) && sources.length === originalCareer.length
    const initialHalves = missingYears(originalCareer, bornYear(working))
    let changed = false
    for (const raw of entry.rows ?? []) {
      const { source: _source, ...clean } = raw as SourcedRow & Record<string, unknown>
      const row = clean as GapRow
      if (!fits(row.season, initialHalves)) {
        refused++
        console.log(`REFUSE ${entry.id} ${row.season}: label no longer fits`)
        continue
      }
      const next = insertRows((working.player.career ?? []) as CareerRow[], [row])
      const idx = next.indexOf(row as CareerRow)
      working.player.career = next
      if (active && Array.isArray(working.extensions?.footballReborn?.player?.careerSources)) {
        working.extensions.footballReborn.player.careerSources.splice(idx, 0, row.apps !== undefined ? 'table' : 'period')
      }
      accepted++
      changed = true
    }
    if (changed) changes.push({ kind: 'person', id: entry.id, doc: working })
  }
  console.log(`${accepted} rows accepted, ${refused} refused, ${changes.length} people`)
  if (!flags.has('write')) {
    console.log('Nothing written: rerun with --write to apply.')
    process.exit(0)
  }
  process.exit((await commit(changes)) ? 0 : 1)
} else {
  console.error('Usage: node scripts/career-gaps.ts measure | plan | calibrate [--sample N] [--show] | apply [--write]')
  process.exit(2)
}

