import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, Pencil, Trash2 } from 'lucide-react';
import { deleteSuggestion, getSuggestions, suggestTopic, updateSuggestion, voteTopic } from '#data';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { EmptyState, ErrorState, LoadingState } from '../components/StateView.jsx';
import { formatShortDate } from '../utils.js';
import '../styles/vote.css';

export default function Vote({ group, onBack }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [proposal, setProposal] = useState('');
  const [busy, setBusy] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);

  const reqRef = useRef(0);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!group?.id) return;
    const reqId = ++reqRef.current;
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const next = await getSuggestions(group.id);
      if (reqRef.current !== reqId) return;
      setData(next);
      setError('');
    } catch (err) {
      if (reqRef.current !== reqId) return;
      if (!silent) setError(err.message || '내일 주제 후보를 불러오지 못했어요.');
      else setActionError(err.message || '내일 주제 후보를 불러오지 못했어요.');
    } finally {
      if (reqRef.current === reqId) setLoading(false);
    }
  }, [group?.id]);

  useEffect(() => {
    setData(null);
    setEditingId(null);
    setActionError('');
    setNotice('');
    load();
  }, [load]);

  async function handleVote(suggestionId) {
    if (busy) return;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await voteTopic(suggestionId);
      await load({ silent: true });
    } catch (err) {
      setActionError(err.message || '투표하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePropose(event) {
    event.preventDefault();
    const trimmed = proposal.trim();
    if (!trimmed || !data?.targetDate || busy) return;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await suggestTopic(group.id, data.targetDate, trimmed);
      setProposal('');
      setNotice('새 주제를 제안했어요.');
      await load({ silent: true });
    } catch (err) {
      setActionError(err.message || '주제를 제안하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(event, id) {
    event.preventDefault();
    const trimmed = editText.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await updateSuggestion(id, trimmed);
      setEditingId(null);
      setEditText('');
      setNotice('주제를 수정했어요.');
      await load({ silent: true });
    } catch (err) {
      setActionError(err.message || '주제를 수정하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || busy) return;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await deleteSuggestion(deleteTarget.id);
      setDeleteTarget(null);
      setNotice('제안한 주제를 삭제했어요.');
      await load({ silent: true });
    } catch (err) {
      setActionError(err.message || '주제를 삭제하지 못했어요.');
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  }

  const suggestions = data?.suggestions ?? [];
  const totalVotes = suggestions.reduce((sum, item) => sum + (item.voteCount || 0), 0);
  const mySuggestion = suggestions.find((item) => item.mine);

  return (
    <section className="screen" aria-label="내일 주제 정하기">
      <div className="app-shell narrow">
        <header className="topbar bordered">
          <div className="topbar-left">
            <button type="button" className="icon-btn" aria-label="그룹방으로 돌아가기" onClick={onBack}>
              <ChevronLeft size={22} strokeWidth={1.75} />
            </button>
            <span className="topbar-title" style={{ paddingLeft: 4 }}>
              내일 주제 정하기
            </span>
          </div>
          <span className="vote-deadline num">자정 마감</span>
        </header>

        <main className="vote-body">
          {loading && !data ? (
            <LoadingState label="내일 주제 후보를 불러오는 중…" />
          ) : error && !data ? (
            <ErrorState message={error} onRetry={() => load()} />
          ) : (
            <>
              <div className="vote-hero">
                <h1>
                  {data?.targetDate ? `${formatShortDate(data.targetDate)}에` : '내일'} 함께 그릴 주제를
                  골라주세요
                </h1>
                <p>가장 표를 많이 받은 주제가 내일 오전 0시에 자동으로 열립니다.</p>
              </div>

              {actionError && (
                <div className="inline-alert error" role="alert">
                  <span>{actionError}</span>
                </div>
              )}
              {notice && (
                <div className="inline-alert info" role="status">
                  <span>{notice}</span>
                </div>
              )}

              {suggestions.length === 0 ? (
                <EmptyState
                  title="아직 제안된 주제가 없어요"
                  description="아래에서 내일 함께 그리고 싶은 첫 주제를 제안해 보세요."
                />
              ) : (
                <div className="vote-list" role="radiogroup" aria-label="내일 주제 후보">
                  {suggestions.map((item) => {
                    const selected = data?.myVote === item.id;
                    const ratio = totalVotes > 0 ? Math.round((item.voteCount / totalVotes) * 100) : 0;
                    const isEditing = editingId === item.id;

                    return (
                      <div className={`vote-card ${selected ? 'selected' : ''}`} key={item.id}>
                        {isEditing ? (
                          <form className="vote-edit-form" onSubmit={(e) => handleSaveEdit(e, item.id)}>
                            <label htmlFor={`edit-suggestion-${item.id}`} className="sr-only">
                              제안 주제 수정
                            </label>
                            <input
                              id={`edit-suggestion-${item.id}`}
                              className="text-input"
                              value={editText}
                              onChange={(event) => setEditText(event.target.value)}
                              maxLength={120}
                              required
                              disabled={busy}
                            />
                            <div className="vote-edit-actions">
                              <button
                                type="button"
                                className="btn-subtle"
                                disabled={busy}
                                onClick={() => setEditingId(null)}
                              >
                                취소
                              </button>
                              <button type="submit" className="btn-primary compact" disabled={busy}>
                                저장
                              </button>
                            </div>
                          </form>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="vote-option"
                              role="radio"
                              aria-checked={selected}
                              disabled={busy}
                              onClick={() => handleVote(item.id)}
                            >
                              <div className="vote-row-top">
                                <div className="vote-left">
                                  <span className="vote-check" aria-hidden="true">
                                    {selected && <Check size={14} strokeWidth={2.5} />}
                                  </span>
                                  <span className="vote-title-wrap">
                                    <span className="vote-title">{item.text}</span>
                                    <span className="vote-author">
                                      {item.nickname} 제안{item.mine ? ' (나)' : ''}
                                    </span>
                                  </span>
                                </div>
                                <span className="vote-count num">{item.voteCount}표</span>
                              </div>
                              <div className="vote-bar-track" aria-hidden="true">
                                <div className="vote-bar-fill" style={{ width: `${ratio}%` }} />
                              </div>
                            </button>

                            {item.mine && (
                              <div className="vote-card-manage">
                                <span>
                                  {item.editable ? '아직 표가 없어 수정하거나 삭제할 수 있어요' : '표를 받아 수정할 수 없어요'}
                                </span>
                                {item.editable && (
                                  <div className="vote-manage-btns">
                                    <button
                                      type="button"
                                      className="icon-btn"
                                      aria-label="제안 주제 수정"
                                      disabled={busy}
                                      onClick={() => {
                                        setEditingId(item.id);
                                        setEditText(item.text);
                                      }}
                                    >
                                      <Pencil size={16} strokeWidth={1.75} />
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-btn danger"
                                      aria-label="제안 주제 삭제"
                                      disabled={busy}
                                      onClick={() => setDeleteTarget(item)}
                                    >
                                      <Trash2 size={16} strokeWidth={1.75} />
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <form className="propose-box" onSubmit={handlePropose}>
                <label htmlFor="propose-input">새 주제 제안하기</label>
                {mySuggestion ? (
                  <div className="inline-alert neutral">
                    <span>이미 내일 주제를 제안했어요. 하루에 한 개까지 제안할 수 있습니다.</span>
                  </div>
                ) : (
                  <div className="propose-row">
                    <input
                      id="propose-input"
                      className="text-input"
                      type="text"
                      value={proposal}
                      onChange={(event) => setProposal(event.target.value)}
                      placeholder="예: 새벽 편의점 창가"
                      maxLength={120}
                      disabled={busy}
                    />
                    <button
                      type="submit"
                      className="btn-primary compact"
                      disabled={busy || !proposal.trim()}
                    >
                      {busy ? '등록 중…' : '제안'}
                    </button>
                  </div>
                )}
              </form>
            </>
          )}
        </main>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="제안 주제 삭제"
        message={`“${deleteTarget?.text || ''}” 제안을 삭제할까요?`}
        confirmLabel="삭제"
        danger
        busy={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
