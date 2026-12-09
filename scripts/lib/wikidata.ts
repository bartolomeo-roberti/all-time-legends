// Wikidata items read through the wbgetentities API, 50 at a time, each kept in scripts/out/cache/wikidata/ so a rerun
// asks only for the items it has not read. A 429 waits as long as the server says.
import fs from 'node:fs'
import path from 'node:path'
import { OUT, sleep } from './almanac.ts'
import type { RawEntity } from './factcheck.ts'

const API = 'https://www.wikidata.org/w/api.php'
/** A generic agent, as Wikimedia asks of automated clients; set WIKIDATA_UA to name your own tool and contact. */
const UA = process.env.WIKIDATA_UA || 'almanac-research-scripts/1.0 (football almanac fact-check)'
const DELAY_MS = Number(process.env.WIKIDATA_DELAY_MS) || 1000

/** The English Wikipedia title of an item, less a bracketed disambiguation: the name its page uses. */
export const enwikiTitle = (e: RawEntity | undefined): string | undefined => e?.sitelinks?.enwiki?.title
export const pageName = (title: string) => title.replace(/\s*\([^)]*\)\s*$/, '')

export async function entities(qids: string[], props: string, subdir: string): Promise<Map<string, RawEntity>> {
  const dir = path.join(OUT, 'cache', 'wikidata', subdir)
  fs.mkdirSync(dir, { recursive: true })
  const out = new Map<string, RawEntity>()
  const missing: string[] = []
  for (const q of [...new Set(qids)]) {
    const file = path.join(dir, `${q}.json`)
    if (fs.existsSync(file)) out.set(q, JSON.parse(fs.readFileSync(file, 'utf8')))
    else missing.push(q)
  }
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50)
    const url = `${API}?action=wbgetentities&ids=${batch.join('|')}&props=${encodeURIComponent(props)}&languages=en${props.includes('sitelinks') ? '&sitefilter=enwiki' : ''}&format=json`
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
        if (res.status === 429) { await sleep((Number(res.headers.get('retry-after')) || 60) * 1000); continue }
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const found = ((await res.json()) as { entities?: Record<string, RawEntity> }).entities ?? {}
        for (const [q, e] of Object.entries(found)) {
          if ((e as { missing?: string }).missing !== undefined) continue
          fs.writeFileSync(path.join(dir, `${q}.json`), JSON.stringify(e))
          out.set(q, e)
        }
        break
      } catch (e) {
        console.error(`  Wikidata batch ${i / 50 + 1}: ${String((e as Error)?.message ?? e)}${attempt < 3 ? ', retrying' : ', skipped'}`)
        await sleep(5000)
      }
    }
    await sleep(DELAY_MS)
  }
  return out
}
