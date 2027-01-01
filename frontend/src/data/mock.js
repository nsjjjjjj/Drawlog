// In-memory stand-in with the same exports as index.js. Only used by `vite --mode mock` and UI tests.
// URL options: ?as=guest | empty | locked (default) | done, ?fail=<function name>[:<code>] to see error states,
// and ?history for a second page of chat.
export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}
const options = new URLSearchParams(window.location.search);
const scene = options.get('as') ?? 'locked';
let today = '2027-01-10';
const tomorrow = '2027-01-11';
const names = ['성준', '하늘', '민지', '도윤'];
const art = (i) => `data:image/svg+xml,${encodeURIComponent([
  '<rect width="400" height="400" fill="#dcebfa"/><path d="M70 205Q200 70 330 205Z" fill="#f4c542" stroke="#26313f" stroke-width="7"/><path d="M200 130V330" stroke="#26313f" stroke-width="7"/><circle cx="200" cy="265" r="58" fill="#ef9b50" stroke="#26313f" stroke-width="6"/><path d="M155 228l8-42 30 24M245 228l-8-42-30 24" fill="#ef9b50" stroke="#26313f" stroke-width="6"/>',
  '<rect width="400" height="400" fill="#28324a"/><circle cx="290" cy="95" r="42" fill="#f8efc9"/><path d="M0 300Q100 240 200 300T400 290V400H0Z" fill="#3e5f78"/><path d="M150 300q-10-90 50-90t50 90z" fill="#11151f"/><path d="M160 225l6-38 26 24M240 225l-6-38-26 24" fill="#11151f"/>',
  '<rect width="400" height="400" fill="#fff"/><g fill="none" stroke="#333" stroke-width="3" stroke-linecap="round"><path d="M120 300q-20-130 80-140 110 10 84 140z"/><path d="M140 190l4-60 40 34M262 190l-4-60-40 34"/><path d="M175 225q5-8 12 0M222 225q5-8 12 0M196 245q8 10 16 0"/><path d="M60 60l-14 40M120 40l-14 40M300 50l-14 40M350 90l-14 40"/></g>',
][i % 3]).replace(/^/, encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">'))}${encodeURIComponent('</svg>')}`;

let signedIn = scene !== 'guest';
let listeners = [];
let watchers = [];
let sequence = 100;
const me = { id: 'u0', nickname: names[0], avatarPath: null, avatarUrl: null, today, unreadCount: 2 };
const member = (i) => ({ userId: `u${i}`, nickname: i ? names[i] : me.nickname, avatarPath: null, avatarUrl: i ? null : me.avatarUrl, role: i ? 'MEMBER' : 'OWNER', joinedAt: `2026-12-0${i + 1}T00:00:00Z` });
const drawing = (i, date = today) => ({ id: i + 1, userId: `u${i}`, topicId: 1, imagePath: `p${i}`, imageUrl: art(i), revision: 1, shareProcess: i !== 2, strokePath: i === 2 ? null : `s${i}`, submittedAt: `${date}T0${5 + i}:12:00Z`, updatedAt: `${date}T0${5 + i}:12:00Z` });
let mine = scene === 'done' ? drawing(0) : null;
let groups = scene === 'empty' ? [] : [
  { id: 1, name: '그림 친구들', inviteCode: 'DRAW2345', maxMembers: 6, count: 4 },
  { id: 2, name: '대학 동기 그림 모임', inviteCode: 'UNIV2345', maxMembers: 4, count: 2 },
];
let suggestions = [
  { id: 1, userId: 'u1', nickname: '하늘', text: '우주에서 먹는 라면', voteCount: 2 },
  { id: 2, userId: 'u2', nickname: '민지', text: '우리 동네에 나타난 아주 커다란 고양이', voteCount: 1 },
];
let myVote = null;
let messages = [
  { id: 1, userId: 'u1', nickname: '하늘', avatarUrl: null, content: '오늘 주제 마음에 든다', createdAt: `${today}T05:10:00Z`, quote: null, replyTo: null },
  { id: 2, userId: 'u2', nickname: '민지', avatarUrl: null, content: '이거 색 조합 어떻게 한 거야?', createdAt: `${today}T06:30:00Z`, quote: { drawingId: 2, nickname: '하늘', topic: '비 오는 날의 고양이', locked: false, imageUrl: art(1) }, replyTo: null },
  { id: 3, userId: 'u0', nickname: '성준', avatarUrl: null, content: '나도 궁금해. 저녁에 그려서 올릴게!', createdAt: `${today}T06:41:00Z`, quote: null, replyTo: { id: 2, nickname: '민지', content: '이거 색 조합 어떻게 한 거야?' } },
];
const settings = { allEnabled: true, off: new Set() };

