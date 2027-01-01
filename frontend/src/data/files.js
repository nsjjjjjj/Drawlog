import { supabase, toApiError } from './client.js';

const LIFETIME = 600;
let cache = new Map();

// Replaced rather than emptied, so a request still in flight cannot add links for the previous user.
export const clearFileCache = () => { cache = new Map(); };

/** Signed links for private files. Paths the caller may not see resolve to null. */
export async function signedUrls(bucket, paths) {
  const links = cache;
  const now = Date.now();
  const wanted = [...new Set(paths.filter(Boolean))];
  const missing = wanted.filter((path) => !(links.get(`${bucket}/${path}`)?.until > now));
  if (missing.length) {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(missing, LIFETIME);
    if (error) throw toApiError(error);
    // Refresh a minute early so a link never expires while the page is using it.
    for (const row of data) {
      if (row.signedUrl) links.set(`${bucket}/${row.path}`, { url: row.signedUrl, until: now + (LIFETIME - 60) * 1000 });
    }
  }
  return Object.fromEntries(wanted.map((path) => [path, links.get(`${bucket}/${path}`)?.url ?? null]));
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
