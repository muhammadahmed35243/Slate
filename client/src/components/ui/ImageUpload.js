'use client';

import { useRef } from 'react';
import { useAction } from '@/lib/useAction';
import { useToast } from '@/store/hooks';
import { Button } from './Button';

const MAX_BYTES = 2 * 1024 * 1024; // same limit as the server

// onUpload receives FormData with the image in "file", as the API expects.
export function ImageUpload({ label, onUpload }) {
  const input = useRef(null);
  const toast = useToast();
  const [run, busy] = useAction();

  async function pick(e) {
    const file = e.target.files[0];
    e.target.value = ''; // so the same file can be picked again
    if (!file) return;
    if (file.size > MAX_BYTES) return toast.error('The image must be 2 MB or smaller');
    const body = new FormData();
    body.append('file', file);
    await run(() => onUpload(body), 'Image updated');
  }

  return (
    <>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={pick} aria-label={label} className="hidden" />
      <Button variant="outline" size="sm" loading={busy} onClick={() => input.current.click()}>{label}</Button>
    </>
  );
}
