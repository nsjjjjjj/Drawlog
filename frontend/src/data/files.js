import { supabase, toApiError } from './client.js';

const LIFETIME = 600;
const cache = new Map();

export const clearFileCache = () => cache.clear();

/** Signed links for private files. Paths the caller may not see resolve to null. */
export async function signedUrls(bucket, paths) {
  const now = Date.now();
  const wanted = [...new Set(paths.filter(Boolean))];
  const missing = wanted.filter((path) => !(cache.get(`${bucket}/${path}`)?.until > now));
  if (missing.length) {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(missing, LIFETIME);
    if (error) throw toApiError(error);
    // Refresh a minute early so a link never expires while the page is using it.
    for (const row of data) {
      if (row.signedUrl) cache.set(`${bucket}/${row.path}`, { url: row.signedUrl, until: now + (LIFETIME - 60) * 1000 });
    }
  }
  return Object.fromEntries(wanted.map((path) => [path, cache.get(`${bucket}/${path}`)?.url ?? null]));
}

export async function upload(bucket, path, blob) {
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: blob.type, cacheControl: '600' });
  if (error) throw toApiError(error);
  return path;
}

export async function download(bucket, path) {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error) throw toApiError(error);
  return data;
}
