'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { useAction } from '@/lib/useAction';
import { fullUrl, hoursError } from '@/lib/hours';
import { formatPrice } from '@/lib/format';
import { useAuth, useToast } from '@/store/hooks';
import { businessSelected } from '@/store/businessSlice';
import {
  assistantEdited, businessEdited, faqDropped, onboardingReset, progressSaved, serviceDropped, stepChanged, websiteImported,
} from '@/store/onboardingSlice';
import {
  useCreateAssistantMutation, useCreateBusinessMutation, useCreateFaqsMutation, useCreateServicesMutation,
  useImportWebsiteMutation, useLinkAssistantMutation,
} from '@/store/slateApi';
import { TONES } from '@/components/assistant/AssistantBuilder';
import { AddressField } from '@/components/business/AddressField';
import { HoursEditor, TimezoneSelect } from '@/components/business/HoursEditor';
import { Logo } from '@/components/layout/Logo';
import { Button } from '@/components/ui/Button';
import { Card, ErrorState } from '@/components/ui/Card';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { PageLoader } from '@/components/ui/Spinner';
import { WEBSITE_KEY } from '@/components/landing/WebsiteStart';

const STEPS = [
  ['Tell us about your business', 'You can change all of this later in Settings.'],
  ['Import your business', 'Paste your existing website and Slate will pull your business details automatically.'],
  ['Location and hours', 'Your assistant uses these to answer questions and offer free appointment times.'],
  ['Set up your assistant', 'Choose how it introduces itself to visitors.'],
];

