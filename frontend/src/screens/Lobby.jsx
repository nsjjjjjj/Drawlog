import { useEffect, useState } from 'react';
import { Bell, ChevronRight, Lock, Pencil, Plus } from 'lucide-react';
import { createGroup, joinGroup } from '#data';
import Avatar from '../components/Avatar.jsx';
import Modal from '../components/Modal.jsx';
import { ErrorState, LoadingState } from '../components/StateView.jsx';
import { formatShortDate } from '../utils.js';
import '../styles/lobby.css';

const MEMBER_COUNTS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function GroupMosaic({ today }) {
  const previews = today?.previews ?? [];
  const submitted = Boolean(today?.submitted);
  const submittedCount = today?.submittedCount ?? 0;

  if (!submitted && submittedCount > 0) {
    return (
      <div className="mosaic locked-mosaic" aria-hidden="true">
        <Lock size={22} strokeWidth={1.75} />
      </div>
    );
  }

  if (previews.length === 0) {
    return (
      <div className="mosaic locked-mosaic" aria-hidden="true">
        <Pencil size={20} strokeWidth={1.75} />
      </div>
    );
  }

  const cells = [0, 1, 2, 3];
  return (
    <div className="mosaic" aria-hidden="true">
      {cells.map((idx) => (
        <div className={`mosaic-cell ${previews[idx] ? '' : 'empty'}`} key={idx}>
          {previews[idx] && <img src={previews[idx]} alt="" loading="lazy" decoding="async" />}
        </div>
      ))}
    </div>
  );
}

