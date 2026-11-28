import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { logActivity } from './activity.service.js';

// "Services" = what the business offers (Teeth Cleaning, Haircut…).
// All queries are pinned to businessId, which loadBusiness already verified.

const FIELDS = 'id, name, description, price, duration_minutes, created_at';

export async function listServices(businessId) {
  const { data, error } = await adminClient
    .from('services')
    .select(FIELDS)
    .eq('business_id', businessId)
    .order('created_at');
  if (error) throw error;
  return data;
}

export async function getService(businessId, serviceId) {
  const { data, error } = await adminClient
    .from('services')
    .select(FIELDS)
    .eq('business_id', businessId)
    .eq('id', serviceId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw AppError.notFound('Service not found');
  return data;
}

export async function createServices(businessId, items, actorId) {
  const { data, error } = await adminClient
    .from('services')
    .insert(items.map((s) => ({ ...s, business_id: businessId })))
    .select(FIELDS);
  if (error) throw error;
  await logActivity(
    businessId,
    actorId,
    'service.created',
    data.length === 1 ? `Service added: ${data[0].name}` : `${data.length} services added`,
  );
  return data;
}

export async function updateService(businessId, serviceId, changes) {
  const { data, error } = await adminClient
    .from('services')
    .update(changes)
    .eq('business_id', businessId)
    .eq('id', serviceId)
    .select(FIELDS)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw AppError.notFound('Service not found');
  return data;
}

// Leads/appointments keep their history: their service_id is set to null (FK on delete set null).
export async function deleteService(businessId, serviceId) {
  const { data, error } = await adminClient
    .from('services')
    .delete()
    .eq('business_id', businessId)
    .eq('id', serviceId)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw AppError.notFound('Service not found');
}
