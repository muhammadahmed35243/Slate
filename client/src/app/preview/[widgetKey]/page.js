'use client';

import { useEffect, useState } from 'react';
import Script from 'next/script';
import { useParams } from 'next/navigation';
import { publicApi } from '@/lib/publicApi';
import { PageLoader } from '@/components/ui/Spinner';

// Mockup 10: an example business website with the real widget on it, loaded by the same
// script tag the owner pastes into their own site.
export default function PreviewPage() {
  const { widgetKey } = useParams();
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    publicApi(widgetKey, '/config').then(setConfig, (err) => setError(err.message));
  }, [widgetKey]);

  if (error) return <p role="alert" className="p-10 text-center text-sm text-danger">{error}</p>;
  if (!config) return <PageLoader />;
  const { business, assistant } = config;

  return (
    <div className="min-h-dvh bg-panel p-4 md:p-10">
      <div className="mx-auto min-h-[80dvh] max-w-6xl overflow-hidden rounded-2xl bg-paper shadow-2xl">
        <div aria-hidden="true" className="flex items-center gap-2 bg-panel px-4 py-3">
          <span className="size-2.5 rounded-full bg-[#ff5f57]" /><span className="size-2.5 rounded-full bg-[#febc2e]" /><span className="size-2.5 rounded-full bg-[#28c840]" />
          <span className="ml-3 flex-1 rounded-md bg-white px-3 py-1 text-xs text-muted">Example website</span>
        </div>
        <main className="px-6 py-14 md:px-14">
          <h1 className="font-display text-4xl font-semibold">{business.name}</h1>
          {business.category && <p className="mt-2 text-sm text-brand">{business.category}</p>}
          <p className="mt-5 max-w-md text-muted">
            {assistant
              ? `Questions, or ready to book? Chat with ${assistant.name}, our front desk assistant, any time.`
              : 'The chat is offline because this business has no active assistant.'}
          </p>
        </main>
      </div>
      <Script src="/widget.js" data-key={widgetKey} />
    </div>
  );
}