export default function Lobby({
  me,
  groups,
  loading,
  error,
  pendingInviteCode = '',
  onRetry,
  onSelectGroup,
  onGroupsChanged,
  onOpenNotifications,
  onOpenProfile,
  onConsumeInvite,
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [maxMembers, setMaxMembers] = useState(6);
  const [initialTopic, setInitialTopic] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState('');

  const [inviteCode, setInviteCode] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState('');

  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [modalInviteCode, setModalInviteCode] = useState('');
  const [modalJoinError, setModalJoinError] = useState('');

  useEffect(() => {
    if (pendingInviteCode) {
      setModalInviteCode(pendingInviteCode.toUpperCase());
      setModalJoinError('');
      setInviteModalOpen(true);
    }
  }, [pendingInviteCode]);

  async function handleCreate(event) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setCreateError('그룹 이름은 2~80자로 입력해 주세요.');
      return;
    }
    setCreateBusy(true);
    setCreateError('');
    try {
      const created = await createGroup({
        name: trimmed,
        maxMembers,
        initialTopic: initialTopic.trim() || null,
      });
      setName('');
      setInitialTopic('');
      setMaxMembers(6);
      setCreateOpen(false);
      await onGroupsChanged?.();
      onSelectGroup(created.id);
    } catch (err) {
      setCreateError(err.message || '그룹을 만들지 못했어요.');
    } finally {
      setCreateBusy(false);
    }
  }

  async function submitJoin(code, { fromModal = false } = {}) {
    const clean = code.trim().toUpperCase();
    if (clean.length < 4) {
      const msg = '초대 코드 8자리를 입력해 주세요.';
      if (fromModal) setModalJoinError(msg);
      else setJoinError(msg);
      return;
    }
    setJoinBusy(true);
    if (fromModal) setModalJoinError('');
    else setJoinError('');
    try {
      const joined = await joinGroup(clean);
      setInviteCode('');
      setModalInviteCode('');
      setInviteModalOpen(false);
      onConsumeInvite?.();
      await onGroupsChanged?.();
      onSelectGroup(joined.id);
    } catch (err) {
      const msg = err.message || '그룹에 참여하지 못했어요.';
      if (fromModal) setModalJoinError(msg);
      else setJoinError(msg);
    } finally {
      setJoinBusy(false);
    }
  }

  const todoCount = groups.filter((group) => !group.today?.submitted).length;
  const introTitle =
    groups.length === 0
      ? '친구들과 첫 그림방을 열어보세요'
      : todoCount > 0
        ? `오늘 그릴 그림이 ${todoCount}곳에 기다려요`
        : '오늘 그림을 모두 올렸어요';

  return (
    <section className="screen" aria-label="로비">
      <div className="app-shell narrow">
        <header className="lobby-header">
          <span className="wordmark">Drawlog</span>
          <div className="lobby-header-actions">
            <button
              type="button"
              className="btn-subtle"
              onClick={() => {
                setCreateError('');
                setCreateOpen(true);
              }}
            >
              <Plus size={18} strokeWidth={1.75} />
              새 그룹
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={me?.unreadCount ? `알림, 읽지 않은 알림 ${me.unreadCount}개` : '알림'}
              onClick={onOpenNotifications}
            >
              <Bell size={21} strokeWidth={1.75} />
              {me?.unreadCount > 0 && (
                <span className="badge-count num">{me.unreadCount > 99 ? '99+' : me.unreadCount}</span>
              )}
            </button>
            <button type="button" className="icon-btn" aria-label="내 계정" onClick={onOpenProfile}>
              <Avatar name={me?.nickname} url={me?.avatarUrl} seed={me?.id} />
            </button>
          </div>
        </header>

        <main className="lobby-content">
          <div className="lobby-intro">
            {me?.today && <span className="lobby-intro-date num">{formatShortDate(me.today)}</span>}
            <h1>{introTitle}</h1>
            <p>
              {groups.length === 0
                ? '새 그룹을 만들거나 친구에게 받은 8자리 초대 코드로 바로 들어갈 수 있어요.'
                : '오늘 그림을 올리면 같은 방 친구들의 그림이 바로 열려요.'}
            </p>
          </div>

          {loading && groups.length === 0 ? (
            <LoadingState label="그룹을 불러오는 중…" />
          ) : error && groups.length === 0 ? (
            <ErrorState message={error} onRetry={onRetry} />
          ) : (
            <>
              {error && (
                <div className="inline-alert error" role="alert">
                  <span>{error}</span>
                  <button type="button" className="btn-ghost" onClick={onRetry}>
                    다시 시도
                  </button>
                </div>
              )}

              <section className="lobby-section" aria-label="참여 중인 그룹">
                <div className="section-head">
                  <h2>참여 중인 그룹 {groups.length}</h2>
                </div>

                {groups.length === 0 ? (
                  <div className="lobby-empty-card">
                    <strong>아직 참여 중인 그룹이 없어요</strong>
                    <p>친한 친구들과 그룹을 만들어 매일 같은 주제로 한 장씩 그려보세요.</p>
                    <button
                      type="button"
                      className="btn-primary compact"
                      onClick={() => {
                        setCreateError('');
                        setCreateOpen(true);
                      }}
                    >
                      <Plus size={18} strokeWidth={1.75} />
                      새 그룹 만들기
                    </button>
                  </div>
                ) : (
                  <div className="group-list">
                    {groups.map((group) => {
                      const memberCount = group.members?.length ?? 0;
                      const submitted = Boolean(group.today?.submitted);
                      const submittedCount = group.today?.submittedCount ?? 0;
                      return (
                        <button
                          key={group.id}
                          type="button"
                          className="group-row"
                          onClick={() => onSelectGroup(group.id)}
                        >
                          <GroupMosaic today={group.today} />
                          <div className="group-meta">
                            <div className="group-name-line">
                              <span className="group-name">{group.name}</span>
                              <span className="group-members num">{memberCount}명</span>
                            </div>
                            <span className="group-topic">
                              오늘 주제 · {group.today?.topic || '주제 준비 중'}
                            </span>
                            <div className="group-status-line">
                              {submitted ? (
                                <span className="status-pill done num">
                                  {submittedCount}/{memberCount} 제출 완료
                                </span>
                              ) : (
                                <>
                                  <span className="status-pill todo">내 차례</span>
                                  <span className="num">
                                    {submittedCount}/{memberCount} 제출
                                    {submittedCount > 0 ? ' · 올리면 열려요' : ''}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                          <ChevronRight size={18} strokeWidth={1.75} color="var(--text-muted)" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          <div className="lobby-actions-footer">
            <form
              className="invite-strip"
              onSubmit={(event) => {
                event.preventDefault();
                submitJoin(inviteCode);
              }}
            >
              <label htmlFor="lobby-invite-code">초대 코드로 들어가기</label>
              <div className="invite-row">
                <input
                  id="lobby-invite-code"
                  className="text-input num"
                  type="text"
                  value={inviteCode}
                  onChange={(event) => setInviteCode(event.target.value.toUpperCase())}
                  placeholder="친구에게 받은 8자리 코드 입력"
                  maxLength={12}
                  disabled={joinBusy}
                />
                <button type="submit" className="btn-primary compact" disabled={joinBusy}>
                  {joinBusy ? '참여 중…' : '참여'}
                </button>
              </div>
              {joinError && (
                <div className="inline-alert error" role="alert">
                  <span>{joinError}</span>
                </div>
              )}
            </form>

            {groups.length > 0 && groups.length <= 2 && (
              <div className="lobby-create-prompt">
                <div className="lobby-create-prompt-copy">
                  <strong>다른 친구들과도 그려볼까요?</strong>
                  <span>최대 12명까지 함께 매일 그림을 나눌 수 있어요.</span>
                </div>
                <button
                  type="button"
                  className="btn-subtle"
                  onClick={() => {
                    setCreateError('');
                    setCreateOpen(true);
                  }}
                >
                  <Plus size={16} strokeWidth={1.75} />
                  만들기
                </button>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Create Group Modal */}
      <Modal
        open={createOpen}
        title="새 그룹 만들기"
        ariaLabel="새 그룹 만들기"
        onClose={() => setCreateOpen(false)}
        disableClose={createBusy}
      >
        <form className="field" onSubmit={handleCreate} style={{ gap: 16 }}>
          <div className="field">
            <label htmlFor="create-group-name">그룹 이름</label>
            <input
              id="create-group-name"
              className="text-input"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="예: 그림 친구들"
              minLength={2}
              maxLength={80}
              required
              disabled={createBusy}
            />
          </div>

          <div className="field">
            <span className="field-label">최대 인원 ({maxMembers}명)</span>
            <div className="member-count-picker" role="group" aria-label="최대 인원 선택">
              {MEMBER_COUNTS.map((count) => (
                <button
                  key={count}
                  type="button"
                  className={`member-count-btn num ${maxMembers === count ? 'active' : ''}`}
                  aria-pressed={maxMembers === count}
                  disabled={createBusy}
                  onClick={() => setMaxMembers(count)}
                >
                  {count}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="create-group-topic">첫 주제 (선택)</label>
            <input
              id="create-group-topic"
              className="text-input"
              type="text"
              value={initialTopic}
              onChange={(event) => setInitialTopic(event.target.value)}
              placeholder="비워두면 오늘의 주제가 자동으로 정해져요"
              maxLength={120}
              disabled={createBusy}
            />
          </div>

          {createError && (
            <div className="inline-alert error" role="alert">
              <span>{createError}</span>
            </div>
          )}

          <button type="submit" className="btn-primary" disabled={createBusy} style={{ width: '100%' }}>
            {createBusy ? '만드는 중…' : '그룹 만들기'}
          </button>
        </form>
      </Modal>

      {/* Invite Link Join Modal */}
      <Modal
        open={inviteModalOpen}
        title="초대 코드로 참여하기"
        ariaLabel="초대 코드로 참여하기"
        onClose={() => {
          setInviteModalOpen(false);
          onConsumeInvite?.();
        }}
        disableClose={joinBusy}
      >
        <form
          className="field"
          style={{ gap: 14 }}
          onSubmit={(event) => {
            event.preventDefault();
            submitJoin(modalInviteCode, { fromModal: true });
          }}
        >
          <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
            초대 링크의 코드를 확인한 뒤 참여 버튼을 눌러주세요.
          </p>
          <div className="field">
            <label htmlFor="modal-invite-code">초대 코드 (8자리)</label>
            <input
              id="modal-invite-code"
              className="text-input num"
              type="text"
              value={modalInviteCode}
              onChange={(event) => setModalInviteCode(event.target.value.toUpperCase())}
              placeholder="8자리 초대 코드"
              maxLength={12}
              required
              disabled={joinBusy}
            />
          </div>
          {modalJoinError && (
            <div className="inline-alert error" role="alert">
              <span>{modalJoinError}</span>
            </div>
          )}
          <button type="submit" className="btn-primary" disabled={joinBusy} style={{ width: '100%' }}>
            {joinBusy ? '참여 중…' : '그룹 참여하기'}
          </button>
        </form>
      </Modal>
    </section>
  );
}
