import { useCallback, useEffect, useState } from 'react';
import { CheckCheck } from 'lucide-react';
import {
  getNotificationSettings,
  listNotifications,
  readNotifications,
  setNotifications,
} from '#data';
import Modal from './Modal.jsx';
import { EmptyState, ErrorState, LoadingState } from './StateView.jsx';
import { formatDateTime } from '../utils.js';

export default function NotificationModal({ open, onClose, onUnreadChanged, onNavigateNotification }) {
  const [items, setItems] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [notifs, nextSettings] = await Promise.all([
        listNotifications(),
        getNotificationSettings(),
      ]);
      setItems(notifs || []);
      setSettings(nextSettings);
    } catch (err) {
      setError(err.message || '알림을 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setActionError('');
      load();
    }
  }, [open, load]);

  async function handleReadAll() {
    setBusy(true);
    setActionError('');
    try {
      await readNotifications();
      await load();
      onUnreadChanged?.();
    } catch (err) {
      setActionError(err.message || '읽음 처리를 하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleAll() {
    if (!settings) return;
    setBusy(true);
    setActionError('');
    try {
      const nextEnabled = !settings.allEnabled;
      await setNotifications(nextEnabled, null);
      setSettings((prev) => (prev ? { ...prev, allEnabled: nextEnabled } : prev));
    } catch (err) {
      setActionError(err.message || '알림 설정을 바꾸지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleGroup(groupId, currentEnabled) {
    setBusy(true);
    setActionError('');
    try {
      const nextEnabled = !currentEnabled;
      await setNotifications(nextEnabled, groupId);
      setSettings((prev) =>
        prev
          ? {
              ...prev,
              groups: prev.groups.map((g) =>
                g.groupId === groupId ? { ...g, enabled: nextEnabled } : g,
              ),
            }
          : prev,
      );
    } catch (err) {
      setActionError(err.message || '그룹 알림 설정을 바꾸지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  const hasUnread = items.some((item) => !item.readAt);

  return (
    <Modal open={open} title="알림" ariaLabel="알림" onClose={onClose}>
      {loading && !settings ? (
        <LoadingState label="알림을 불러오는 중…" />
      ) : error && !settings ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <>
          {actionError && (
            <div className="inline-alert error" role="alert">
              <span>{actionError}</span>
            </div>
          )}

          {settings && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="toggle-row">
                <div className="toggle-row-text">
                  <strong>전체 알림</strong>
                  <span>새 그림과 채팅 알림을 받아요</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(settings.allEnabled)}
                  aria-label="전체 알림 설정"
                  className="switch-btn"
                  disabled={busy}
                  onClick={handleToggleAll}
                >
                  <span className="switch-track">
                    <span className="switch-knob" />
                  </span>
                </button>
              </div>

              {settings.allEnabled && settings.groups?.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 4, borderTop: '1px solid var(--divider)' }}>
                  <span className="notif-section-title">그룹별 알림</span>
                  {settings.groups.map((group) => (
                    <div className="toggle-row" key={group.groupId}>
                      <span style={{ fontSize: 14, fontWeight: 500 }}>{group.groupName}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(group.enabled)}
                        aria-label={`${group.groupName} 알림 설정`}
                        className="switch-btn"
                        disabled={busy}
                        onClick={() => handleToggleGroup(group.groupId, group.enabled)}
                      >
                        <span className="switch-track">
                          <span className="switch-knob" />
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10, borderTop: '1px solid var(--divider)' }}>
            <span className="notif-section-title">최근 알림</span>
            <button
              type="button"
              className="btn-ghost"
              disabled={busy || !hasUnread}
              onClick={handleReadAll}
            >
              <CheckCheck size={16} strokeWidth={1.75} />
              모두 읽음
            </button>
          </div>

          {items.length === 0 ? (
            <EmptyState title="알림이 없어요" description="새 그림이나 메시지가 오면 여기에 표시돼요." />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`notif-item ${item.readAt ? '' : 'unread'}`}
                  onClick={() => {
                    onClose();
                    onNavigateNotification?.(item);
                  }}
                >
                  <strong>{item.title}</strong>
                  <p>{item.message}</p>
                  <time className="num">{formatDateTime(item.createdAt)}</time>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
