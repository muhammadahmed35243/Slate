import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

// Google Maps Platform, called ONLY from the server, so the key never reaches the browser.
// APIs used: Places API (New), Maps Static API.

const TIMEOUT_MS = 8000;

function key() {
  if (!env.GOOGLE_MAPS_API_KEY) {
    throw new AppError('Maps is not configured', 503, 'SERVICE_UNAVAILABLE');
  }
  return env.GOOGLE_MAPS_API_KEY;
}

async function placesRequest(url, init) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = await res.json().catch(() => ({}));
  if (res.status === 404 || body.error?.status === 'NOT_FOUND') throw AppError.notFound('Place not found');
  if (res.status === 400 && body.error?.status === 'INVALID_ARGUMENT') throw AppError.badRequest('Invalid place id');
  if (!res.ok) {
    console.error('Google Places error:', res.status, body.error?.message);
    throw new AppError('Maps service failed', 502, 'UPSTREAM_ERROR');
  }
  return body;
}

// Address suggestions while the owner types.
// sessionToken (optional) groups autocomplete + details into one billed session.
export async function autocomplete(input, sessionToken) {
  const body = await placesRequest('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key() },
    body: JSON.stringify({ input, ...(sessionToken && { sessionToken }) }),
  });

  return (body.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter(Boolean)
    .map((p) => ({
      place_id: p.placeId,
      description: p.text?.text ?? '',
      main_text: p.structuredFormat?.mainText?.text ?? '',
      secondary_text: p.structuredFormat?.secondaryText?.text ?? '',
    }));
}

// Full address + coordinates for the chosen suggestion.
export async function placeDetails(placeId, sessionToken) {
  const qs = sessionToken ? `?sessionToken=${encodeURIComponent(sessionToken)}` : '';
  const p = await placesRequest(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}${qs}`, {
    headers: {
      'X-Goog-Api-Key': key(),
      'X-Goog-FieldMask': 'id,displayName,formattedAddress,location,nationalPhoneNumber,websiteUri',
    },
  });

  return {
    place_id: p.id,
    name: p.displayName?.text ?? null,
    address: p.formattedAddress ?? null,
    lat: p.location?.latitude ?? null,
    lng: p.location?.longitude ?? null,
    phone: p.nationalPhoneNumber ?? null,
    website_url: p.websiteUri ?? null,
  };
}

// PNG map image with a marker, proxied so the widget never sees the key.
export async function staticMap({ lat, lng, width = 400, height = 200, zoom = 15 }) {
  const params = new URLSearchParams({
    center: `${lat},${lng}`,
    zoom: String(zoom),
    size: `${width}x${height}`,
    scale: '2',
    markers: `color:red|${lat},${lng}`,
    key: key(),
  });
  const res = await fetch(`https://maps.googleapis.com/maps/api/staticmap?${params}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) {
    console.error('Static Maps error:', res.status);
    throw new AppError('Map image failed', 502, 'UPSTREAM_ERROR');
  }
  return { buffer: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') };
}
