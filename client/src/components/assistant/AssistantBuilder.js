'use client';

import { useState } from 'react';
import { useAction } from '@/lib/useAction';
import { formatPrice } from '@/lib/format';
import { useBusiness } from '@/store/hooks';
import {
  useDeleteAssistantMutation, useLinkAssistantMutation, useListFaqsQuery, useListServicesQuery,
  useUpdateAssistantMutation, useUploadAvatarMutation,
} from '@/store/slateApi';
import { FaqModal, ServiceModal } from '@/components/knowledge/KnowledgeForms';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { ImageUpload } from '@/components/ui/ImageUpload';
import { LivePreview } from './LivePreview';

export const TONES = [
  ['friendly', 'Warm and friendly'],
  ['professional', 'Professional'],
  ['casual', 'Casual'],
  ['formal', 'Formal'],
];

const toggle = (ids, id) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

// Chips: pressed = the assistant knows about it.
function LinkChips({ label, addLabel, items = [], selected, onToggle, onAdd }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {items.map(({ id, text }) => {
          const on = selected.includes(id);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(id)}
              className={`max-w-full truncate rounded-full border px-3.5 py-1.5 text-sm ${on ? 'border-brand bg-brand-soft font-medium' : 'border-line bg-paper text-muted hover:bg-white'}`}
            >
              {on && <span aria-hidden="true">✓ </span>}{text}
            </button>
          );
        })}
        <button type="button" onClick={onAdd} className="rounded-full border border-dashed border-muted/60 px-3.5 py-1.5 text-sm hover:bg-white">{addLabel}</button>
      </div>
    </fieldset>
  );
}

// Mount with key={assistant.id}: the form state belongs to one assistant.
export function AssistantBuilder({ assistant, onDeleted }) {
  const { business } = useBusiness();
  const bid = business.id;
  const target = { bid, id: assistant.id };
  const { data: faqs } = useListFaqsQuery({ bid });
  const { data: services } = useListServicesQuery({ bid });
  const [updateAssistant] = useUpdateAssistantMutation();
  const [linkAssistant] = useLinkAssistantMutation();
  const [uploadAvatar] = useUploadAvatarMutation();
  const [deleteAssistant] = useDeleteAssistantMutation();
  const [run, busy] = useAction();

  const [draft, setDraft] = useState({
    name: assistant.name,
    tone: assistant.tone,
    greeting_message: assistant.greeting_message ?? '',
    is_active: assistant.is_active,
  });
  const [faqIds, setFaqIds] = useState(assistant.faqs.map((f) => f.id));
  const [serviceIds, setServiceIds] = useState(assistant.services.map((s) => s.id));
  const [modal, setModal] = useState(null); // 'faq' | 'service' | 'delete'
  const set = (field) => (e) => setDraft((d) => ({ ...d, [field]: e.target.value }));

  function save(e) {
    e.preventDefault();
    run(async () => {
      // Skip ids deleted in the meantime: the API rejects unknown ones.
      const existing = (ids, rows) => (rows ? ids.filter((id) => rows.some((r) => r.id === id)) : ids);
      await updateAssistant({ ...target, body: { ...draft, greeting_message: draft.greeting_message.trim() || null } }).unwrap();
      await linkAssistant({ ...target, body: { faqIds: existing(faqIds, faqs), serviceIds: existing(serviceIds, services) } }).unwrap();
    }, 'Assistant saved');
  }

  return (
    <div className="grid items-start gap-8 xl:grid-cols-[1fr_24rem]">
      <form onSubmit={save} className="space-y-6">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={draft.name} src={assistant.avatar_url} className="size-14 text-base" />
          <ImageUpload label="Change photo" onUpload={(body) => uploadAvatar({ ...target, body }).unwrap()} />
          <label className="ml-auto flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-brand" checked={draft.is_active} onChange={(e) => setDraft((d) => ({ ...d, is_active: e.target.checked }))} />
            Active on your website
          </label>
        </div>
        <Input label="Assistant name" value={draft.name} onChange={set('name')} required minLength={2} maxLength={60} />
        <Select label="Tone" value={draft.tone} onChange={set('tone')}>
          {TONES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <Textarea label="Greeting message" value={draft.greeting_message} onChange={set('greeting_message')} maxLength={300} placeholder={`Hi! Thanks for visiting ${business.name}. How can I help today?`} />
        <LinkChips
          label="Linked FAQs" addLabel="Add FAQ" selected={faqIds} onAdd={() => setModal('faq')}
          items={faqs?.map((f) => ({ id: f.id, text: f.question }))} onToggle={(id) => setFaqIds((ids) => toggle(ids, id))}
        />
        <LinkChips
          label="Linked services" addLabel="Add service" selected={serviceIds} onAdd={() => setModal('service')}
          items={services?.map((s) => ({ id: s.id, text: s.price == null ? s.name : `${s.name}, ${formatPrice(s.price)}` }))}
          onToggle={(id) => setServiceIds((ids) => toggle(ids, id))}
        />
        <p className="text-xs text-muted">The preview uses your unsaved name, tone and greeting. Save first to try newly linked FAQs and services.</p>
        <div className="flex gap-2 border-t border-line pt-5">
          <Button type="submit" loading={busy}>Save changes</Button>
          <Button variant="ghost" onClick={() => setModal('delete')}>Delete assistant</Button>
        </div>
      </form>

      <LivePreview assistant={assistant} draft={draft} />

      <FaqModal item={modal === 'faq' ? {} : undefined} onClose={() => setModal(null)} onSaved={(f) => setFaqIds((ids) => [...ids, f.id])} />
      <ServiceModal item={modal === 'service' ? {} : undefined} onClose={() => setModal(null)} onSaved={(s) => setServiceIds((ids) => [...ids, s.id])} />
      <ConfirmModal
        open={modal === 'delete'} onClose={() => setModal(null)} title={`Delete ${assistant.name}?`}
        onConfirm={async () => { await deleteAssistant(target).unwrap(); onDeleted(); }}
      >
        Your chat widget goes offline unless another assistant is active. Past conversations are kept. This can&apos;t be undone.
      </ConfirmModal>
    </div>
  );
}
