'use client';

import { useAction } from '@/lib/useAction';
import { Button } from './Button';
import { Modal } from './Modal';

// onConfirm may throw: the dialog then stays open and the error shows as a toast.
export function ConfirmModal({ open, onClose, title, children, confirmLabel = 'Delete', onConfirm }) {
  const [run, busy] = useAction();
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="text-sm text-muted">{children}</div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant="danger" loading={busy} onClick={async () => { if (await run(onConfirm)) onClose(); }}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}
