// The store holds only the command document, optional legacy raster and revision.
import { validateDocument } from './document.js';
let connection;
function database() {
  if (!connection)
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open('drawlog-drafts', 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore('drafts').createIndex('user', 'userId');
      request.onerror = () => {
        connection = null;
        reject(request.error);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          connection = null;
        };
        resolve(db);
      };
    });
  return connection;
}
function id({ userId, groupId, topicId }) {
  const key = [userId, groupId, topicId];
  if (!key.every((v) => (typeof v === 'string' ? v.length : Number.isSafeInteger(v))))
    throw new TypeError('Invalid draft key');
  return key;
}
async function transact(mode, action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', mode);
    tx.onabort = () => reject(tx.error ?? new Error('Draft transaction aborted'));
    try {
      const req = action(tx.objectStore('drafts'));
      tx.oncomplete = () => resolve(req?.result);
    } catch (err) {
      tx.abort();
      reject(err);
    }
  });
}
const pending = new Map();
let timer;
let tail = Promise.resolve();
function enqueue(action) {
  const result = tail.then(action, action);
  tail = result;
  const release = () => {
    if (tail === result) tail = Promise.resolve();
  };
  result.then(release, release);
  return result;
}
export function save(key, { document, base, revision }) {
  const ids = id(key);
  const value = structuredClone({ document, revision, ...(document.base ? { base } : {}) });
  const k = JSON.stringify(ids);
  const entry = pending.get(k) ?? { ids, waiters: [] };
  entry.value = value;
  pending.set(k, entry);
  timer ??= setTimeout(() => {
    // Each caller receives the transaction error via its save promise.
    flush().catch((err) => {
      console.error('Draft write failed', err);
    });
  }, 120);
  return new Promise((resolve, reject) => entry.waiters.push({ resolve, reject }));
}
export function flush() {
  clearTimeout(timer);
  timer = null;
  if (!pending.size) return tail;
  const entries = [...pending.values()];
  pending.clear();
  const result = enqueue(async () => {
    // WebKit private contexts may reject Blob values in IndexedDB. Store
    // the bytes and MIME type in one transaction and restore the public Blob.
    for (const { value } of entries) {
      validateDocument(value.document, { local: true });
      if (value.document.base) {
        if (!(value.base instanceof Blob)) throw new TypeError('Missing draft base');
        value.base = { type: value.base.type, bytes: await value.base.arrayBuffer() };
      }
    }
    return transact('readwrite', (store) => {
      for (const { ids, value } of entries) store.put({ userId: ids[0], value }, ids);
    });
  });
  for (const { waiters } of entries)
    for (const { resolve, reject } of waiters) result.then(resolve, reject);
  return result;
}
export async function load(key) {
  await flush();
  const draft = (await transact('readonly', (store) => store.get(id(key))))?.value ?? null;
  if (draft?.base) draft.base = new Blob([draft.base.bytes], { type: draft.base.type });
  return draft;
}
function discard(match) {
  for (const [k, entry] of pending)
    if (match(entry.ids)) {
      pending.delete(k);
      for (const waiter of entry.waiters) waiter.resolve();
    }
}
export function remove(key) {
  const ids = id(key);
  discard((other) => ids.every((n, i) => n === other[i]));
  return enqueue(() => transact('readwrite', (store) => store.delete(ids)));
}
export function clearUser(userId) {
  discard((ids) => ids[0] === userId);
  return enqueue(() =>
    transact('readwrite', (store) => {
      const request = store.index('user').openKeyCursor(IDBKeyRange.only(userId));
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          store.delete(cursor.primaryKey);
          cursor.continue();
        }
      };
    }),
  );
}
