'use client';

import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';

export const WEBSITE_KEY = 'slate.startWebsite';

// Landing hero box (mockup 01). The address waits in this tab's storage through sign up,
// and the setup wizard fills it in on the website step.
export function WebsiteStart() {
  const router = useRouter();
  function start(e) {
    e.preventDefault();
    const url = new FormData(e.currentTarget).get('website').trim();
    try { if (url) sessionStorage.setItem(WEBSITE_KEY, url); } catch { /* storage blocked: they type it again */ }
    router.push('/signup');
  }
  return (
    <form onSubmit={start} className="mt-8 flex max-w-md items-center gap-2 rounded-2xl border border-line bg-white p-1.5 shadow-card">
      <label htmlFor="start-website" className="sr-only">Your website</label>
      <input id="start-website" name="website" inputMode="url" autoComplete="url" placeholder="yourbusiness.com" className="h-11 min-w-0 flex-1 rounded-xl px-4 text-base outline-none sm:text-sm" />
      <Button type="submit">Build my assistant</Button>
    </form>
  );
}
