const API_URL = process.env.NEXT_PUBLIC_API_URL;

export const publicUrl = (widgetKey, path) => `${API_URL}/public/${widgetKey}${path}`;

// Public widget endpoints: no login. `token` proves the visitor owns the conversation.
export async function publicApi(widgetKey, path, { body, token } = {}) {
  const isForm = body instanceof FormData; // the browser sets the multipart header itself
  let res;
  try {
    res = await fetch(publicUrl(widgetKey, path), {
      method: body ? 'POST' : 'GET',
      headers: { ...(body && !isForm && { 'Content-Type': 'application/json' }), ...(token && { 'X-Visitor-Token': token }) },
      body: isForm ? body : body && JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error("You're offline, or the chat can't be reached. Please try again."), { code: 'NETWORK' });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw Object.assign(new Error(data?.error?.message ?? 'Something went wrong. Please try again.'), {
      status: res.status,
      code: data?.error?.code,
    });
  }
  return data;
}
