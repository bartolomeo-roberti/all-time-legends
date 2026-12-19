// Fetches, for the players whose career text is to be revised, the Wikidata description and the introduction of the
// Wikipedia article (English if the player has one, else the first of it, es, de, fr, pt), and keeps the old career texts
// from the commit before the M-PROSE-5 rewrite. Output is git-ignored staging: scripts/out/open/prose-wiki.json and
// scripts/out/open/prose-old.json.
// Usage: node scripts/prose-wiki.ts [--findings f] [--kind last] [--before 695e0597]
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { OUT, args, readJsonl } from './lib/almanac.ts'

const { flags } = args()
const findings = String(flags.get('findings') ?? path.join(OUT, 'open', 'prose-findings-m3.jsonl'))
const kind = String(flags.get('kind') ?? 'last')
const before = String(flags.get('before') ?? '695e0597')
const wikiFile = path.join(OUT, 'open', 'prose-wiki.json')
const oldFile = path.join(OUT, 'open', 'prose-old.json')
const LANGS = ['en', 'it', 'es', 'de', 'fr', 'pt']
const UA = 'almanac-prose-check/1.0 (football almanac data check)'

const ids = [...new Set(readJsonl(findings).filter((f) => f.kind === kind && f.field === 'careerSummary').map((f) => f.id as string))].sort()
const qid = new Map<string, string>()
for (const id of ids) {
  const doc = JSON.parse(fs.readFileSync(path.join('people', `${id}.json`), 'utf8'))
  const q = (doc.sources ?? []).find((s: { type: string }) => s.type === 'wikidata')?.reference
  if (q) qid.set(id, q)
}
console.log(`${ids.length} players, ${qid.size} with a Wikidata id`)

const old: Record<string, string> = {}
for (const id of ids) {
  try { old[id] = JSON.parse(execFileSync('git', ['show', `${before}:people/${id}.json`], { maxBuffer: 1 << 24 }).toString()).player.careerSummary ?? '' } catch { old[id] = '' }
}
fs.writeFileSync(oldFile, JSON.stringify(old))
console.log(`${Object.values(old).filter(Boolean).length} old texts kept from ${before}`)

const cache: Record<string, { description: string; lang: string; title: string; extract: string }> = fs.existsSync(wikiFile) ? JSON.parse(fs.readFileSync(wikiFile, 'utf8')) : {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let lastCall = 0
/** One request at a time, at least 1.2 s apart; on a 429 wait for Retry-After (else a minute) and try again. */
async function get(url: string): Promise<any> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const wait = lastCall + 1200 - Date.now(); if (wait > 0) await sleep(wait)
    lastCall = Date.now()
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after')); const ms = (Number.isFinite(ra) && ra > 0 ? ra : 60) * 1000
        console.log(`  ${res.status}, waiting ${Math.round(ms / 1000)}s`); await sleep(ms); continue
      }
      if (!res.ok) return null
      return await res.json()
    } catch { await sleep(3000 * (attempt + 1)) }
  }
  return null
}
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

const todo = ids.filter((id) => qid.has(id) && !cache[id])
console.log(`${todo.length} to fetch`)
const titles = new Map<string, { lang: string; title: string }>()
for (const part of chunk(todo, 40)) {
  const q = part.map((id) => qid.get(id)).join('|')
  const j = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${q}&props=descriptions|sitelinks&languages=en&format=json`)
  for (const id of part) {
    const e = j?.entities?.[qid.get(id)!]
    const sl = e?.sitelinks ?? {}
    const lang = LANGS.find((l) => sl[`${l}wiki`])
    cache[id] = { description: e?.descriptions?.en?.value ?? '', lang: lang ?? '', title: lang ? sl[`${lang}wiki`].title : '', extract: '' }
    if (lang) titles.set(id, { lang, title: sl[`${lang}wiki`].title })
  }
  if (titles.size % 200 < 40) console.log(`  ${titles.size} articles found`)
}
console.log(`${titles.size} with an article`)
for (const lang of LANGS) {
  const mine = [...titles].filter(([, t]) => t.lang === lang)
  for (const part of chunk(mine, 20)) {
    const j = await get(`https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&exlimit=20&redirects=1&format=json&titles=${encodeURIComponent(part.map(([, t]) => t.title).join('|'))}`)
    const pages = Object.values(j?.query?.pages ?? {}) as { title: string; extract?: string }[]
    const norm = new Map<string, string>()
    for (const n of j?.query?.normalized ?? []) norm.set(n.from, n.to)
    for (const r of j?.query?.redirects ?? []) norm.set(r.from, r.to)
    for (const [id, t] of part) {
      let name = t.title; for (let k = 0; k < 3 && norm.has(name); k++) name = norm.get(name)!
      const pg = pages.find((p) => p.title === name)
      cache[id].extract = (pg?.extract ?? '').replace(/\s+/g, ' ').trim().slice(0, 2200)
    }
    console.log(`  ${lang}: ${Object.values(cache).filter((c) => c.extract).length} extracts`)
  }
}
fs.writeFileSync(wikiFile, JSON.stringify(cache))
const withExtract = ids.filter((id) => cache[id]?.extract).length, withDesc = ids.filter((id) => cache[id]?.description).length
console.log(`cached: ${withExtract} extracts, ${withDesc} descriptions, ${ids.length - withExtract} without an extract`)
