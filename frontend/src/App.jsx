import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getMe, listGroups, onSession } from '#data';
import Login from './screens/Login.jsx';
import Lobby from './screens/Lobby.jsx';
import Room from './screens/Room.jsx';
import NotificationModal from './components/NotificationModal.jsx';
import ProfileModal from './components/ProfileModal.jsx';
import InstallGuideModal from './components/InstallGuideModal.jsx';
import { ErrorState, LoadingState } from './components/StateView.jsx';
import { INSTALL_GUIDE_DISMISSED_KEY, inviteFromUrl, isStandaloneMode } from './utils.js';

function parseLocation(loc = window.location) {
  const path = loc.pathname || '/';
  const params = new URLSearchParams(loc.search);
  const dateParam = params.get('date');

  const inviteMatch = path.match(/^\/invite\/([^/]+)/);
  if (inviteMatch) {
    return { screen: 'lobby', inviteCode: decodeURIComponent(inviteMatch[1]).toUpperCase() };
  }

  const groupMatch = path.match(/^\/groups\/(\d+)(?:\/(chat|vote|draw|viewer)(?:\/(\d+))?)?\/?$/);
  if (groupMatch) {
    const groupId = Number(groupMatch[1]);
    const sub = groupMatch[2] || 'room';
    const viewerId = groupMatch[3] ? Number(groupMatch[3]) : null;
    return {
      screen: sub === 'draw' ? 'studio' : sub,
      groupId,
      drawingId: viewerId,
      date: dateParam || null,
    };
  }

  return { screen: 'lobby', inviteCode: params.get('invite')?.toUpperCase() || '' };
}

