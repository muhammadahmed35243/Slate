import { createClient } from '@supabase/supabase-js';

// Email links (invite, recovery) arrive as "#access_token=...&type=invite".
// supabase-js clears the hash once it has read it, so remember the type first.
export const emailLink =
  typeof window === 'undefined'
    ? {}
    : Object.fromEntries(
        ['type', 'error_description'].map((k) => [k, new URLSearchParams(window.location.hash.slice(1)).get(k)]),
      );

// Browser client: uses the PUBLISHABLE (anon) key only. Never the secret key.
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);
