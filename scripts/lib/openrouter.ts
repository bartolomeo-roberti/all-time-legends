// One call to a model through OpenRouter. The key is the author's own, read from OPENROUTER_API_KEY and never written
// anywhere; the model is LLM_MODEL (deepseek/deepseek-chat by default), or the one a script names.
import { parseJsonArray, parseJsonObject } from './llm-json.ts'

export const LLM_MODEL = process.env.LLM_MODEL || 'deepseek/deepseek-chat'
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 90_000

export function requireKey(): void {
  if (!process.env.OPENROUTER_API_KEY) {
    console.error('OPENROUTER_API_KEY is not set: export your own OpenRouter key in this shell first.')
    process.exit(2)
  }
}

/** The model's answer as text, or null when the call fails. */
export async function ask(prompt: string, options: { model?: string; temperature?: number; maxTokens?: number } = {}): Promise<string | null> {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: options.model ?? LLM_MODEL, temperature: options.temperature ?? 0.3, max_tokens: options.maxTokens ?? 4000,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) { console.error(`  OpenRouter ${res.status}`); return null }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
    return data.choices?.[0]?.message?.content ?? null
  } catch (e) {
    console.error(`  call failed: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
    return null
  }
}

/** Sonar's answer text and the URLs it cites, or null when the call fails. */
export async function askSonar(
  prompt: string,
  options: { model?: string; maxTokens?: number } = {},
): Promise<{ text: string; sources: string[] } | null> {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: options.model ?? 'perplexity/sonar', temperature: 0.1, max_tokens: options.maxTokens ?? 1500,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) { console.error(`  OpenRouter ${res.status}`); return null }
    const data = (await res.json()) as {
      choices?: { message?: { content?: unknown; annotations?: { url_citation?: { url?: unknown } }[] } }[]
      citations?: unknown[]
    }
    const text = data?.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim()) return null
    const sources: string[] = []
    const add = (url: unknown) => {
      const u = typeof url === 'string' ? url : (url as { url?: unknown })?.url
      if (typeof u === 'string' && u.trim() && !sources.includes(u)) sources.push(u)
    }
    for (const a of data?.choices?.[0]?.message?.annotations ?? []) add(a?.url_citation?.url)
    for (const c of data?.citations ?? []) add(c)
    return { text, sources }
  } catch (e) {
    console.error(`  Sonar call failed: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
    return null
  }
}

export async function askObject(prompt: string, options?: Parameters<typeof ask>[1]): Promise<Record<string, unknown> | null> {
  const content = await ask(prompt, options)
  return content ? parseJsonObject(content) : null
}

export async function askArray(prompt: string, options?: Parameters<typeof ask>[1]): Promise<unknown[] | null> {
  const content = await ask(prompt, options)
  return content ? parseJsonArray(content) : null
}
