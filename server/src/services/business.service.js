import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { listMemberships } from './me.service.js';
import { logActivity } from './activity.service.js';
import { uploadPublicImage, removePublicImage } from '../utils/storage.js';

// Every function below runs AFTER auth + loadBusiness + requireRole have
// confirmed access, and every query is pinned to that businessId.
// (When 002_rls.sql lands these can switch to req.db for a second layer.)

export async function createBusiness(ownerId, data) {
  const { data: business, error } = await adminClient.rpc('create_business', {
    p_owner: ownerId,
    p_data: data,
  });
  if (error) throw error;
  return business;
}

export const listBusinesses = (userId) => listMemberships(userId);

export async function getBusiness(businessId) {
  const { data, error } = await adminClient
    .from('businesses')
    .select('*, subscription:subscriptions(plan_name, status, renewed_at)')
    .eq('id', businessId)
    .is('archived_at', null)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw AppError.notFound('Business not found');
  return data;
}

export async function updateBusiness(businessId, changes, actorId) {
  const { data, error } = await adminClient
    .from('businesses')
    .update(changes)
    .eq('id', businessId)
    .is('archived_at', null)
    .select()
    .maybeSingle();
  if (error) throw error;
  if (!data) throw AppError.notFound('Business not found');

  await logActivity(businessId, actorId, 'business.updated', `Business profile updated (${Object.keys(changes).join(', ')})`);
  return data;
}

// Stores the new logo, points the business at it, then removes the old file.
export async function setLogo(businessId, file, actorId) {
  const current = await getBusiness(businessId);
  const { url } = await uploadPublicImage('logos', `businesses/${businessId}/logo`, file);
  const updated = await updateBusiness(businessId, { logo_url: url }, actorId);
  await removePublicImage('logos', current.logo_url).catch(() => {});
  return updated;
}

export async function removeLogo(businessId, actorId) {
  const current = await getBusiness(businessId);
  if (!current.logo_url) return;
  await updateBusiness(businessId, { logo_url: null }, actorId);
  await removePublicImage('logos', current.logo_url).catch(() => {});
}

// Soft delete (archive). Data is kept and the widget stops working.
export async function archiveBusiness(businessId) {
  const { data, error } = await adminClient
    .from('businesses')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', businessId)
    .is('archived_at', null)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw AppError.notFound('Business not found');
}
