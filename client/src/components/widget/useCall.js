'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// Voice call in the browser through Vapi. The SDK loads only when someone calls.
// status: idle | connecting | live
export function useCall(voice) {
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const client = useRef(null);

  useEffect(() => () => { client.current?.stop(); }, []);

  const start = useCallback(async () => {
    setError('');
    setStatus('connecting');
    const fail = () => {
      setStatus('idle');
      setError("The call couldn't connect. Check that your browser allows the microphone, then try again.");
    };
    try {
      if (!client.current) {
        const { default: Vapi } = await import('@vapi-ai/web');
        client.current = new Vapi(voice.public_key);
        client.current.on('call-start', () => setStatus('live'));
        client.current.on('call-end', () => setStatus('idle'));
        client.current.on('error', (err) => {
          console.error('Slate call:', err);
          client.current.stop();
          fail();
        });
      }
      if (!(await client.current.start(voice.assistant_id))) fail();
    } catch (err) {
      console.error('Slate call:', err);
      fail();
    }
  }, [voice]);

  const stop = useCallback(() => { client.current?.stop(); setStatus('idle'); }, []);
  return { status, error, start, stop };
}
