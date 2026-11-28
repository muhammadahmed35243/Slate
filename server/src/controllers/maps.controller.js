import * as maps from '../integrations/maps.js';
import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';

// GET /api/maps/autocomplete?q=&sessionToken=
export const autocomplete = async (req, res) => {
  const { q, sessionToken } = req.valid.query;
  res.json(await maps.autocomplete(q, sessionToken));
};

// GET /api/maps/place/:placeId?sessionToken=
export const place = async (req, res) => {
  res.json(await maps.placeDetails(req.valid.params.placeId, req.valid.query.sessionToken));
};

// GET /api/public/:widgetKey/map?w=&h= (no login: used by the embedded widget)
export const widgetMap = async (req, res) => {
  const { data: business, error } = await adminClient
    .from('businesses')
    .select('lat, lng')
    .eq('widget_key', req.valid.params.widgetKey)
    .is('archived_at', null)
    .maybeSingle();
  if (error) throw error;
  if (!business) throw AppError.notFound('Widget not found');
  if (business.lat == null || business.lng == null) throw AppError.notFound('Business has no location');

  const { w, h } = req.valid.query;
  const img = await maps.staticMap({ lat: business.lat, lng: business.lng, width: w, height: h });
  res.set({
    'Content-Type': img.contentType,
    'Cache-Control': 'public, max-age=86400',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  res.send(img.buffer);
};
