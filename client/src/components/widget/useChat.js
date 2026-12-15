'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { publicApi } from '@/lib/publicApi';

const POLL_MS = 4000;

// Browsers can block storage inside an iframe; the chat then just isn't remembered.
const storage = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not remembered */ } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* nothing stored */ } },
};

const merge = (current, incoming) => {
  const ids = new Set(current.map((m) => m.id));
  const fresh = incoming.filter((m) => !ids.has(m.id));
  return fresh.length ? [...current, ...fresh].sort((a, b) => a.created_at.localeCompare(b.created_at)) : current;
};

// One visitor chat. It starts with the first message, so just opening the widget
// doesn't use up the business's monthly conversations.
export function useChat(widgetKey) {
  const storageKey = `slate.chat.${widgetKey}`;
  const [chat, setChat] = useState(null); // { id, token }
  const [messages, setMessages] = useState([]);
  const [pending, setPending] = useState(null); // { text, hasPhoto } being sent
  const [error, setError] = useState('');
  // Last message time the POLL has seen. Sending doesn't move it: a staff reply could land
  // between the visitor's message and the assistant's answer.
  const cursor = useRef(null);

  useEffect(() => { setChat(storage.get(storageKey)); }, [storageKey]);

  const forget = useCallback(() => {
    storage.remove(storageKey);
    cursor.current = null;
    setChat(null);
    setMessages([]);
    setError('');
  }, [storageKey]);

  const sending = pending !== null;
  useEffect(() => {
    if (!chat || sending) return undefined;
    let stopped = false;
    let timer;
    async function poll() {
      if (!document.hidden) {
        try {
          const after = cursor.current ? `?after=${encodeURIComponent(cursor.current)}` : '';
          const { messages: fresh } = await publicApi(widgetKey, `/conversations/${chat.id}/messages${after}`, { token: chat.token });
          if (stopped) return;
          if (fresh.length) cursor.current = fresh.at(-1).created_at;
          setMessages((m) => merge(m, fresh));
        } catch (err) {
          if (stopped) return;
          if ([401, 403, 404].includes(err.status)) return forget(); // deleted by the business
        }
      }
      timer = setTimeout(poll, POLL_MS);
    }
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [chat, sending, widgetKey, forget]);

  const send = useCallback(async (text, photo) => {
    setError('');
    setPending({ text, hasPhoto: Boolean(photo) });
    try {
      let current = chat;
      if (!current) {
        const started = await publicApi(widgetKey, '/conversations', { body: {} });
        current = { id: started.conversation_id, token: started.visitor_token };
        storage.set(storageKey, current);
        setMessages(started.messages);
        setChat(current);
      }
      let body = { content: text };
      if (photo) {
        body = new FormData();
        body.append('file', photo, 'photo.jpg');
        if (text) body.append('caption', text);
      }
      const { messages: added } = await publicApi(widgetKey, `/conversations/${current.id}/${photo ? 'photos' : 'messages'}`, { body, token: current.token });
      setMessages((m) => merge(m, added));
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setPending(null);
    }
  }, [chat, widgetKey, storageKey]);

  return { chat, messages, pending, error, send, forget };
}
