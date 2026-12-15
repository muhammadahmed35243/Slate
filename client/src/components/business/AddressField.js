'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/store/hooks';
import { useLazyGetPlaceQuery, useSearchPlacesQuery } from '@/store/slateApi';
import { Input } from '@/components/ui/Field';

// Address with Google Maps suggestions. Choosing one also stores the map position;
// typing by hand clears it, so the map never points at an old address.
export function AddressField({ address, lat, onChange }) {
  const toast = useToast();
  const [term, setTerm] = useState(''); // what to search: set a moment after typing stops
  const [typed, setTyped] = useState('');
  // One token groups the suggestions and the final lookup into one billed session.
  const [token, setToken] = useState(() => crypto.randomUUID());
  const [getPlace] = useLazyGetPlaceQuery();
  const { currentData: places, error } = useSearchPlacesQuery({ q: term, token }, { skip: term.length < 3 });

  useEffect(() => {
    const timer = setTimeout(() => setTerm(typed.trim()), 350);
    return () => clearTimeout(timer);
  }, [typed]);

  async function choose(p) {
    setTyped('');
    setTerm('');
    try {
      const place = await getPlace({ placeId: p.place_id, token }).unwrap();
      onChange({ address: place.address ?? p.description, lat: place.lat, lng: place.lng });
    } catch (err) {
      toast.error(err.message);
    }
    setToken(crypto.randomUUID());
  }

  const open = term.length >= 3 && typed && places?.length > 0;
  let hint = 'Choose a suggestion to show a map in your chat widget';
  if (lat != null) hint = 'Location found. Your chat widget will show a map.';
  else if (error) hint = "Suggestions aren't available right now. You can still type the address.";

  return (
    <div>
      <Input
        label="Address" autoComplete="off" maxLength={300} value={address} hint={hint}
        onChange={(e) => { onChange({ address: e.target.value, lat: null, lng: null }); setTyped(e.target.value); }}
      />
      {open && (
        <ul aria-label="Address suggestions" className="mt-2 overflow-hidden rounded-xl border border-line bg-white shadow-card">
          {places.map((p) => (
            <li key={p.place_id}>
              <button type="button" onClick={() => choose(p)} className="w-full px-4 py-2.5 text-left text-sm hover:bg-panel">
                <span className="font-medium">{p.main_text || p.description}</span>{' '}
                <span className="text-muted">{p.secondary_text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
