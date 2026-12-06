const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];

export async function generateGeminiJson({ apiKey, contents, schema, validate }) {
  const primary = String(process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').replace(/[^a-zA-Z0-9._-]/g, '');
  const models = [...new Set([primary, ...FALLBACK_MODELS])];
  let lastError;

  for (const model of models) {
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents, generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 } }),
        signal: AbortSignal.timeout(20_000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        lastError = Object.assign(new Error('Gemini model request failed.'), { status: response.status, quota: response.status === 429 });
        if (response.status === 404 || response.status === 400 || response.status >= 500 || response.status === 429) continue;
        break;
      }
      const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim();
      if (!text) {
        lastError = new Error('Gemini returned an empty response.');
        continue;
      }
      try {
        const parsed = JSON.parse(text);
        if (validate && !validate(parsed)) {
          lastError = new Error('Gemini returned no usable items.');
          continue;
        }
        return parsed;
      } catch {
        lastError = new Error('Gemini returned invalid JSON.');
      }
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Gemini could not parse the supplied content.');
}
