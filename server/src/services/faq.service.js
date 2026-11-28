import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { logActivity } from './activity.service.js';

// All queries are pinned to businessId, which loadBusiness already verified.

const FIELDS = 'id, question, answer, created_at, updated_at';

// PostgREST filter syntax uses , ( ) and * so strip them from user search text.
const safeSearch = (s) => s.replace(/[,()*%\\]/g, ' ').trim();

export async function listFaqs(businessId, search) {
  let q = adminClient.from('faqs').select(FIELDS).eq('business_id', businessId).order('created_at');
  const term = search && safeSearch(search);
  if (term) q = q.or(`question.ilike.*${term}*,answer.ilike.*${term}*`);
  const { data, error } = await q;
  if (error) throw error;
  return data;
}

export async function getFaq(businessId, faqId) {
  const { data, error } = await adminClient
    .from('faqs')
    .select(FIELDS)
    .eq('business_id', businessId)
    .eq('id', faqId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw AppError.notFound('FAQ not found');
  return data;
}

export async function createFaqs(businessId, items, actorId) {
  const { data, error } = await adminClient
    .from('faqs')
    .insert(items.map((f) => ({ ...f, business_id: businessId })))
    .select(FIELDS);
  if (error) throw error;
  await logActivity(
    businessId,
    actorId,
    'faq.created',
    data.length === 1 ? `FAQ added: "${data[0].question}"` : `${data.length} FAQs added`,
  );
  return data;
}

export async function updateFaq(businessId, faqId, changes) {
  const { data, error } = await adminClient
    .from('faqs')
    .update(changes)
    .eq('business_id', businessId)
    .eq('id', faqId)
    .select(FIELDS)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw AppError.notFound('FAQ not found');
  return data;
}

export async function deleteFaq(businessId, faqId) {
  const { data, error } = await adminClient
    .from('faqs')
    .delete()
    .eq('business_id', businessId)
    .eq('id', faqId)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw AppError.notFound('FAQ not found');
}
