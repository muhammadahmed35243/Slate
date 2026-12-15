'use client';

import { useEffect, useRef, useState } from 'react';
import { useBusiness } from '@/store/hooks';
import { usePreviewAssistantMutation } from '@/store/slateApi';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';

const bubble = 'w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-4 py-3';

// Talks to the real assistant with the unsaved name, tone and greeting. Nothing is stored.
export function LivePreview({ assistant, draft }) {
  const { business } = useBusiness();
  const [preview, { isLoading }] = usePreviewAssistantMutation();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const log = useRef(null);

  useEffect(() => { log.current.scrollTop = log.current.scrollHeight; }, [messages, isLoading]);

  async function send(e) {
    e.preventDefault();
    const message = text.trim();
    if (!message || isLoading) return;
    setError('');
    setText('');
    const history = messages.slice(-20);
    setMessages([...messages, { role: 'user', content: message }]);
    try {
      const body = {
        message,
        history,
        draft: { name: draft.name.trim(), tone: draft.tone, greeting_message: draft.greeting_message.trim() || null },
      };
      const { reply } = await preview({ bid: business.id, id: assistant.id, body }).unwrap();
      setMessages((m) => [...m, { role: 'assistant', content: reply }]);
    } catch (err) {
      setError(err.message);
      setMessages(messages); // put the question back so it can be sent again
      setText(message);
    }
  }

  return (
    <section aria-label="Live preview" className="flex h-[34rem] flex-col rounded-2xl border border-line/60 bg-white p-5 shadow-card xl:sticky xl:top-8">
      <div className="flex items-center gap-3 border-b border-line pb-4">
        <Avatar name={draft.name} src={assistant.avatar_url} className="size-9 text-xs" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">Live preview</h2>
          <p className="truncate text-xs text-muted">{draft.name || 'Front desk assistant'}</p>
        </div>
        {messages.length > 0 && <Button variant="ghost" size="sm" onClick={() => setMessages([])}>Clear</Button>}
      </div>
      <div ref={log} aria-live="polite" className="flex-1 space-y-3 overflow-y-auto py-4 text-sm">
        <p className={`${bubble} bg-bubble`}>{draft.greeting_message.trim() || `Hi! I'm ${draft.name} from ${business.name}. How can I help you today?`}</p>
        {messages.map((m, i) => (
          <p key={i} className={`${bubble} ${m.role === 'user' ? 'ml-auto bg-ink text-white' : 'bg-bubble'}`}>{m.content}</p>
        ))}
        {isLoading && <p className={`${bubble} animate-pulse bg-bubble text-muted`}>Typing…</p>}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </div>
      <form onSubmit={send} className="flex gap-2">
        <input
          aria-label="Test message"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          placeholder="Ask something"
          className="h-11 min-w-0 flex-1 rounded-xl border border-line px-4 text-sm"
        />
        <Button type="submit" variant="dark" disabled={isLoading || !text.trim()}>Send</Button>
      </form>
    </section>
  );
}
