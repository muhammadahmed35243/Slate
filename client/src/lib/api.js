import { supabase } from './supabase';

const API_URL = process.env.NEXT_PUBLIC_API_URL;

// fetch wrapper for the Express API: attaches the Supabase JWT as a Bearer token.
// Pass a FormData body for uploads. Failures throw an Error with .status, .code and .details.
export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;

  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body && !isForm && { 'Content-Type': 'application/json' }),
        ...(session && { Authorization: `Bearer ${session.access_token}` }),
        ...headers,
      },
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error("Can't reach the Slate server. Check your connection and try again.");
    err.code = 'NETWORK';
    throw err;
  }

  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.error?.code;
    err.details = data?.error?.details;
    throw err;
  }
  return data;
}
