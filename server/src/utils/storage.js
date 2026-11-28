import { adminClient } from '../config/supabase.js';

// Public image buckets in Supabase Storage. Created on first use, so a fresh
// project works without a manual step. Buckets: "avatars" (assistants, users), "logos" (businesses).
const ensured = new Set();
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

async function ensureBucket(bucket) {
  if (ensured.has(bucket)) return;
  const { error } = await adminClient.storage.createBucket(bucket, {
    public: true,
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
