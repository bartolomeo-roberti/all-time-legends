// Answers a queue of questions about people. For each line, Sonar (perplexity/sonar) gathers web evidence for the line's
// `search` prompt, then a Haiku model (anthropic/claude-haiku-4.5, HAIKU_MODEL overrides) judges that evidence against the
// line's `judge` prompt and returns a JSON object. Each answer is appended to out.jsonl as soon as it is done; keys
// already in out.jsonl are skipped, so a rerun resumes. Failures are not written: they are printed, and the final line
// counts what was done, skipped and failed. Needs OPENROUTER_API_KEY (your own key).
// Usage: node scripts/review.ts <queue.jsonl> <out.jsonl> [--concurrency N]
import fs from 'node:fs'
import { appendJsonl, args, readJsonl, sleep, type Doc } from './lib/almanac.ts'
import { parseJsonObject } from './lib/llm-json.ts'
import { ask, askSonar, requireKey } from './lib/openrouter.ts'

const HAIKU_MODEL = process.env.HAIKU_MODEL || 'anthropic/claude-haiku-4.5'
const DEFAULT_CONCURRENCY = 6

interface QueueLine {
  key: string
  search: string
  judge: string
}

function usage(): void {
  console.error('Usage: node scripts/review.ts <queue.jsonl> <out.jsonl> [--concurrency N]')
}

/** Sonar's answer, retried once, or null when both calls fail. */
async function sonarEvidence(prompt: string): Promise<{ text: string; sources: string[] } | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const got = await askSonar(prompt, process.env.SONAR_MODEL ? { model: process.env.SONAR_MODEL } : {})
    if (got) return got
    if (attempt === 0) await sleep(1500)
  }
  return null
}

/** The Haiku answer as a JSON object, retried once, or null when both calls fail or return no object. */
async function judgeEvidence(prompt: string): Promise<Record<string, unknown> | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const content = await ask(prompt, { model: HAIKU_MODEL, temperature: 0.1, maxTokens: 1500 })
    if (content) {
      const answer = parseJsonObject(content)
      if (answer) return answer
    }
    if (attempt === 0) await sleep(1500)
  }
  return null
}

/** Runs fn over the items with at most n at a time, without a dependency. */
async function pool<T>(items: T[], n: number, fn: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    for (;;) {
      const i = next++
      if (i >= items.length) return
      await fn(items[i], i)
    }
  })
  await Promise.all(workers)
}

async function main(): Promise<number> {
  const { flags, rest } = args()
  if (rest.length < 2) { usage(); return 2 }
  const [queueFile, outFile] = rest
  if (!fs.existsSync(queueFile)) {
    console.error(`Queue not found: ${queueFile}`)
    return 2
  }

  let queue: Doc[]
  let done: Set<string>
  try {
    queue = readJsonl(queueFile)
    done = new Set(readJsonl(outFile).map((row) => String(row.key)))
  } catch (e) {
    console.error(`Could not read the queue or the output: ${String((e as Error)?.message ?? e)}`)
    return 2
  }

  const concurrency = Math.max(1, Number(flags.get('concurrency')) || DEFAULT_CONCURRENCY)
  requireKey()
  console.log(`Reviewing ${queue.length} lines with perplexity/sonar + ${HAIKU_MODEL}, ${concurrency} at a time.`)

  let completed = 0, skipped = 0, failed = 0
  const fail = (why: string): void => {
    failed++
    console.log(`FAILED ${why}`)
  }

  await pool(queue, concurrency, async (raw, i) => {
    const line = raw as Partial<QueueLine>
    if (typeof line.key !== 'string' || !line.key) { fail(`line ${i + 1}: no string "key"`); return }
    const key = line.key
    if (done.has(key)) {
      skipped++
      console.log(`${key}: skipped, already in ${outFile}`)
      return
    }
    if (typeof line.search !== 'string' || !line.search.trim()) { fail(`${key}: no string "search"`); return }
    if (typeof line.judge !== 'string' || !line.judge.trim()) { fail(`${key}: no string "judge"`); return }

    const sonar = await sonarEvidence(line.search)
    if (!sonar) { fail(`${key}: the Sonar call failed twice`); return }

    const answer = await judgeEvidence(`${line.judge}\n\nEvidence:\n${sonar.text}`)
    if (!answer) { fail(`${key}: the Haiku call failed or the answer was not a JSON object, twice`); return }

    try {
      appendJsonl(outFile, { key, answer, sources: sonar.sources, sonarText: sonar.text })
    } catch (e) {
      fail(`${key}: could not append to ${outFile}: ${String((e as Error)?.message ?? e)}`)
      return
    }
    done.add(key)
    completed++
    console.log(`${key}: done`)
  })

  console.log(`${completed} done, ${skipped} skipped, ${failed} failed.`)
  return failed ? 1 : 0
}

process.exit(await main())