function buildUrl(route) {
  const params = new URLSearchParams(window.location.search);
  params.delete('invite');
  if (route.date) params.set('date', route.date);
  else params.delete('date');

  let path = '/';
  if (route.groupId) {
    if (route.screen === 'chat') path = `/groups/${route.groupId}/chat`;
    else if (route.screen === 'vote') path = `/groups/${route.groupId}/vote`;
    else if (route.screen === 'studio') path = `/groups/${route.groupId}/draw`;
    else if (route.screen === 'viewer' && route.drawingId) path = `/groups/${route.groupId}/viewer/${route.drawingId}`;
    else path = `/groups/${route.groupId}`;
  }

  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export default function App() {
  const [sessionReady, setSessionReady] = useState(false);
  const [userId, setUserId] = useState(null);

  const [me, setMe] = useState(null);
  const [meLoading, setMeLoading] = useState(false);
  const [meError, setMeError] = useState('');

  const [groups, setGroups] = useState([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsError, setGroupsError] = useState('');

  const [route, setRoute] = useState(() => parseLocation());
  const [pendingInviteCode, setPendingInviteCode] = useState(() => inviteFromUrl());

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [autoInstallShown, setAutoInstallShown] = useState(false);
  const [standaloneMode, setStandaloneMode] = useState(() => isStandaloneMode());
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null);

  const meReqRef = useRef(0);
  const groupsReqRef = useRef(0);

  // Drop stale service worker caches from legacy builds
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => regs.forEach((reg) => reg.unregister()))
        .catch(() => {});
    }
  }, []);

  // Track standalone PWA mode & beforeinstallprompt
  useEffect(() => {
    const updateStandalone = () => setStandaloneMode(isStandaloneMode());
    const media = window.matchMedia?.('(display-mode: standalone)');
    updateStandalone();
    media?.addEventListener?.('change', updateStandalone);
    const onPrompt = (event) => {
      event.preventDefault();
      setDeferredInstallPrompt(event);
    };
    const onInstalled = () => {
      setDeferredInstallPrompt(null);
      setInstallGuideOpen(false);
      setStandaloneMode(isStandaloneMode());
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      media?.removeEventListener?.('change', updateStandalone);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Browser back / forward
  useEffect(() => {
    const onPopState = () => {
      const next = parseLocation();
      setRoute(next);
      if (next.inviteCode) setPendingInviteCode(next.inviteCode);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Subscribe to auth session
  useEffect(() => {
    return onSession((nextUserId) => {
      setUserId(nextUserId);
      setSessionReady(true);
      if (!nextUserId) {
        setMe(null);
        setGroups([]);
        setMeError('');
        setGroupsError('');
        setNotificationsOpen(false);
        setProfileOpen(false);
        setInstallGuideOpen(false);
        setAutoInstallShown(false);
      }
    });
  }, []);

  const navigate = useCallback((nextRoute, { replace = false } = {}) => {
    const targetUrl = buildUrl(nextRoute);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (targetUrl !== currentUrl) {
      if (replace) window.history.replaceState(nextRoute, '', targetUrl);
      else window.history.pushState(nextRoute, '', targetUrl);
    }
    setRoute(nextRoute);
  }, []);

  const loadMe = useCallback(async () => {
    if (!userId) return;
    const reqId = ++meReqRef.current;
    setMeLoading(true);
    setMeError('');
    try {
      const nextMe = await getMe();
      if (meReqRef.current !== reqId) return;
      setMe(nextMe);
    } catch (err) {
      if (meReqRef.current !== reqId) return;
      setMeError(err.message || '내 정보를 불러오지 못했어요.');
    } finally {
      if (meReqRef.current === reqId) setMeLoading(false);
    }
  }, [userId]);

  const loadGroups = useCallback(async () => {
    if (!userId) return;
    const reqId = ++groupsReqRef.current;
    setGroupsLoading(true);
    setGroupsError('');
    try {
      const nextGroups = await listGroups();
      if (groupsReqRef.current !== reqId) return;
      setGroups(nextGroups || []);
    } catch (err) {
      if (groupsReqRef.current !== reqId) return;
      setGroupsError(err.message || '그룹 목록을 불러오지 못했어요.');
    } finally {
      if (groupsReqRef.current === reqId) setGroupsLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    loadMe();
    loadGroups();
  }, [userId, loadMe, loadGroups]);

  // If user arrives via /invite/{code} and signs in, ensure lobby route stays active until consumed
  useEffect(() => {
    if (userId && pendingInviteCode && route.screen !== 'lobby') {
      navigate({ screen: 'lobby' }, { replace: true });
    }
  }, [userId, pendingInviteCode, route.screen, navigate]);

  // Auto-show install guide once when appropriate (never on login or invite modal)
  useEffect(() => {
    if (!userId || !me || standaloneMode || autoInstallShown || pendingInviteCode) return undefined;
    if (localStorage.getItem(INSTALL_GUIDE_DISMISSED_KEY) === 'true') return undefined;
    // Skip auto-popup in mock automated test URLs so flows aren't blocked unexpectedly
    const qs = new URLSearchParams(window.location.search);
    if (qs.has('as') || qs.has('fail')) return undefined;
    const timer = setTimeout(() => {
      setAutoInstallShown(true);
      setInstallGuideOpen(true);
    }, 900);
    return () => clearTimeout(timer);
  }, [userId, me, standaloneMode, autoInstallShown, pendingInviteCode]);

  const selectedGroup = useMemo(
    () => groups.find((g) => String(g.id) === String(route.groupId)) || null,
    [groups, route.groupId],
  );

  async function handleInstallPwa() {
    const promptEvent = deferredInstallPrompt;
    if (!promptEvent?.prompt) return;
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch {
      // Browser prompt unavailable
    } finally {
      setDeferredInstallPrompt(null);
      setInstallGuideOpen(false);
    }
  }

  function handleConsumeInvite() {
    setPendingInviteCode('');
    if (window.location.pathname.startsWith('/invite/')) {
      navigate({ screen: 'lobby' }, { replace: true });
    }
  }

  if (!sessionReady) {
    return (
      <main className="screen" style={{ justifyContent: 'center' }}>
        <LoadingState label="Drawlog 시작하는 중…" />
      </main>
    );
  }

  if (!userId) {
    return <Login inviteCode={pendingInviteCode} />;
  }

  if (meError && !me && !meLoading) {
    return (
      <main className="screen" style={{ justifyContent: 'center' }}>
        <ErrorState message={meError} onRetry={() => { loadMe(); loadGroups(); }} />
      </main>
    );
  }

  if (!me) {
    return (
      <main className="screen" style={{ justifyContent: 'center' }}>
        <LoadingState label="내 정보를 불러오는 중…" />
      </main>
    );
  }

  const inGroup = Boolean(route.groupId && route.screen !== 'lobby');

  return (
    <>
      {inGroup ? (
        <Room
          groupId={route.groupId}
          initialGroup={selectedGroup}
          me={me}
          subScreen={route.screen}
          viewerDrawingId={route.drawingId}
          routeDate={route.date}
          onNavigate={navigate}
          onBackToLobby={() => navigate({ screen: 'lobby' })}
          onGroupsChanged={loadGroups}
        />
      ) : (
        <Lobby
          me={me}
          groups={groups}
          loading={groupsLoading}
          error={groupsError}
          pendingInviteCode={pendingInviteCode}
          onRetry={loadGroups}
          onSelectGroup={(groupId) => navigate({ screen: 'room', groupId })}
          onGroupsChanged={loadGroups}
          onOpenNotifications={() => setNotificationsOpen(true)}
          onOpenProfile={() => setProfileOpen(true)}
          onConsumeInvite={handleConsumeInvite}
        />
      )}

      <NotificationModal
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        onUnreadChanged={loadMe}
        onNavigateNotification={(item) => {
          if (!item?.groupId) return;
          if (item.targetType === 'CHAT') {
            navigate({ screen: 'chat', groupId: item.groupId });
          } else {
            navigate({ screen: 'room', groupId: item.groupId });
          }
        }}
      />

      <ProfileModal
        open={profileOpen}
        me={me}
        standaloneMode={standaloneMode}
        onClose={() => setProfileOpen(false)}
        onOpenInstallGuide={() => setInstallGuideOpen(true)}
        onProfileChanged={async () => {
          await Promise.all([loadMe(), loadGroups()]);
        }}
      />

      <InstallGuideModal
        open={installGuideOpen}
        hasPrompt={Boolean(deferredInstallPrompt)}
        onInstall={handleInstallPwa}
        onClose={() => setInstallGuideOpen(false)}
        onDismiss={() => {
          localStorage.setItem(INSTALL_GUIDE_DISMISSED_KEY, 'true');
          setInstallGuideOpen(false);
        }}
      />
    </>
  );
}
