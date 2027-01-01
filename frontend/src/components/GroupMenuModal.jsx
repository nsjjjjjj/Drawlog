import { useEffect, useState } from 'react';
import { ChevronRight, Copy, KeyRound, Link2, LogOut, Settings, Share2, Users } from 'lucide-react';
import { leaveGroup, removeMember, transferOwner, updateGroup } from '#data';
import Modal from './Modal.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import Avatar from './Avatar.jsx';
import { canManageMember, visibleMembers } from '../groupMembers.js';
import { copyToClipboard } from '../utils.js';

const MEMBER_COUNTS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export default function GroupMenuModal({
  open,
  initialView = 'main',
  group,
  me,
  onClose,
  onGroupUpdated,
  onLeftGroup,
}) {
  const [view, setView] = useState(initialView);
  const [groupName, setGroupName] = useState(group?.name || '');
  const [maxMembers, setMaxMembers] = useState(group?.maxMembers || 6);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirmState, setConfirmState] = useState(null);
  const [confirmError, setConfirmError] = useState('');

  useEffect(() => {
    if (open) {
      setView(initialView);
      setGroupName(group?.name || '');
      setMaxMembers(group?.maxMembers || 6);
      setNotice('');
      setError('');
      setConfirmState(null);
      setConfirmError('');
    }
  }, [open, initialView, group?.name, group?.maxMembers]);

  if (!group) return null;

  const members = visibleMembers(group.members || []);
  const currentMember = members.find((m) => String(m.userId) === String(me?.id));
  const isOwner = Boolean(group.owner || currentMember?.role === 'OWNER');
  const inviteLink = `${window.location.origin}/invite/${group.inviteCode}`;

  async function handleCopy(text, okMessage) {
    setError('');
    const ok = await copyToClipboard(text);
    if (ok) setNotice(okMessage);
    else setError('복사하지 못했어요. 직접 선택해서 복사해 주세요.');
  }

  async function handleShareLink() {
    setError('');
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Drawlog · ${group.name}`,
          text: `${group.name} 그룹에서 함께 그림을 그려요.`,
          url: inviteLink,
        });
        setNotice('초대 링크를 공유했어요.');
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    await handleCopy(inviteLink, '초대 링크를 복사했어요.');
  }

  async function handleSaveSettings(event) {
    event.preventDefault();
    const trimmed = groupName.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setError('그룹 이름은 2~80자로 입력해 주세요.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await updateGroup(group.id, { name: trimmed, maxMembers });
      await onGroupUpdated?.();
      setNotice('그룹 설정을 저장했어요.');
    } catch (err) {
      setError(err.message || '그룹 설정을 저장하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function executeConfirm() {
    if (!confirmState) return;
    setBusy(true);
    setConfirmError('');
    try {
      if (confirmState.type === 'transfer') {
        await transferOwner(group.id, confirmState.member.userId);
        await onGroupUpdated?.();
        setConfirmState(null);
        setNotice(`${confirmState.member.nickname}님에게 방장을 위임했어요.`);
      } else if (confirmState.type === 'remove') {
        await removeMember(group.id, confirmState.member.userId);
        await onGroupUpdated?.();
        setConfirmState(null);
        setNotice(`${confirmState.member.nickname}님을 그룹에서 내보냈어요.`);
      } else if (confirmState.type === 'leave') {
        await leaveGroup(group.id);
        setConfirmState(null);
        onClose();
        await onLeftGroup?.();
      }
    } catch (err) {
      setConfirmError(err.message || '요청을 처리하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  const title =
    view === 'invite'
      ? '친구 초대'
      : view === 'members'
        ? `멤버 ${members.length}명`
        : view === 'settings'
          ? '그룹 설정'
          : group.name;

  return (
    <>
      <Modal
        open={open && !confirmState}
        title={title}
        ariaLabel={title}
        onClose={onClose}
        onBack={view !== 'main' ? () => { setView('main'); setError(''); setNotice(''); } : undefined}
        disableClose={busy}
      >
        {view === 'main' && (
          <div className="menu-list">
            <button type="button" className="menu-row" onClick={() => { setView('invite'); setError(''); setNotice(''); }}>
              <span className="menu-row-left"><KeyRound size={18} strokeWidth={1.75} />초대 코드 · 링크 복사</span>
              <ChevronRight size={18} strokeWidth={1.75} color="var(--text-muted)" />
            </button>
            <button type="button" className="menu-row" onClick={() => { setView('members'); setError(''); setNotice(''); }}>
              <span className="menu-row-left"><Users size={18} strokeWidth={1.75} />멤버 ({members.length}/{group.maxMembers})</span>
              <ChevronRight size={18} strokeWidth={1.75} color="var(--text-muted)" />
            </button>
            <button type="button" className="menu-row" onClick={() => { setView('settings'); setError(''); setNotice(''); }}>
              <span className="menu-row-left"><Settings size={18} strokeWidth={1.75} />그룹 설정 · 나가기</span>
              <ChevronRight size={18} strokeWidth={1.75} color="var(--text-muted)" />
            </button>
          </div>
        )}

        {view === 'invite' && (
          <>
            <div className="field">
              <span className="field-label">8자리 초대 코드</span>
              <div className="invite-code-box">
                <strong className="num">{group.inviteCode}</strong>
                <button
                  type="button"
                  className="btn-subtle"
                  onClick={() => handleCopy(group.inviteCode, '초대 코드를 복사했어요.')}
                >
                  <Copy size={16} strokeWidth={1.75} />
                  코드 복사
                </button>
              </div>
            </div>

            <div className="field">
              <span className="field-label">초대 링크</span>
              <div className="photo-action-row">
                <button
                  type="button"
                  className="btn-primary compact"
                  onClick={handleShareLink}
                >
                  <Share2 size={16} strokeWidth={1.75} />
                  링크 공유
                </button>
                <button
                  type="button"
                  className="btn-subtle"
                  onClick={() => handleCopy(inviteLink, '초대 링크를 복사했어요.')}
                >
                  <Link2 size={16} strokeWidth={1.75} />
                  링크 복사
                </button>
              </div>
            </div>
          </>
        )}

        {view === 'members' && (
          <div>
            {members.map((member) => {
              const memberIsOwner = member.role === 'OWNER';
              const isMe = String(member.userId) === String(me?.id);
              return (
                <div className="member-row" key={member.userId}>
                  <div className="member-row-info">
                    <Avatar name={member.nickname} url={member.avatarUrl} size="md" seed={member.userId} />
                    <div className="member-row-copy">
                      <strong>{member.nickname}{isMe ? ' (나)' : ''}</strong>
                      {memberIsOwner && <span className="owner-tag">방장</span>}
                    </div>
                  </div>
                  {canManageMember(isOwner, me?.id, member) && (
                    <div className="member-row-actions">
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => {
                          setConfirmError('');
                          setConfirmState({ type: 'transfer', member });
                        }}
                      >
                        위임
                      </button>
                      <button
                        type="button"
                        className="btn-danger-soft"
                        onClick={() => {
                          setConfirmError('');
                          setConfirmState({ type: 'remove', member });
                        }}
                      >
                        내보내기
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {view === 'settings' && (
          <>
            {isOwner && (
              <form className="field" onSubmit={handleSaveSettings} style={{ gap: 14 }}>
                <div className="field">
                  <label htmlFor="edit-group-name">그룹 이름</label>
                  <input
                    id="edit-group-name"
                    className="text-input"
                    value={groupName}
                    onChange={(event) => setGroupName(event.target.value)}
                    minLength={2}
                    maxLength={80}
                    required
                    disabled={busy}
                  />
                </div>
                <div className="field">
                  <span className="field-label">최대 인원 ({maxMembers}명)</span>
                  <div className="member-count-picker" role="group" aria-label="최대 인원 변경">
                    {MEMBER_COUNTS.map((count) => (
                      <button
                        key={count}
                        type="button"
                        className={`member-count-btn num ${maxMembers === count ? 'active' : ''}`}
                        aria-pressed={maxMembers === count}
                        disabled={busy || count < members.length}
                        onClick={() => setMaxMembers(count)}
                      >
                        {count}
                      </button>
                    ))}
                  </div>
                </div>
                <button type="submit" className="btn-primary compact" disabled={busy}>
                  {busy ? '저장 중…' : '설정 저장'}
                </button>
              </form>
            )}

            <div style={{ paddingTop: isOwner ? 12 : 0, borderTop: isOwner ? '1px solid var(--divider)' : 'none' }}>
              <button
                type="button"
                className="menu-row danger"
                disabled={busy}
                onClick={() => {
                  setConfirmError('');
                  setConfirmState({ type: 'leave' });
                }}
              >
                <span className="menu-row-left"><LogOut size={18} strokeWidth={1.75} />그룹 나가기</span>
              </button>
            </div>
          </>
        )}

        {notice && (
          <div className="inline-alert info" role="status">
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="inline-alert error" role="alert">
            <span>{error}</span>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={
          confirmState?.type === 'transfer'
            ? '방장 위임'
            : confirmState?.type === 'remove'
              ? '멤버 내보내기'
              : '그룹 나가기'
        }
        message={
          confirmState?.type === 'transfer'
            ? `${confirmState.member.nickname}님에게 방장을 위임할까요?`
            : confirmState?.type === 'remove'
              ? `${confirmState.member.nickname}님을 그룹에서 내보낼까요?`
              : `${group.name} 그룹에서 나갈까요? 다른 멤버가 있는 방장은 먼저 방장을 위임해야 합니다.`
        }
        confirmLabel={
          confirmState?.type === 'transfer'
            ? '위임하기'
            : confirmState?.type === 'remove'
              ? '내보내기'
              : '나가기'
        }
        danger={confirmState?.type !== 'transfer'}
        busy={busy}
        error={confirmError}
        onConfirm={executeConfirm}
        onCancel={() => setConfirmState(null)}
      />
    </>
  );
}
