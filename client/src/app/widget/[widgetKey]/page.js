'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { publicApi } from '@/lib/publicApi';
import { BookingPanel } from '@/components/widget/BookingPanel';
import { InfoPanel } from '@/components/widget/InfoPanel';
import { useCall } from '@/components/widget/useCall';
import { useChat } from '@/components/widget/useChat';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { PageLoader } from '@/components/ui/Spinner';

const bubble = 'w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-4 py-3';

function Bubble({ sender, children }) {
  if (sender === 'visitor') return <p className={`${bubble} ml-auto bg-ink text-white`}>{children}</p>;
  return (
    <div>
      {sender === 'staff' && <p className="mb-1 text-xs font-medium text-brand">Team member</p>}
      <p className={`${bubble} bg-bubble`}>{children}</p>
    </div>
  );
}

function ChatPanel({ greeting, chat }) {
  const [text, setText] = useState('');
  const log = useRef(null);
  const { messages, pending, error, send } = chat;

  useEffect(() => { log.current.scrollTop = log.current.scrollHeight; }, [messages, pending, error]);

  async function submit(e) {
    e.preventDefault();
    const content = text.trim();
    if (!content || pending) return;
    setText('');
    if (!(await send(content))) setText(content); // not sent: keep what they typed
  }

  return (
    <>
      <div ref={log} role="log" aria-label="Messages" className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
        {messages.length === 0 && <Bubble sender="assistant">{greeting}</Bubble>}
        {messages.map((m) => <Bubble key={m.id} sender={m.sender}>{m.content}</Bubble>)}
        {pending && <Bubble sender="visitor">{pending}</Bubble>}
        {pending && <p className={`${bubble} animate-pulse bg-bubble text-muted`}>Typing…</p>}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </div>
      <form onSubmit={submit} className="flex gap-2 border-t border-line p-3">
        <input aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="Type a message" autoComplete="off" className="h-11 min-w-0 flex-1 rounded-xl border border-line px-4 text-base sm:text-sm" />
        <Button type="submit" variant="dark" disabled={!text.trim() || Boolean(pending)}>Send</Button>
      </form>
    </>
  );
}

function Widget({ widgetKey, config }) {
  const { business, assistant, online, voice } = config;
  const chat = useChat(widgetKey);
  const call = useCall(voice);
  const [tab, setTab] = useState(online ? 'chat' : 'info');
  const tabs = [
    online && ['chat', 'Chat'],
    online && config.services.length > 0 && ['book', 'Book'],
    ['info', 'Info'],
  ].filter(Boolean);

  return (
    <div className="flex h-dvh flex-col bg-white">
      <header className="flex items-center gap-3 border-b border-line p-4">
        <Avatar name={assistant?.name ?? business.name} src={assistant?.avatar_url ?? business.logo_url} className="size-9 text-xs" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold">{assistant?.name ?? business.name}</h1>
          <p className={`truncate text-xs ${online ? 'text-brand' : 'text-muted'}`}>{online ? 'Online now' : 'Chat is offline'}</p>
        </div>
        {online && voice?.enabled && (
          call.status === 'idle'
            ? <Button variant="outline" size="sm" onClick={call.start}>Call</Button>
            : <Button variant="danger" size="sm" onClick={call.stop}>{call.status === 'live' ? 'End call' : 'Connecting…'}</Button>
        )}
        <button type="button" aria-label="Close chat" onClick={() => window.parent.postMessage('slate:close', '*')} className="size-8 rounded-lg text-xl leading-none hover:bg-panel">×</button>
      </header>
      {call.status === 'live' && <p role="status" className="bg-brand-soft px-4 py-2 text-xs font-medium text-brand">You&apos;re on a call with {assistant.name}. Speak normally.</p>}
      {call.error && <p role="alert" className="bg-danger-soft px-4 py-2 text-xs text-danger">{call.error}</p>}
      {tabs.length > 1 && (
        <nav aria-label="Widget" className="flex gap-1 border-b border-line px-3 py-2">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)} className={`flex-1 rounded-lg py-1.5 text-sm ${tab === id ? 'bg-panel font-semibold' : 'text-muted hover:bg-paper'}`}>{label}</button>
          ))}
        </nav>
      )}
      {tab === 'chat' && <ChatPanel greeting={assistant.greeting} chat={chat} />}
      {tab === 'book' && <BookingPanel widgetKey={widgetKey} config={config} chat={chat.chat} onDone={() => setTab('chat')} />}
      {tab === 'info' && <InfoPanel widgetKey={widgetKey} business={business} />}
      <footer className="flex justify-center gap-3 border-t border-line py-2 text-xs text-muted">
        <a href="/" target="_blank" rel="noreferrer" className="hover:text-ink">Powered by Slate</a>
        {tab === 'chat' && chat.messages.length > 0 && !chat.pending && <button type="button" onClick={chat.forget} className="hover:text-ink">Start new chat</button>}
      </footer>
    </div>
  );
}

export default function WidgetPage() {
  const { widgetKey } = useParams();
  const [config, setConfig] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setError(null);
    publicApi(widgetKey, '/config').then(setConfig, setError);
  }, [widgetKey]);
  useEffect(load, [load]);

  if (error) {
    return (
      <div role="alert" className="p-8 text-center text-sm">
        <p>{error.status === 404 || error.status === 400 ? 'This chat is no longer available.' : error.message}</p>
        <Button variant="outline" size="sm" className="mt-4" onClick={load}>Try again</Button>
      </div>
    );
  }
  if (!config) return <PageLoader />;
  return <Widget widgetKey={widgetKey} config={config} />;
}
