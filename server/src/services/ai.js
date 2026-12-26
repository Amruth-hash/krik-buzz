import { env } from '../config/env.js';

/**
 * Thin Gemini REST client + a tiny circuit breaker.
 * The API key only ever lives in the server environment. Every call has a timeout, and any
 * failure (no key, 429, 5xx, network, empty answer) throws so callers can use their fallback.
 */

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
let blockedUntil = 0;

export const aiConfigured = () => Boolean(env.geminiKey);
export const aiAvailable = () => aiConfigured() && Date.now() >= blockedUntil;

export async function generateText(prompt, { timeoutMs = 4000, json = false, maxTokens = 256 } = {}) {
  if (!aiAvailable()) throw new Error('AI unavailable');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/${encodeURIComponent(env.geminiModel)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.geminiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
      }),
      signal: controller.signal,
    });
    if (res.status === 429) blockedUntil = Date.now() + 30_000; // back off when rate limited
    else if (res.status >= 500) blockedUntil = Date.now() + 5_000;
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    if (!text) throw new Error('Gemini returned no text');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

export function parseJson(text) {
  const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  return JSON.parse(cleaned);
}

/** Every number in `answer` must also appear in `facts`; stops the model inventing statistics. */
export function numbersGrounded(answer, facts) {
  const allowed = new Set((JSON.stringify(facts).match(/\d+(?:\.\d+)?/g) || []).map((n) => String(Number(n))));
  const used = answer.match(/\d+(?:\.\d+)?/g) || [];
  return used.every((n) => allowed.has(String(Number(n))));
}
