import { randomUUID } from 'node:crypto';
import { adminClient } from '../config/supabase.js';

// Public image buckets in Supabase Storage. Created on first use, so a fresh
// project works without a manual step. Buckets: "avatars" (assistants, users), "logos" (businesses).
const ensured = new Set();
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

async function ensureBucket(bucket, isPublic = true) {
  if (ensured.has(bucket)) return;
  const { error } = await adminClient.storage.createBucket(bucket, {
    public: isPublic,
    fileSizeLimit: 2 * 1024 * 1024,
    allowedMimeTypes: Object.keys(EXT),
  });
  if (error && !/already exists/i.test(error.message)) throw error;
  ensured.add(bucket);
}

// Uploads an image and returns its public URL.
// pathPrefix like "assistants/<businessId>/<assistantId>". A timestamp keeps URLs cache-safe.
export async function uploadPublicImage(bucket, pathPrefix, file) {
  await ensureBucket(bucket);
  const path = `${pathPrefix}-${Date.now()}.${EXT[file.mimetype] ?? 'bin'}`;
  const { error } = await adminClient.storage.from(bucket).upload(path, file.buffer, {
    contentType: file.mimetype,
    upsert: false,
  });
  if (error) throw error;
  return { path, url: adminClient.storage.from(bucket).getPublicUrl(path).data.publicUrl };
}

// Best-effort delete of a file we previously uploaded (by its public URL).
export async function removePublicImage(bucket, publicUrl) {
  if (!publicUrl) return;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const i = publicUrl.indexOf(marker);
  if (i === -1) return;
  await adminClient.storage.from(bucket).remove([publicUrl.slice(i + marker.length)]);
}

// ───────────── chat photos: PRIVATE bucket, readable only through short-lived signed URLs ─────────────
const ATTACHMENTS = 'attachments';
const SIGNED_SECONDS = 60 * 60;
const signedCache = new Map(); // path → { url, expires }; chats poll, so don't re-sign every time

// Path: <businessId>/<conversationId>/<uuid>.<ext>
export async function uploadAttachment({ businessId, conversationId }, file) {
  await ensureBucket(ATTACHMENTS, false);
  const path = `${businessId}/${conversationId}/${randomUUID()}.${EXT[file.mimetype]}`;
  const { error } = await adminClient.storage.from(ATTACHMENTS).upload(path, file.buffer, { contentType: file.mimetype });
  if (error) throw error;
  return path;
}

// Swaps each message's internal attachment_path for a temporary attachment_url (null = no photo).
export async function withAttachmentUrls(messages) {
  const now = Date.now();
  for (const [path, { expires }] of signedCache) if (expires <= now) signedCache.delete(path);

  const missing = messages.map((m) => m.attachment_path).filter((p) => p && !signedCache.has(p));
  if (missing.length) {
    const { data, error } = await adminClient.storage.from(ATTACHMENTS).createSignedUrls(missing, SIGNED_SECONDS);
    if (error) console.error('signing chat photos failed:', error.message); // still show the text
    for (const { path, signedUrl } of data ?? []) {
      if (signedUrl) signedCache.set(path, { url: signedUrl, expires: now + (SIGNED_SECONDS / 2) * 1000 });
    }
  }
  return messages.map(({ attachment_path: path, ...m }) => ({ ...m, attachment_url: signedCache.get(path)?.url ?? null }));
}

// Best effort, for a deleted conversation.
export async function removeAttachments(paths) {
  if (!paths.length) return;
  const { error } = await adminClient.storage.from(ATTACHMENTS).remove(paths);
  if (error) console.error('deleting chat photos failed:', error.message);
}
