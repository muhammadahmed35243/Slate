import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

// OpenAI Chat Completions, called ONLY from the server.
// Returns the assistant message (text and/or tool_calls) plus timing for NFR-1 (< 3 s replies).

const TIMEOUT_MS = 15000;
const URL = 'https://api.openai.com/v1/chat/completions';

export async function chatCompletion({ messages, tools, toolChoice = 'auto', temperature = 0.4, maxTokens = 300 }) {
  if (!env.OPENAI_API_KEY) {
    throw new AppError('AI replies are not configured', 503, 'SERVICE_UNAVAILABLE');
  }

  const started = Date.now();
  let res;
  try {
    res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        messages,
        temperature,
        max_tokens: maxTokens,
        ...(tools?.length && { tools, tool_choice: toolChoice, parallel_tool_calls: false }),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err.name === 'TimeoutError') throw new AppError('The assistant took too long to reply', 504, 'UPSTREAM_TIMEOUT');
    throw new AppError('The assistant is unavailable right now', 502, 'UPSTREAM_ERROR');
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('OpenAI error:', res.status, body.error?.message);
    if (res.status === 429) throw new AppError('The assistant is busy, please try again', 503, 'SERVICE_UNAVAILABLE');
    throw new AppError('The assistant is unavailable right now', 502, 'UPSTREAM_ERROR');
  }

  const choice = body.choices?.[0];
  return {
    message: choice?.message ?? { role: 'assistant', content: '' },
    finishReason: choice?.finish_reason,
    usage: body.usage,
    model: body.model,
    ms: Date.now() - started,
  };
}
