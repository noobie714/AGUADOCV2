import { env } from '../config.js';
import { getSetting } from './settings.service.js';

export async function getGeminiApiKey() {
  return getSetting('geminiApiKey', env.geminiApiKey);
}

export async function geminiGenerateJson<T>(opts: {
  system: string;
  prompt: string;
  schemaHint?: string;
}): Promise<{ ok: true; data: T; model: string } | { ok: false; reason: string }> {
  const apiKey = await getGeminiApiKey();
  if (!apiKey) {
    return { ok: false, reason: 'Gemini API key not configured' };
  }

  const model = env.geminiModel || 'gemini-3.8-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const userText = [
    opts.prompt,
    opts.schemaHint
      ? `\nRespond with ONLY valid JSON matching this shape (no markdown):\n${opts.schemaHint}`
      : '\nRespond with ONLY valid JSON (no markdown).',
  ].join('\n');

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: opts.system }] },
        contents: [{ role: 'user', parts: [{ text: userText }] }],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      return { ok: false, reason: `Gemini HTTP ${res.status}: ${text.slice(0, 280)}` };
    }

    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = payload.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!raw.trim()) return { ok: false, reason: 'Empty Gemini response' };

    const cleaned = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '');
    const data = JSON.parse(cleaned) as T;
    return { ok: true, data, model };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Gemini request failed',
    };
  }
}
