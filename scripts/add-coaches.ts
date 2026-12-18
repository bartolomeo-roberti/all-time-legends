// Adds many coaches from a staging file (jsonl rows {qid, stature}) the way add-coach.ts adds one: name, birth year, citizenship,
// spells from Wikidata (P6087), item and page as sources. A person already in the almanac without a coach block gets the block
// (nothing else of his record changes). Rows that cannot be read are reported and skipped, never guessed.
// Usage: node scripts/add-coaches.ts <staging.json> [--write]
import fs from 'node:fs'
import { args, commit, countries, newId, qidOf, readAlmanac, MIDPOINTS as STATURES, type Doc, type Change } from './lib/almanac.ts'
import { mainIds, yearFromTime } from './lib/factcheck.ts'
import { enwikiTitle, entities, pageName } from './lib/wikidata.ts'
import { pageUrl } from './lib/wikipedia.ts'

const { flags, rest } = args()
const rows: { qid: string; stature: number; nationality?: string; born?: number; spells?: { team: string; from?: number; to?: number | null }[] }[] = JSON.parse(fs.readFileSync(rest[0] ?? '', 'utf8'))
const almanac = readAlmanac(); const { codeOf } = countries()
const holders = new Map([...almanac.people].map(([id, d]) => [qidOf(d), id] as const))
const all = await entities(rows.map((r) => r.qid), 'claims|labels|sitelinks', 'people')
const changes: Change[] = []; const skipped: string[] = []
const teamQids = new Set<string>()
for (const r of rows) for (const c of all.get(r.qid)?.claims?.P6087 ?? []) { const q = c.mainsnak?.datavalue?.value?.id; if (q) teamQids.add(q) }
const ctry = new Set<string>(); for (const r of rows) for (const q of mainIds(all.get(r.qid) ?? {}, 'P27')) ctry.add(q)
const labels = await entities([...teamQids, ...ctry], 'labels', 'labels')
// The managerial career of a coach's English Wikipedia infobox (managerialyearsN / managerialclubsN), as {from, to, title}.
const API = 'https://en.wikipedia.org/w/api.php'
const UA = process.env.WIKIDATA_UA || 'almanac-research-scripts/1.0 (football almanac research)'
const wapi = async (q: string) => { for (let t = 0; t < 4; t++) { try { const r = await fetch(`${API}?format=json&formatversion=2&${q}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) }); if (r.ok) return (await r.json()) as any } catch {} await new Promise((r) => setTimeout(r, 3000)) } return {} as any }
async function infobox(title: string): Promise<{ from?: number; to?: number; link: string }[]> {
  const t: string = ((await wapi(`action=parse&prop=wikitext&redirects=1&page=${encodeURIComponent(title)}`)).parse?.wikitext ?? '').replace(/&ndash;|&mdash;|—/g, '–')
  const out: { from?: number; to?: number; link: string }[] = []
  const field = (name: string, i: number) => t.match(new RegExp(`\\|\\s*manager[ _]?${name}${i}\\s*=\\s*((?:\\[\\[[^\\]]*\\]\\]|[^|\\n}])*)`, 'i'))?.[1]
  for (let i = 1; i < 60; i++) {
    const club = field('clubs', i); if (club === undefined) break
    const years = field('years', i) ?? ''
    const link = club.match(/\[\[([^\]|#]+)/)?.[1]?.trim(); if (!link) continue
    const m = years.match(/(\d{4})(?:\s*[–-]\s*(\d{4}|present)?)?/); const single = m && !/[–-]/.test(years)
    out.push({ link, ...(m ? { from: Number(m[1]) } : {}), ...(m?.[2] && m[2] !== 'present' ? { to: Number(m[2]) } : single ? { to: Number(m[1]) } : {}) })
  }
  return out
}
const qidOfTitle = async (titles: string[]) => { const m = new Map<string, string>(); if (!titles.length) return m
  const j = await wapi(`action=query&prop=pageprops&ppprop=wikibase_item&redirects=1&titles=${encodeURIComponent(titles.join('|'))}`)
  const redir = new Map<string, string>((j.query?.redirects ?? []).map((x: any) => [x.from, x.to])); const norm = new Map<string, string>((j.query?.normalized ?? []).map((x: any) => [x.from, x.to]))
  const byTitle = new Map<string, string>((j.query?.pages ?? []).map((p: any) => [p.title, p.pageprops?.wikibase_item]))
  for (const t of titles) { const n = redir.get(norm.get(t) ?? t) ?? norm.get(t) ?? t; const q = byTitle.get(n); if (q) m.set(t, q) }
  return m }
const labelOf = (q: string) => labels.get(q)?.labels?.en?.value ?? q
for (const r of rows) {
  const e = all.get(r.qid)
  if (!e || !STATURES.includes(r.stature)) { skipped.push(`${r.qid}: unreadable or stature off the grid`); continue }
  const held = holders.get(r.qid)
  const claims = (e.claims?.P6087 ?? []).filter((c: Doc) => c.rank !== 'deprecated')
  let spells: Doc[] = claims.map((c: Doc) => {
    const q = c.mainsnak?.datavalue?.value?.id as string
    const from = yearFromTime(c.qualifiers?.P580?.[0]?.datavalue?.value?.time), to = yearFromTime(c.qualifiers?.P582?.[0]?.datavalue?.value?.time)
    const club = [...almanac.clubs].find(([, d]) => qidOf(d) === q)?.[0]
    const national = codeOf.get(labelOf(q).replace(/ men's national football team$/, '').toLowerCase())
    return { ...(club ? { team: club } : national && / national football team$/.test(labelOf(q)) ? { team: national } : { teamName: labelOf(q) }), ...(from ? { from } : {}), ...(to ? { to } : {}) }
  }).sort((a: Doc, b: Doc) => (a.from ?? 0) - (b.from ?? 0))
  const wt = enwikiTitle(e)
  if (wt) {
    const ib = await infobox(wt)
    if (ib.length > spells.length) {
      const qm = await qidOfTitle([...new Set(ib.map((x) => x.link))].slice(0, 50))
      const extra = await entities([...qm.values()], 'labels', 'labels'); for (const [q, v] of extra) labels.set(q, v)
      spells.length = 0
      for (const x of ib) {
        const q = qm.get(x.link); const lab = q ? labelOf(q) : x.link
        const club = q ? [...almanac.clubs].find(([, d]) => qidOf(d) === q)?.[0] : undefined
        const national = / national (football )?team$/.test(lab) ? codeOf.get(lab.replace(/ (men's )?national (football )?team$/, '').toLowerCase()) : undefined
        spells.push({ ...(club ? { team: club } : national ? { team: national } : { teamName: lab }), ...(x.from ? { from: x.from } : {}), ...(x.to ? { to: x.to } : {}) } as any)
      }
    }
  }
  // Spells checked by hand against a page (given in the row) replace the ones read from Wikidata and the infobox; a team named like a club or a country of the almanac becomes its id.
  if (r.spells?.length) {
    const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
    const byName = new Map<string, string>(); for (const [id, d] of almanac.clubs) { for (const n of [d.name, d.fullName]) if (typeof n === 'string') byName.set(fold(n), id) }
    spells = r.spells.map((x) => { const k = fold(x.team); const team = byName.get(k) ?? codeOf.get(k.replace(/ national (football )?team$/, ''))
      return { ...(team ? { team } : { teamName: x.team }), ...(x.from ? { from: x.from } : {}), ...(x.to ? { to: x.to } : {}) } })
  }
  // A year the almanac cannot hold (after 2026) or an end before the start is a typo of the page: the row loses that year.
  spells = spells.filter((x: Doc) => !(x.from > 2026)).map((x: Doc) => { const { to, ...rest } = x; return to && to <= 2026 && (!x.from || to >= x.from) ? x : rest })
  const minSpells = Number(flags.get('min-spells') ?? 0)
  if (spells.length < minSpells) { skipped.push(`${r.qid}: ${e.labels?.en?.value ?? ''} has ${spells.length} spells, held back`); continue }
  if (held) {
    const doc = almanac.people.get(held)!
    if (doc.coach && flags.has('replace-spells')) { changes.push({ kind: 'person', id: held, doc: { ...doc, coach: { ...doc.coach, spells } } }); console.log(`~spells ${held}: ${spells.length}`); continue }
    if (doc.coach) { skipped.push(`${r.qid}: ${held} is already a coach`); continue }
    changes.push({ kind: 'person', id: held, doc: { ...doc, coach: { stature: r.stature, spells } } })
    console.log(`+coach block ${held} stature ${r.stature}, ${spells.length} spells`); continue
  }
  const title = enwikiTitle(e); const known = (title ? pageName(title) : e.labels?.en?.value)
  const born = r.born ?? yearFromTime(e.claims?.P569?.[0]?.mainsnak?.datavalue?.value?.time)
  const nationality = r.nationality ?? mainIds(e, 'P27').map((q) => codeOf.get(labelOf(q).toLowerCase())).find(Boolean)
  if (!known || !born || !nationality) { skipped.push(`${r.qid}: ${known ?? 'no name'} missing ${!born ? 'birth year ' : ''}${!nationality ? 'citizenship of the format' : ''}`); continue }
  const id = newId(known, born, (x) => almanac.people.has(x) || changes.some((c) => c.id === x))
  changes.push({ kind: 'person', id, doc: { name: { known }, born: String(born), nationality, coach: { stature: r.stature, spells },
    sources: [{ type: 'wikidata', reference: r.qid }, ...(title ? [{ type: 'wikipedia', reference: pageUrl(title) }] : [])] } })
  console.log(`new people/${id}.json: ${known}, ${born}, ${nationality}, stature ${r.stature}, ${spells.length} spells`)
}
console.log(`\n${changes.length} to write, ${skipped.length} skipped`); for (const s of skipped) console.log('  skipped ' + s)
if (!flags.has('write')) { console.log('Nothing written: rerun with --write.'); process.exit(0) }
process.exit((await commit(changes)) ? 0 : 1)
