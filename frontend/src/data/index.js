import { ApiError, rpc, supabase, toApiError } from './client.js';
import { clearFileCache, download, signedUrls, upload } from './files.js';

export { ApiError };
const MAX_STROKE_BYTES = 768 * 1024;

// ---- account ----
async function server(path, { body, token } = {}) {
  let response;
  try {
    response = await fetch(`/api/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    throw new ApiError('인터넷 연결을 확인해 주세요.', 'NETWORK');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(data?.message ?? '잠시 뒤 다시 시도해 주세요.', 'SERVER');
  return data;
}

/** Calls back with the user id, or null when signed out. Returns an unsubscribe function. */
export function onSession(callback) {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    // Supabase holds its auth lock during this event; calling it from inside would deadlock.
    setTimeout(() => callback(session?.user.id ?? null));
  });
  return () => data.subscription.unsubscribe();
}

export async function signIn({ email, password }) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error?.code === 'invalid_credentials') throw new ApiError('이메일이나 비밀번호가 맞지 않습니다.', 'WRONG_LOGIN');
  if (error?.status === 429) throw new ApiError('요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.', 'RATE_LIMIT');
  if (error) throw toApiError(error);
}

export async function signUp({ nickname, email, password }) {
  await server('signup', { body: { nickname, email, password } });
  await signIn({ email, password });
}

export async function signOut() {
  clearFileCache();
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw toApiError(error);
}

export async function deleteAccount() {
  const { data } = await supabase.auth.getSession();
  await server('delete-account', { token: data.session?.access_token });
  await signOut();
}

async function withAvatars(people) {
  const urls = await signedUrls('avatars', people.map((person) => person.avatarPath));
  return people.map((person) => ({ ...person, avatarUrl: urls[person.avatarPath] ?? null }));
}

export const getMe = async () => (await withAvatars([await rpc('get_me')]))[0];
export const updateNickname = (nickname) => rpc('update_nickname', { p_nickname: nickname });
export const removeAvatar = () => rpc('set_avatar', { p_path: null });
export async function updateAvatar(userId, file) {
  const extension = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' }[file.type];
  if (!extension) throw new ApiError('JPG, PNG, WebP 이미지만 쓸 수 있습니다.', 'BAD_REQUEST');
  await rpc('set_avatar', { p_path: await upload('avatars', `${userId}/${crypto.randomUUID()}.${extension}`, file) });
}

// ---- groups ----
async function dressGroups(groups) {
  const [avatars, previews] = await Promise.all([
    signedUrls('avatars', groups.flatMap((group) => group.members.map((member) => member.avatarPath))),
    signedUrls('drawings', groups.flatMap((group) => group.today?.previews ?? [])),
  ]);
  return groups.map((group) => ({
    ...group,
    members: group.members.map((member) => ({ ...member, avatarUrl: avatars[member.avatarPath] ?? null })),
    today: group.today && { ...group.today, previews: group.today.previews.map((path) => previews[path]).filter(Boolean) },
  }));
}
const dressGroup = async (group) => (await dressGroups([group]))[0];

export const listGroups = async () => dressGroups(await rpc('list_groups'));
export const getGroup = async (id) => dressGroup(await rpc('get_group', { p_group: id }));
export const createGroup = async ({ name, maxMembers, initialTopic }) =>
  dressGroup(await rpc('create_group', { p_name: name, p_max_members: maxMembers, p_initial_topic: initialTopic || null }));
export const joinGroup = async (code) => dressGroup(await rpc('join_group', { p_code: code }));
export const updateGroup = async (id, { name, maxMembers }) =>
  dressGroup(await rpc('update_group', { p_group: id, p_name: name, p_max_members: maxMembers }));
export const transferOwner = (id, userId) => rpc('transfer_owner', { p_group: id, p_user: userId });
export const removeMember = (id, userId) => rpc('remove_member', { p_group: id, p_user: userId });
export const leaveGroup = (id) => rpc('leave_group', { p_group: id });

// ---- feed and topics ----
export async function getFeed(groupId, date) {
  const feed = await rpc('get_feed', { p_group: groupId, p_date: date });
  const [avatars, images] = await Promise.all([
    signedUrls('avatars', feed.members.map((member) => member.avatarPath)),
    signedUrls('drawings', feed.members.map((member) => member.drawing?.imagePath)),
  ]);
  return {
    ...feed,
    members: feed.members.map((member) => ({
      ...member,
      avatarUrl: avatars[member.avatarPath] ?? null,
      drawing: member.drawing && { ...member.drawing, imageUrl: images[member.drawing.imagePath] ?? null },
    })),
  };
}
export const getFeedDates = (groupId) => rpc('get_feed_dates', { p_group: groupId });
export const getSuggestions = (groupId) => rpc('list_suggestions', { p_group: groupId });
export const suggestTopic = (groupId, targetDate, text) => rpc('suggest_topic', { p_group: groupId, p_target: targetDate, p_text: text });
export const updateSuggestion = (id, text) => rpc('update_suggestion', { p_id: id, p_text: text });
export const deleteSuggestion = (id) => rpc('delete_suggestion', { p_id: id });
export const voteTopic = (id) => rpc('vote_topic', { p_id: id });

// ---- drawings ----
/**
 * Uploads the files, then attaches them in one step, so a failure leaves the previous drawing untouched.
 * `strokes` is the gzip blob or null. `revision` is null for a first submission.
 */
export async function saveDrawing({ userId, groupId, topicId, image, strokes, shareProcess, revision }) {
  const base = `${groupId}/${userId}/`;
  const extension = image.type === 'image/png' ? 'png' : 'webp';
  const withStrokes = strokes && strokes.size <= MAX_STROKE_BYTES;
  const [imagePath, strokePath] = await Promise.all([
    upload('drawings', `${base}${crypto.randomUUID()}.${extension}`, image),
    withStrokes ? upload('strokes', `${base}${crypto.randomUUID()}.json.gz`, strokes) : null,
  ]);
  const drawing = await rpc('submit_drawing', {
    p_group: groupId,
    p_topic: topicId,
    p_image_path: imagePath,
    p_stroke_path: strokePath,
    p_share_process: Boolean(shareProcess && strokePath),
    p_revision: revision ?? null,
  });
  return { ...drawing, strokesSaved: Boolean(strokePath) };
}
export const setShareProcess = (drawingId, share) => rpc('set_share_process', { p_drawing: drawingId, p_share: share });
export const downloadStrokes = (path) => download('strokes', path);
export const downloadImage = (path) => download('drawings', path);

// ---- chat ----
async function dressMessages(messages) {
  const [avatars, images] = await Promise.all([
    signedUrls('avatars', messages.map((message) => message.avatarPath)),
    signedUrls('drawings', messages.map((message) => message.quote?.imagePath)),
  ]);
  return messages.map((message) => ({
    ...message,
    avatarUrl: avatars[message.avatarPath] ?? null,
    quote: message.quote && { ...message.quote, imageUrl: images[message.quote.imagePath] ?? null },
  }));
}
export async function listMessages(groupId, before = null) {
  const page = await rpc('list_messages', { p_group: groupId, p_before: before });
  return { ...page, messages: await dressMessages(page.messages) };
}
export const sendMessage = async (groupId, { content, drawingId = null, replyToId = null }) =>
  (await dressMessages([await rpc('send_message', { p_group: groupId, p_content: content, p_drawing: drawingId, p_reply_to: replyToId })]))[0];
export const deleteMessage = (id) => rpc('delete_message', { p_id: id });

/**
 * Calls back with 'chat', 'feed' or 'members' when that part of the group changed, and 'all' after any gap.
 * Also refreshes every 30 seconds while visible: a project waking from idle can drop signals even when joined.
 */
export function watchGroup(groupId, onChange) {
  let closed = false;
  let channel;
  let retry;
  let attempts = 0;
  const poll = setInterval(() => {
    if (!document.hidden) onChange('all');
  }, 30000);
  const wake = () => { if (!document.hidden) onChange('all'); };
  document.addEventListener('visibilitychange', wake);

  function connect() {
    if (closed) return;
    const current = supabase.channel(`group:${groupId}`, { config: { private: true } });
    channel = current;
    current.on('broadcast', { event: 'changed' }, ({ payload }) => onChange(payload.kind)).subscribe((status) => {
      if (closed || channel !== current) return;
      if (status === 'SUBSCRIBED') {
        attempts = 0;
        onChange('all');
      } else {
        // An idle project can refuse the first join, so start again with a fresh channel.
        channel = null;
        supabase.removeChannel(current);
        attempts += 1;
        retry = setTimeout(connect, Math.min(3000 * attempts, 30000));
      }
    });
  }
  connect();
  return () => {
    closed = true;
    clearInterval(poll);
    clearTimeout(retry);
    document.removeEventListener('visibilitychange', wake);
    if (channel) supabase.removeChannel(channel);
  };
}

// ---- notifications ----
export const listNotifications = () => rpc('list_notifications');
export const readNotifications = () => rpc('read_notifications');
export const getNotificationSettings = () => rpc('get_notification_settings');
export const setNotifications = (enabled, groupId = null) => rpc('set_notifications', { p_enabled: enabled, p_group: groupId });