const emit = (kind) => setTimeout(() => watchers.forEach((watcher) => watcher(kind)));
// Every call is async and fails on request, like the real thing.
const call = (name, fn) => async (...args) => {
  await new Promise((resolve) => setTimeout(resolve, 60));
  const [failing, code = 'NETWORK'] = (options.get('fail') ?? '').split(':');
  if (failing === name) throw new ApiError('연결에 문제가 있습니다. 잠시 뒤 다시 시도해 주세요.', code);
  return structuredClone(await fn(...args));
};
const view = (group) => ({
  ...group, owner: group.id === 1, members: Array.from({ length: group.count }, (_, i) => member(i)),
  today: { date: today, topic: group.id === 1 ? '비 오는 날의 고양이' : '미래의 내 방', submitted: group.id === 1 && Boolean(mine), submittedCount: group.id === 1 ? 2 + Boolean(mine) : 0, previews: group.id === 1 && mine ? [0, 1, 2].map(art) : [] },
});
const find = (id) => {
  const group = groups.find((item) => item.id === Number(id));
  if (!group) throw new ApiError('그룹 멤버만 접근할 수 있습니다.', 'NOT_GROUP_MEMBER');
  return group;
};
const session = (on) => { signedIn = on; listeners.forEach((listener) => listener(on ? me.id : null)); };

// Lets a test move the server past midnight while a screen is open.
window.mockMidnight = () => { today = tomorrow; emit('all'); };

export function onSession(callback) {
  listeners.push(callback);
  setTimeout(() => callback(signedIn ? me.id : null));
  return () => { listeners = listeners.filter((item) => item !== callback); };
}
export const signIn = call('signIn', ({ password }) => {
  if (password === 'wrong1') throw new ApiError('이메일이나 비밀번호가 맞지 않습니다.', 'WRONG_LOGIN');
  session(true);
});
export const signUp = call('signUp', ({ nickname }) => { me.nickname = nickname; session(true); });
export const signOut = call('signOut', () => session(false));
export const deleteAccount = call('deleteAccount', () => session(false));
export const getMe = call('getMe', () => me);
export const updateNickname = call('updateNickname', (nickname) => { me.nickname = nickname; });
export const removeAvatar = call('removeAvatar', () => { me.avatarUrl = null; });
export const updateAvatar = call('updateAvatar', (_id, file) => { me.avatarUrl = URL.createObjectURL(file); });

export const listGroups = call('listGroups', () => groups.map(view));
export const getGroup = call('getGroup', (id) => view(find(id)));
export const createGroup = call('createGroup', ({ name, maxMembers }) => {
  const group = { id: (sequence += 1), name, maxMembers, inviteCode: 'NEWG2345', count: 1 };
  groups = [...groups, group];
  return view(group);
});
export const joinGroup = call('joinGroup', (code) => {
  if (code.trim().toUpperCase() !== 'JOIN2345') throw new ApiError('초대코드를 찾을 수 없습니다.', 'NOT_FOUND');
  const group = { id: 3, name: '새로 들어온 그룹', maxMembers: 5, inviteCode: 'JOIN2345', count: 3 };
  groups = [...groups.filter((item) => item.id !== 3), group];
  return view(group);
});
export const updateGroup = call('updateGroup', (id, values) => view(Object.assign(find(id), values)));
export const transferOwner = call('transferOwner', () => emit('members'));
export const removeMember = call('removeMember', (id) => { find(id).count -= 1; emit('members'); });
export const leaveGroup = call('leaveGroup', (id) => {
  if (find(id).count > 1) throw new ApiError('방장을 먼저 위임해야 합니다.', 'OWNER_TRANSFER_REQUIRED');
  groups = groups.filter((item) => item.id !== Number(id));
});

export const getFeed = call('getFeed', (id, date) => {
  const isToday = date === today;
  const has = (i) => (isToday ? (i === 0 ? Boolean(mine) : id === 1 && i < 3) : ['2027-01-08', '2027-01-09'].includes(date));
  const locked = isToday && !mine;
  return {
    date, today, submitted: has(0), feedLocked: locked,
    dailyTopic: isToday || has(0) ? { id: isToday ? 1 : 2, date, text: isToday ? '비 오는 날의 고양이' : '가장 좋아하는 간식' } : null,
    members: view(find(id)).members.map((person, i) => ({ ...person, submitted: has(i), drawing: has(i) && !locked ? (i === 0 && isToday ? mine : drawing(i, date)) : null })),
  };
});
export const getFeedDates = call('getFeedDates', () => ['2027-01-08', '2027-01-09', ...(mine ? [today] : [])]);
export const getSuggestions = call('getSuggestions', () => ({ targetDate: tomorrow, myVote, suggestions: suggestions.map((item) => ({ ...item, mine: item.userId === me.id, editable: item.userId === me.id && !item.voteCount })) }));
export const suggestTopic = call('suggestTopic', (_group, _date, text) => {
  if (suggestions.some((item) => item.userId === me.id)) throw new ApiError('이미 해당 날짜에 주제를 제안했습니다.', 'TOPIC_ALREADY_EXISTS');
  suggestions.push({ id: (sequence += 1), userId: me.id, nickname: me.nickname, text, voteCount: 0 });
});
export const updateSuggestion = call('updateSuggestion', (id, text) => { suggestions.find((item) => item.id === id).text = text; });
export const deleteSuggestion = call('deleteSuggestion', (id) => { suggestions = suggestions.filter((item) => item.id !== id); });
export const voteTopic = call('voteTopic', (id) => {
  for (const item of suggestions) item.voteCount += (item.id === id) - (item.id === myVote);
  myVote = id;
});

