import { DAYS } from '@/lib/hours';
import { publicUrl } from '@/lib/publicApi';

const time = (hhmm) => new Date(`1970-01-01T${hhmm}:00Z`).toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });

export function InfoPanel({ widgetKey, business }) {
  const { address, phone, hours = {} } = business;
  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4 text-sm">
      {business.has_map && (
        <a href={`https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: address || business.name })}`} target="_blank" rel="noreferrer" className="block">
          {/* Map picture from our API, so the Google key stays on the server */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={publicUrl(widgetKey, '/map?w=400&h=200')} alt={`Map showing ${business.name}`} width={400} height={200} className="w-full rounded-xl border border-line" />
        </a>
      )}
      {address && <div><h2 className="font-semibold">Address</h2><p className="text-muted">{address}</p></div>}
      {phone && <div><h2 className="font-semibold">Phone</h2><a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="text-brand underline">{phone}</a></div>}
      {Object.values(hours ?? {}).some((r) => r?.length) && (
        <div>
          <h2 className="mb-1 font-semibold">Opening hours</h2>
          <dl className="space-y-1 text-muted">
            {DAYS.map(([day, name]) => (
              <div key={day} className="flex justify-between gap-4">
                <dt>{name}</dt>
                <dd className="text-right">{hours[day]?.length ? hours[day].map(([a, b]) => `${time(a)} to ${time(b)}`).join(', ') : 'Closed'}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