function FoundList({ title, items, onDrop }) {
  if (!items.length) return null;
  return (
    <div className="mt-4">
      <p className="text-sm text-muted">{title}</p>
      <ul className="mt-1 max-h-52 divide-y divide-line overflow-y-auto text-sm">
        {items.map((text, i) => (
          <li key={`${i}-${text}`} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0 break-words">{text}</span>
            <button type="button" aria-label={`Remove ${text}`} onClick={() => onDrop(i)} className="text-xs font-medium text-muted hover:text-ink">Remove</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function OnboardingPage() {
  const router = useRouter();
  const dispatch = useDispatch();
  const store = useStore();
  const toast = useToast();
  const { status, me, error, refreshMe } = useAuth();
  const { step, business, services, faqs, scanned, assistant } = useSelector((s) => s.onboarding);
  const [importWebsite, { isLoading: scanning }] = useImportWebsiteMutation();
  const [createBusiness] = useCreateBusinessMutation();
  const [createServices] = useCreateServicesMutation();
  const [createFaqs] = useCreateFaqsMutation();
  const [createAssistant] = useCreateAssistantMutation();
  const [linkAssistant] = useLinkAssistantMutation();
  const [run, saving] = useAction();
  const [scanError, setScanError] = useState('');

  useEffect(() => {
    if (status === 'out') router.replace('/login');
  }, [status, router]);

  // Website typed on the landing page before signing up
  useEffect(() => {
    try {
      const url = sessionStorage.getItem(WEBSITE_KEY);
      if (!url) return;
      sessionStorage.removeItem(WEBSITE_KEY);
      dispatch(businessEdited({ website_url: url }));
    } catch { /* storage blocked */ }
  }, [dispatch]);

  useEffect(() => {
    if (!business.timezone) dispatch(businessEdited({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  }, [business.timezone, dispatch]);

  if (status === 'in' && error) return <main className="mx-auto max-w-lg px-6 py-24"><ErrorState error={error} onRetry={refreshMe} /></main>;
  if (!me || !business.timezone) return <PageLoader />;

  const edit = (field) => (e) => dispatch(businessEdited({ [field]: e.target.value }));
  const editAssistant = (field) => (e) => dispatch(assistantEdited({ [field]: e.target.value }));

  async function scan() {
    setScanError('');
    try {
      dispatch(websiteImported(await importWebsite(fullUrl(business.website_url)).unwrap()));
    } catch (err) {
      setScanError(err.message);
    }
  }

  // Each finished part is remembered, so pressing Finish again after an error carries on.
  async function finish() {
    const done = () => store.getState().onboarding.created;
    if (!done().businessId) {
      const filled = Object.entries(business).filter(([, v]) => v !== '' && v !== null);
      const body = Object.fromEntries(filled);
      if (body.website_url) body.website_url = fullUrl(body.website_url);
      dispatch(progressSaved({ businessId: (await createBusiness(body).unwrap()).id }));
    }
    const bid = done().businessId;
    if (services.length && !done().serviceIds) {
      const rows = await createServices({ bid, body: { items: services } }).unwrap();
      dispatch(progressSaved({ serviceIds: rows.map((r) => r.id) }));
    }
    if (faqs.length && !done().faqIds) {
      const rows = await createFaqs({ bid, body: { items: faqs } }).unwrap();
      dispatch(progressSaved({ faqIds: rows.map((r) => r.id) }));
    }
    if (!done().assistantId) {
      const body = { ...assistant, greeting_message: assistant.greeting_message.trim() || null };
      dispatch(progressSaved({ assistantId: (await createAssistant({ bid, body }).unwrap()).id }));
    }
    const { serviceIds = [], faqIds = [], assistantId } = done();
    if (serviceIds.length || faqIds.length) {
      await linkAssistant({ bid, id: assistantId, body: { serviceIds, faqIds } }).unwrap();
    }
    dispatch(businessSelected(bid));
    await refreshMe().unwrap();
    router.replace('/dashboard');
    dispatch(onboardingReset());
  }

  function next(e) {
    e.preventDefault();
    if (step === 3) {
      const problem = hoursError(business.hours);
      if (problem) return toast.error(problem);
    }
    if (step < 4) dispatch(stepChanged(step + 1));
    else run(finish, 'Your front desk is ready');
  }

  const [title, subtitle] = STEPS[step - 1];

  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex items-center justify-between">
        <Logo href="/onboarding" />
        {me.memberships.length > 0 && <Button href="/dashboard" variant="ghost" size="sm">Back to dashboard</Button>}
      </div>
      <div aria-hidden="true" className="mt-7 grid grid-cols-4 gap-2">
        {STEPS.map(([name], i) => (
          <span key={name} className={`h-1 rounded-full ${i + 1 < step ? 'bg-brand' : i + 1 === step ? 'bg-ink' : 'bg-line'}`} />
        ))}
      </div>

      <div className="mt-10 grid items-start gap-10 lg:grid-cols-[1fr_22rem]">
        <form onSubmit={next} className="space-y-5">
          <header>
            <p className="text-sm text-muted">Step {step} of 4</p>
            <h1 className="mt-2 font-display text-3xl font-semibold">{title}</h1>
            <p className="mt-2 max-w-md text-muted">{subtitle}</p>
          </header>

          {step === 1 && (
            <>
              <Input label="Business name" value={business.name} onChange={edit('name')} required minLength={2} maxLength={120} autoComplete="organization" />
              <Input label="Category" value={business.category} onChange={edit('category')} maxLength={60} placeholder="Dental clinic" />
              <Input label="Phone" type="tel" value={business.phone} onChange={edit('phone')} maxLength={30} autoComplete="tel" />
            </>
          )}

          {step === 2 && (
            <>
              <div className="flex items-end gap-2">
                <Input label="Website" className="flex-1" value={business.website_url} onChange={edit('website_url')} placeholder="yourbusiness.com" inputMode="url" autoComplete="url" />
                <Button variant="dark" loading={scanning} disabled={!business.website_url.trim()} onClick={scan}>Fetch details</Button>
              </div>
              {scanning && <p role="status" className="text-sm text-muted">Reading your website. This can take up to a minute.</p>}
              {scanError && (
                <div role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
                  <p>{scanError}</p>
                  <p>You can skip this step and add your details yourself.</p>
                </div>
              )}
              {scanned && (
                <>
                  <Input label="Business name" value={business.name} onChange={edit('name')} required minLength={2} maxLength={120} />
                  <Input label="Category" value={business.category} onChange={edit('category')} maxLength={60} />
                  <Input label="Phone" type="tel" value={business.phone} onChange={edit('phone')} maxLength={30} />
                </>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <AddressField address={business.address} lat={business.lat} onChange={(v) => dispatch(businessEdited(v))} />
              <HoursEditor value={business.hours} onChange={(hours) => dispatch(businessEdited({ hours }))} />
              <TimezoneSelect value={business.timezone} onChange={(timezone) => dispatch(businessEdited({ timezone }))} />
            </>
          )}

          {step === 4 && (
            <>
              <Input label="Assistant name" value={assistant.name} onChange={editAssistant('name')} required minLength={2} maxLength={60} placeholder="Riya" />
              <Select label="Tone" value={assistant.tone} onChange={editAssistant('tone')}>
                {TONES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
              <Textarea label="Greeting message (optional)" value={assistant.greeting_message} onChange={editAssistant('greeting_message')} maxLength={300} placeholder={`Hi! Thanks for visiting ${business.name}. How can I help today?`} />
            </>
          )}

          <div className="flex gap-2 pt-3">
            {step > 1 && <Button variant="outline" disabled={saving} onClick={() => dispatch(stepChanged(step - 1))}>Back</Button>}
            <Button type="submit" loading={saving} disabled={scanning}>{step === 4 ? 'Finish setup' : step === 2 && !scanned ? 'Skip for now' : 'Continue'}</Button>
          </div>
        </form>

        {scanned && (
          <Card>
            <p className="text-sm font-semibold text-brand">Scan complete</p>
            <p className="mt-1 text-sm text-muted">Nothing is saved until you finish. Remove anything that looks wrong.</p>
            <FoundList title="Services found" items={services.map((s) => (s.price == null ? s.name : `${s.name}, ${formatPrice(s.price)}`))} onDrop={(i) => dispatch(serviceDropped(i))} />
            <FoundList title="FAQs found" items={faqs.map((f) => f.question)} onDrop={(i) => dispatch(faqDropped(i))} />
            {!services.length && !faqs.length && <p className="mt-4 text-sm">No services or FAQs found. You can add them from the dashboard.</p>}
          </Card>
        )}
      </div>
    </main>
  );
}
