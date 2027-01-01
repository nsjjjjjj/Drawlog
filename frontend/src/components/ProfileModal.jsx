import { useEffect, useRef, useState } from 'react';
import { ChevronRight, ImagePlus, LogOut, Pencil, Settings, Smartphone, Trash2 } from 'lucide-react';
import { deleteAccount, removeAvatar, signOut, updateAvatar, updateNickname } from '#data';
import Modal from './Modal.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import Avatar from './Avatar.jsx';
import { resizeProfileImage } from '../utils.js';
import { drafts } from './drawingCaps.js';

export default function ProfileModal({
  open,
  me,
  standaloneMode,
  onClose,
  onOpenInstallGuide,
  onProfileChanged,
}) {
  const [view, setView] = useState('main');
  const [nickname, setNickname] = useState(me?.nickname || '');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    if (open) {
      setView('main');
      setNickname(me?.nickname || '');
      setNotice('');
      setError('');
      setConfirmDelete(false);
      setDeleteError('');
    }
  }, [open, me?.nickname]);

  async function handleSaveNickname(event) {
    event.preventDefault();
    const trimmed = nickname.trim();
    if (trimmed.length < 2 || trimmed.length > 40) {
      setError('닉네임은 2~40자로 입력해 주세요.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await updateNickname(trimmed);
      await onProfileChanged?.();
      setNotice('닉네임을 저장했어요.');
    } catch (err) {
      setError(err.message || '닉네임을 저장하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAvatarChange(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !me) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const resized = await resizeProfileImage(file);
      await updateAvatar(me.id, resized);
      await onProfileChanged?.();
      setNotice('프로필 사진을 변경했어요.');
    } catch (err) {
      setError(err.message || '프로필 사진을 변경하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveAvatar() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await removeAvatar();
      await onProfileChanged?.();
      setNotice('프로필 사진을 삭제했어요.');
    } catch (err) {
      setError(err.message || '프로필 사진을 삭제하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    setError('');
    try {
      if (me?.id) await drafts?.clearUser?.(me.id);
      await signOut();
      onClose();
    } catch (err) {
      setError(err.message || '로그아웃하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount() {
    setBusy(true);
    setDeleteError('');
    try {
      await deleteAccount();
      if (me?.id) await drafts?.clearUser?.(me.id).catch(() => {});
      setConfirmDelete(false);
      onClose();
    } catch (err) {
      setDeleteError(err.message || '회원 탈퇴를 처리하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  const title = view === 'edit' ? '프로필 편집' : view === 'account' ? '계정 관리' : '내 계정';

  return (
    <>
      <Modal
        open={open && !confirmDelete}
        title={title}
        ariaLabel={title}
        onClose={onClose}
        onBack={view !== 'main' ? () => { setView('main'); setError(''); setNotice(''); } : undefined}
        disableClose={busy}
      >
        {view === 'main' && (
          <>
            <div className="profile-card">
              <Avatar name={me?.nickname} url={me?.avatarUrl} size="lg" seed={me?.id} />
              <div className="profile-card-info">
                <strong>{me?.nickname || '사용자'}</strong>
                <span>Drawlog 계정</span>
              </div>
            </div>
            <div className="menu-list">
              <button type="button" className="menu-row" onClick={() => { setView('edit'); setError(''); setNotice(''); }}>
                <span className="menu-row-left"><Pencil size={18} strokeWidth={1.75} />프로필 편집</span>
                <ChevronRight size={18} strokeWidth={1.75} color="var(--text-muted)" />
              </button>
              <button type="button" className="menu-row" onClick={() => { setView('account'); setError(''); setNotice(''); }}>
                <span className="menu-row-left"><Settings size={18} strokeWidth={1.75} />계정 관리</span>
                <ChevronRight size={18} strokeWidth={1.75} color="var(--text-muted)" />
              </button>
              {!standaloneMode && (
                <button
                  type="button"
                  className="menu-row"
                  onClick={() => {
                    onClose();
                    onOpenInstallGuide?.();
                  }}
                >
                  <span className="menu-row-left"><Smartphone size={18} strokeWidth={1.75} />홈 화면에 설치 안내</span>
                  <ChevronRight size={18} strokeWidth={1.75} color="var(--text-muted)" />
                </button>
              )}
            </div>
          </>
        )}

        {view === 'edit' && (
          <>
            <div className="profile-card">
              <Avatar name={me?.nickname} url={me?.avatarUrl} size="lg" seed={me?.id} />
              <div className="profile-card-info">
                <strong>{me?.nickname}</strong>
                <span>프로필 사진과 닉네임을 바꿀 수 있어요.</span>
              </div>
            </div>

            <form className="field" onSubmit={handleSaveNickname} style={{ gap: 10 }}>
              <label htmlFor="profile-nickname">닉네임</label>
              <input
                id="profile-nickname"
                className="text-input"
                value={nickname}
                onChange={(event) => setNickname(event.target.value)}
                minLength={2}
                maxLength={40}
                required
                disabled={busy}
              />
              <button type="submit" className="btn-primary compact" disabled={busy}>
                {busy ? '저장 중…' : '닉네임 저장'}
              </button>
            </form>

            <div className="field" style={{ gap: 8 }}>
              <span className="field-label">프로필 사진</span>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/*"
                onChange={handleAvatarChange}
                hidden
              />
              <div className="photo-action-row">
                <button
                  type="button"
                  className="btn-subtle"
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                >
                  <ImagePlus size={16} strokeWidth={1.75} />
                  사진 변경
                </button>
                <button
                  type="button"
                  className="btn-danger-soft"
                  disabled={busy || !me?.avatarUrl}
                  onClick={handleRemoveAvatar}
                >
                  <Trash2 size={16} strokeWidth={1.75} />
                  사진 삭제
                </button>
              </div>
            </div>
          </>
        )}

        {view === 'account' && (
          <div className="menu-list">
            <button type="button" className="menu-row" disabled={busy} onClick={handleLogout}>
              <span className="menu-row-left"><LogOut size={18} strokeWidth={1.75} />로그아웃</span>
            </button>
            <button
              type="button"
              className="menu-row danger"
              disabled={busy}
              onClick={() => {
                setDeleteError('');
                setConfirmDelete(true);
              }}
            >
              <span className="menu-row-left"><Trash2 size={18} strokeWidth={1.75} />회원 탈퇴</span>
            </button>
          </div>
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
        open={confirmDelete}
        title="회원 탈퇴"
        message="정말 탈퇴할까요? 참여 중인 그룹에서 나가고, 올린 그림과 프로필 사진이 모두 삭제됩니다. 되돌릴 수 없어요."
        confirmLabel="탈퇴하기"
        cancelLabel="취소"
        danger
        busy={busy}
        error={deleteError}
        onConfirm={handleDeleteAccount}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}