const saved = new Map();
export const saveDrawing = call('saveDrawing', async ({ image, strokes, shareProcess, revision }) => {
  if (strokes) saved.set('s0', strokes);
  saved.set('p0', image);
  mine = { ...drawing(0), imageUrl: URL.createObjectURL(image), revision: (revision ?? 0) + 1, strokePath: strokes ? 's0' : null, shareProcess: Boolean(shareProcess && strokes) };
  emit('feed');
  return { ...mine, strokesSaved: Boolean(strokes) };
});
export const setShareProcess = call('setShareProcess', (_id, share) => { if (mine) mine.shareProcess = share; emit('feed'); });
async function gzip(value) {
  return new Response(new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('gzip')), { headers: { 'Content-Type': 'application/gzip' } }).blob();
}
export async function downloadStrokes(path) {
  const points = (row) => Array.from({ length: 40 }, (_, i) => [2000 + i * 300, 4000 + row * 2000 + Math.round(Math.sin(i / 4) * 900), 700, i * 16]);
  return saved.get(path) ?? gzip({ format: 'drawlog-commands', version: 1, renderer: 1, side: 1024, base: false,
    ops: ['#2563eb', '#dc2626', '#16a34a', '#14161a'].map((rgb, row) => ({ op: 'stroke', layer: 1, tool: 'pen', rgb, width: 18, opacity: 255, seed: row, points: points(row) })) });
}
export const downloadImage = async (path) => saved.get(path) ?? (await fetch(art(Number(path.slice(1))))).blob();

const older = [1, 2].map((i) => ({ ...messages[0], id: i - 10, content: `지난 대화 ${i}` }));
export const listMessages = call('listMessages', (_group, before = null) => (before ? { messages: older, nextCursor: null } : {
  messages: messages.map((item) => (item.quote && !mine ? { ...item, quote: { ...item.quote, locked: true, imageUrl: null } } : item)), nextCursor: options.has('history') ? 1 : null,
}));
export const sendMessage = call('sendMessage', (_group, { content, drawingId, replyToId }) => {
  const reply = messages.find((item) => item.id === replyToId);
  const message = {
    id: (sequence += 1), userId: me.id, nickname: me.nickname, avatarUrl: me.avatarUrl, content, createdAt: new Date().toISOString(),
    quote: drawingId ? { drawingId, nickname: names[drawingId - 1], topic: '비 오는 날의 고양이', locked: false, imageUrl: art(drawingId - 1) } : null,
    replyTo: reply ? { id: reply.id, nickname: reply.nickname, content: reply.content } : null,
  };
  messages = [...messages, message];
  emit('chat');
  return message;
});
export const deleteMessage = call('deleteMessage', (id) => { messages = messages.filter((item) => item.id !== id); emit('chat'); });
export function watchGroup(_id, onChange) {
  watchers.push(onChange);
  setTimeout(() => onChange('all')); // The real one reports 'all' as soon as it connects.
  return () => { watchers = watchers.filter((item) => item !== onChange); };
}

export const listNotifications = call('listNotifications', () => [
  { id: 2, groupId: 1, type: 'CHAT', title: '그림 친구들', message: '민지님의 새 메시지', targetType: 'CHAT', targetId: 2, readAt: me.unreadCount ? null : today, createdAt: `${today}T06:30:00Z` },
  { id: 1, groupId: 1, type: 'DRAWING_REMINDER', title: '오늘 그림을 남겨볼까요?', message: '그림 친구들의 오늘 그림이 아직 비어 있어요.', targetType: 'GROUP', targetId: 1, readAt: me.unreadCount ? null : today, createdAt: `${today}T03:00:00Z` },
]);
export const readNotifications = call('readNotifications', () => { me.unreadCount = 0; });
export const getNotificationSettings = call('getNotificationSettings', () => ({ allEnabled: settings.allEnabled, groups: groups.map((group) => ({ groupId: group.id, groupName: group.name, enabled: !settings.off.has(group.id) })) }));
export const setNotifications = call('setNotifications', (enabled, groupId = null) => {
  if (groupId === null) settings.allEnabled = enabled;
  else settings.off[enabled ? 'delete' : 'add'](groupId);
});
