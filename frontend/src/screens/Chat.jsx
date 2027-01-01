import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronLeft, Image as ImageIcon, Lock, Reply, Trash2, X } from 'lucide-react';
import { deleteMessage, listMessages, sendMessage } from '#data';
import Avatar from '../components/Avatar.jsx';
import Modal from '../components/Modal.jsx';
import { EmptyState, ErrorState, LoadingState } from '../components/StateView.jsx';
import { formatTime, messagePreview } from '../utils.js';
import '../styles/chat.css';

export default function Chat({
  group,
  me,
  docked = false,
  refreshSignal = 0,
  quoteTarget = null,
  quotableDrawings = [],
  onClearQuote,
  onSelectQuote,
  onOpenQuotedDrawing,
  onBack,
}) {
  const [messages, setMessages] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [content, setContent] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [replyTarget, setReplyTarget] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const reqRef = useRef(0);
  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const prevLenRef = useRef(0);
  const pagedRef = useRef(false);
  const [openQuote, setOpenQuote] = useState(null);

  const loadLatest = useCallback(
    async ({ silent = false } = {}) => {
      if (!group?.id) return;
      const reqId = ++reqRef.current;
      if (!silent) {
        setLoading(true);
        setError('');
      }
      try {
        const page = await listMessages(group.id, null);
        if (reqRef.current !== reqId) return;
        setMessages((prev) => {
          if (!silent || prev.length === 0) return page.messages || [];
          // Preserve older loaded messages while merging latest page
          const latest = page.messages || [];
          const latestIds = new Set(latest.map((m) => m.id));
          const oldestLatestId = latest[0]?.id ?? Infinity;
          const older = prev.filter((m) => m.id < oldestLatestId && !latestIds.has(m.id));
          return [...older, ...latest];
        });
        // A live refresh can overtake the first load, so whichever finishes first sets the cursor.
        if (!silent || !pagedRef.current) setNextCursor(page.nextCursor ?? null);
        pagedRef.current = true;
        setError('');
      } catch (err) {
        if (reqRef.current !== reqId) return;
        if (!pagedRef.current) setError(err.message || '채팅을 불러오지 못했어요.');
      } finally {
        if (reqRef.current === reqId) setLoading(false);
      }
    },
    [group?.id],
  );

  useEffect(() => {
    setMessages([]);
    setNextCursor(null);
    pagedRef.current = false;
    setReplyTarget(null);
    setActionError('');
    prevLenRef.current = 0;
    loadLatest({ silent: false });
  }, [group?.id, loadLatest]);

  useEffect(() => {
    if (refreshSignal > 0) {
      loadLatest({ silent: true });
    }
  }, [refreshSignal, loadLatest]);

  useEffect(() => {
    if (messages.length > prevLenRef.current && !loadingMore) {
      bottomRef.current?.scrollIntoView({ behavior: prevLenRef.current === 0 ? 'auto' : 'smooth', block: 'end' });
    }
    prevLenRef.current = messages.length;
  }, [messages.length, loadingMore]);

  useEffect(() => {
    if (quoteTarget) {
      setReplyTarget(null);
      inputRef.current?.focus();
    }
  }, [quoteTarget]);

  async function handleLoadMore() {
    if (!nextCursor || loadingMore || !group?.id) return;
    const reqId = reqRef.current;
    setLoadingMore(true);
    setActionError('');
    try {
      const page = await listMessages(group.id, nextCursor);
      if (reqRef.current !== reqId) return;
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const older = (page.messages || []).filter((m) => !seen.has(m.id));
        return [...older, ...prev];
      });
      setNextCursor(page.nextCursor ?? null);
    } catch (err) {
      setActionError(err.message || '이전 메시지를 불러오지 못했어요.');
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleSend(event) {
    event.preventDefault();
    const trimmed = content.trim();
    if (!trimmed || sending || !group?.id) return;
    setSending(true);
    setActionError('');
    try {
      const created = await sendMessage(group.id, {
        content: trimmed,
        drawingId: quoteTarget?.drawingId ?? null,
        replyToId: replyTarget?.id ?? null,
      });
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setContent('');
      onClearQuote?.();
      setReplyTarget(null);
    } catch (err) {
      setActionError(err.message || '메시지를 보내지 못했어요.');
    } finally {
      setSending(false);
    }
  }

  async function handleDelete(messageId) {
    if (deletingId) return;
    setDeletingId(messageId);
    setActionError('');
    try {
      await deleteMessage(messageId);
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      if (replyTarget?.id === messageId) setReplyTarget(null);
    } catch (err) {
      setActionError(err.message || '메시지를 삭제하지 못했어요.');
    } finally {
      setDeletingId(null);
    }
  }

  function handleStartReply(message) {
    onClearQuote?.();
    setReplyTarget({
      id: message.id,
      nickname: message.nickname,
      content: message.content,
    });
    inputRef.current?.focus();
  }

  const chatBody = (
    <div className="chat-panel">
      {docked && (
        <div className="chat-dock-header">
          <strong>그룹 채팅</strong>
          <span className="num">{group?.members?.length ?? 0}명</span>
        </div>
      )}

      <div className="chat-scroll" aria-label="채팅 메시지 목록">
        {loading && messages.length === 0 ? (
          <LoadingState label="대화를 불러오는 중…" />
        ) : error && messages.length === 0 ? (
          <ErrorState message={error} onRetry={() => loadLatest({ silent: false })} />
        ) : (
          <>
            {nextCursor && (
              <button
                type="button"
                className="btn-subtle chat-load-more"
                disabled={loadingMore}
                onClick={handleLoadMore}
              >
                {loadingMore ? '불러오는 중…' : '이전 메시지 더 보기'}
              </button>
            )}

            {messages.length === 0 ? (
              <EmptyState title="아직 대화가 없어요" description="그림을 인용하거나 첫 인사를 남겨보세요." />
            ) : (
              messages.map((message) => {
                const mine = String(message.userId) === String(me?.id);
                return (
                  <div className={`msg-row ${mine ? 'mine' : ''}`} key={message.id}>
                    {!mine && <Avatar name={message.nickname} url={message.avatarUrl} seed={message.userId} />}
                    <div className="msg-stack">
                      {!mine && <span className="msg-sender">{message.nickname}</span>}

                      {message.quote &&
                        (message.quote.locked ? (
                          <div className="msg-quote-ref" aria-label="잠긴 그림 인용">
                            <span className="msg-quote-thumb">
                              <Lock size={18} strokeWidth={1.75} />
                            </span>
                            <span className="msg-quote-info">
                              <strong>{message.quote.nickname}의 그림</strong>
                              <span>내 그림을 올리면 열려요</span>
                            </span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="msg-quote-ref"
                            onClick={() => {
                              if (!onOpenQuotedDrawing?.(message.quote.drawingId)) setOpenQuote(message.quote);
                            }}
                          >
                            <span className="msg-quote-thumb">
                              {message.quote.imageUrl ? (
                                <img
                                  src={message.quote.imageUrl}
                                  alt={`${message.quote.nickname}의 그림`}
                                  loading="lazy"
                                  decoding="async"
                                />
                              ) : (
                                <ImageIcon size={18} strokeWidth={1.75} />
                              )}
                            </span>
                            <span className="msg-quote-info">
                              <strong>{message.quote.nickname}의 그림</strong>
                              <span>{message.quote.topic}</span>
                            </span>
                          </button>
                        ))}

                      {message.replyTo && (
                        <div className="msg-reply-ref">
                          <strong>{message.replyTo.nickname}에게 답장</strong>
                          <span>{messagePreview(message.replyTo.content)}</span>
                        </div>
                      )}

                      <div className="bubble-line">
                        <div className={`bubble ${mine ? 'mine' : 'other'}`}>{message.content}</div>
                        <span className="msg-time num">{formatTime(message.createdAt)}</span>
                      </div>

                      <div className="msg-actions">
                        <button
                          type="button"
                          className="msg-action-btn"
                          aria-label={`${message.nickname} 메시지에 답장`}
                          onClick={() => handleStartReply(message)}
                        >
                          <Reply size={13} strokeWidth={1.75} />
                          답장
                        </button>
                        {mine && (
                          <button
                            type="button"
                            className="msg-action-btn danger"
                            aria-label="내 메시지 삭제"
                            disabled={deletingId === message.id}
                            onClick={() => handleDelete(message.id)}
                          >
                            <Trash2 size={13} strokeWidth={1.75} />
                            {deletingId === message.id ? '삭제 중' : '삭제'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </>
        )}
      </div>

      {actionError && (
        <div className="inline-alert error" role="alert" style={{ margin: '0 12px 8px' }}>
          <span>{actionError}</span>
          <button type="button" className="btn-ghost" onClick={() => setActionError('')}>
            닫기
          </button>
        </div>
      )}

      {quoteTarget && (
        <div className="composer-context">
          <div className="composer-context-body">
            <ImageIcon size={16} strokeWidth={1.75} />
            <div className="composer-context-copy">
              <strong>{quoteTarget.nickname}의 그림 인용</strong>
              <span>{quoteTarget.topic || '오늘의 그림'}</span>
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="그림 인용 취소" onClick={onClearQuote}>
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
      )}

      {replyTarget && (
        <div className="composer-context">
          <div className="composer-context-body">
            <Reply size={16} strokeWidth={1.75} />
            <div className="composer-context-copy">
              <strong>{replyTarget.nickname}에게 답장</strong>
              <span>{messagePreview(replyTarget.content)}</span>
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="답장 취소" onClick={() => setReplyTarget(null)}>
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
      )}

      <form className="chat-composer" onSubmit={handleSend}>
        {quotableDrawings.length > 0 && (
          <button
            type="button"
            className="icon-btn"
            aria-label="오늘 그림 인용하기"
            onClick={() => setPickerOpen(true)}
          >
            <ImageIcon size={20} strokeWidth={1.75} />
          </button>
        )}
        <input
          ref={inputRef}
          className="chat-input"
          type="text"
          value={content}
          onChange={(event) => setContent(event.target.value)}
          placeholder="메시지 보내기"
          aria-label="메시지 입력"
          maxLength={1000}
          disabled={sending}
        />
        <button
          type="submit"
          className="send-btn"
          aria-label="전송"
          disabled={sending || !content.trim()}
        >
          <ArrowUp size={18} strokeWidth={2} />
        </button>
      </form>

      <Modal open={Boolean(openQuote)} title={`${openQuote?.nickname ?? ''}의 그림`} onClose={() => setOpenQuote(null)}>
        {openQuote?.imageUrl && (
          <img src={openQuote.imageUrl} alt={`${openQuote.nickname}의 그림`} style={{ display: 'block', width: '100%', borderRadius: 12 }} />
        )}
        <p>{openQuote?.topic}</p>
      </Modal>

      <Modal
        open={pickerOpen}
        title="인용할 그림 선택"
        ariaLabel="인용할 그림 선택"
        onClose={() => setPickerOpen(false)}
      >
        <div className="quote-picker-grid">
          {quotableDrawings.map((item) => (
            <button
              key={item.drawingId}
              type="button"
              className="quote-picker-card"
              onClick={() => {
                setReplyTarget(null);
                onSelectQuote?.(item);
                setPickerOpen(false);
              }}
            >
              <img src={item.imageUrl} alt={`${item.nickname}의 그림`} />
              <strong>{item.nickname}</strong>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );

  if (docked) return chatBody;

  return (
    <section className="screen chat-screen" aria-label="그룹 채팅">
      <div className="app-shell narrow" style={{ height: '100%' }}>
        <header className="topbar bordered">
          <div className="topbar-left">
            <button type="button" className="icon-btn" aria-label="그룹방으로 돌아가기" onClick={onBack}>
              <ChevronLeft size={22} strokeWidth={1.75} />
            </button>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, paddingLeft: 4, minWidth: 0 }}>
              <span className="topbar-title">{group?.name}</span>
              <span className="num" style={{ fontSize: 13, color: 'var(--text-muted)', flexShrink: 0 }}>
                {group?.members?.length ?? 0}명
              </span>
            </div>
          </div>
          <div className="topbar-right">
            <button type="button" className="btn-ghost" onClick={onBack}>
              오늘 그림
            </button>
          </div>
        </header>
        {chatBody}
      </div>
    </section>
  );
}
