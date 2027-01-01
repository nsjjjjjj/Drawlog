import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, MessageCircle, Pause, Play, RefreshCw, X } from 'lucide-react';
import { downloadStrokes, setShareProcess } from '#data';
import { createPlayer, decodeDocument } from '../components/drawingCaps.js';
import { formatTime } from '../utils.js';
import '../styles/viewer.css';

export default function Viewer({
  items = [],
  currentDrawingId,
  topicText = '',
  meId,
  onClose,
  onQuote,
  onChangeDrawing,
  onShareChanged,
}) {
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState('');
  const currentIndex = Math.max(
    0,
    items.findIndex((item) => String(item.drawing.id) === String(currentDrawingId)),
  );
  const current = items[currentIndex] || items[0] || null;

  const [replayState, setReplayState] = useState('idle'); // idle | loading | playing | paused | error
  const [replayError, setReplayError] = useState('');
  const [progress, setProgress] = useState(0);
  const [replayReady, setReplayReady] = useState(false);

  const canvasRef = useRef(null);
  const playerRef = useRef(null);
  const loadSeqRef = useRef(0);
  const swipeRef = useRef(null);

  const engineSupportsReplay = typeof createPlayer === 'function' && typeof decodeDocument === 'function';
  const hasStrokeData = Boolean(current?.drawing?.strokePath);

  const destroyPlayer = useCallback(() => {
    loadSeqRef.current += 1;
    if (playerRef.current) {
      try {
        playerRef.current.destroy?.();
      } catch {
        // Ignore cleanup errors
      }
      playerRef.current = null;
    }
    setReplayReady(false);
    setReplayState('idle');
    setReplayError('');
    setProgress(0);
  }, []);

  useEffect(() => {
    destroyPlayer();
    setShareError('');
  }, [current?.drawing?.id, destroyPlayer]);

  useEffect(() => () => destroyPlayer(), [destroyPlayer]);

  const step = useCallback(
    (delta) => {
      if (items.length <= 1) return;
      const nextIdx = (currentIndex + delta + items.length) % items.length;
      onChangeDrawing?.(items[nextIdx].drawing.id);
    },
    [items, currentIndex, onChangeDrawing],
  );

  useEffect(() => {
    const onKeyDown = (event) => {
      // Arrow keys on the replay slider move the slider.
      if (event.key !== 'Escape' && event.target.matches?.('input')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose?.();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        step(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        step(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, onClose]);

  async function initAndPlay() {
    if (!current?.drawing?.strokePath || !engineSupportsReplay || !canvasRef.current) return;
    const seq = ++loadSeqRef.current;
    setReplayState('loading');
    setReplayError('');
    try {
      const gzBlob = await downloadStrokes(current.drawing.strokePath);
      if (loadSeqRef.current !== seq) return;
      const doc = await decodeDocument(gzBlob);
      if (loadSeqRef.current !== seq) return;

      const player = createPlayer({
        canvas: canvasRef.current,
        document: doc,
        maxDuration: 20,
        onProgress: (p) => {
          const clamped = Math.max(0, Math.min(1, Number(p) || 0));
          setProgress(Math.round(clamped * 100));
          if (clamped >= 1) setReplayState('paused');
        },
      });
      playerRef.current = player;
      setReplayReady(true);
      player.play();
      setReplayState('playing');
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      setReplayState('error');
      setReplayError(err.message || '과정을 불러오지 못했어요.');
    }
  }

  function handleToggleReplay() {
    if (!engineSupportsReplay || !hasStrokeData) return;
    if (!playerRef.current) {
      initAndPlay();
      return;
    }
    if (replayState === 'playing') {
      playerRef.current.pause?.();
      setReplayState('paused');
    } else {
      if (progress >= 100) playerRef.current.seek?.(0);
      playerRef.current.play?.();
      setReplayState('playing');
    }
  }

  function handleSeek(event) {
    const val = Number(event.target.value);
    setProgress(val);
    if (playerRef.current) {
      playerRef.current.seek?.(val / 100);
    }
  }

  async function handleToggleShare() {
    setSharing(true);
    setShareError('');
    try {
      await setShareProcess(current.drawing.id, !current.drawing.shareProcess);
      await onShareChanged?.();
    } catch (err) {
      setShareError(err.message || '공개 설정을 바꾸지 못했어요.');
    } finally {
      setSharing(false);
    }
  }

  function handlePointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    swipeRef.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }

  function handlePointerUp(event) {
    const start = swipeRef.current;
    swipeRef.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      step(dx < 0 ? 1 : -1);
    }
  }

  if (!current) {
    return (
      <section className="viewer-screen" aria-label="그림 크게 보기">
        <div className="viewer-shell">
          <header className="viewer-top">
            <button type="button" className="viewer-icon-btn" aria-label="닫기" onClick={onClose}>
              <X size={22} strokeWidth={1.75} />
            </button>
          </header>
          <div className="state-box" style={{ flex: 1, color: 'var(--text-on-dark-sub)' }}>
            <strong style={{ color: 'var(--text-on-dark)' }}>표시할 그림이 없어요</strong>
            <button type="button" className="viewer-quote-pill" onClick={onClose}>
              그룹방으로 돌아가기
            </button>
          </div>
        </div>
      </section>
    );
  }

  const authorLabel =
    String(current.member.userId) === String(meId)
      ? `${current.member.nickname} (나)`
      : current.member.nickname;

  return (
    <section className="viewer-screen" aria-label="그림 크게 보기">
      <div className="viewer-shell">
        <header className="viewer-top">
          <button type="button" className="viewer-icon-btn" aria-label="닫기" onClick={onClose}>
            <X size={22} strokeWidth={1.75} />
          </button>

          <div className="viewer-heading">
            <strong>{authorLabel}</strong>
            <span className="num">
              {topicText ? `${topicText} · ` : ''}
              {formatTime(current.drawing.submittedAt)} · {currentIndex + 1} / {items.length}
            </span>
          </div>

          <button
            type="button"
            className="viewer-quote-pill"
            onClick={() =>
              onQuote?.({
                drawingId: current.drawing.id,
                nickname: current.member.nickname,
                topic: topicText,
                imageUrl: current.drawing.imageUrl,
              })
            }
          >
            <MessageCircle size={15} strokeWidth={1.75} />
            인용
          </button>
        </header>

        <main
          className="viewer-stage"
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => { swipeRef.current = null; }}
        >
          <button
            type="button"
            className="viewer-nav-desktop"
            aria-label="이전 그림"
            disabled={items.length <= 1}
            onClick={() => step(-1)}
          >
            <ChevronLeft size={22} strokeWidth={1.75} />
          </button>

          <div className="viewer-canvas-wrap">
            <img
              src={current.drawing.imageUrl}
              alt={`${current.member.nickname}의 그림`}
              draggable={false}
            />
            <canvas
              ref={canvasRef}
              width={1024}
              height={1024}
              className="viewer-replay-canvas"
              style={{ display: replayReady ? 'block' : 'none' }}
              aria-label="그리기 과정 재생 화면"
            />
          </div>

          <button
            type="button"
            className="viewer-nav-desktop"
            aria-label="다음 그림"
            disabled={items.length <= 1}
            onClick={() => step(1)}
          >
            <ChevronRight size={22} strokeWidth={1.75} />
          </button>
        </main>

        <footer className="viewer-bottom">
          {hasStrokeData && (
            <div className="replay-bar">
              <button
                type="button"
                className="replay-play"
                aria-label={replayState === 'playing' ? '일시정지' : '과정 재생'}
                aria-pressed={replayState === 'playing'}
                disabled={!engineSupportsReplay || replayState === 'loading'}
                onClick={handleToggleReplay}
              >
                {replayState === 'playing' ? (
                  <Pause size={18} strokeWidth={2} />
                ) : (
                  <Play size={18} strokeWidth={2} />
                )}
              </button>
              <div className="replay-track">
                <div className="replay-meta">
                  <span>
                    {!engineSupportsReplay
                      ? '과정 재생 준비 중'
                      : replayState === 'loading'
                        ? '과정 불러오는 중…'
                        : replayState === 'error'
                          ? replayError
                          : '그리기 과정 재생'}
                  </span>
                  {replayState === 'error' ? (
                    <button
                      type="button"
                      className="viewer-icon-btn"
                      aria-label="과정 다시 불러오기"
                      onClick={initAndPlay}
                    >
                      <RefreshCw size={15} strokeWidth={1.75} />
                    </button>
                  ) : (
                    <span className="num">{progress}%</span>
                  )}
                </div>
                <input
                  className="replay-range"
                  type="range"
                  min={0}
                  max={100}
                  value={progress}
                  disabled={!engineSupportsReplay || !replayReady}
                  aria-label="과정 재생 위치"
                  onChange={handleSeek}
                />
              </div>
            </div>
          )}

          {hasStrokeData && String(current.member.userId) === String(meId) && (
            <div className="viewer-share">
              <span role={shareError ? 'alert' : undefined}>
                {shareError || (current.drawing.shareProcess ? '친구도 그리는 과정을 볼 수 있어요' : '그리는 과정은 나만 볼 수 있어요')}
              </span>
              <button
                type="button"
                className="switch-btn"
                role="switch"
                aria-checked={Boolean(current.drawing.shareProcess)}
                aria-label="그리는 과정 공개"
                disabled={sharing}
                onClick={handleToggleShare}
              >
                <span className="switch-track">
                  <span className="switch-knob" />
                </span>
              </button>
            </div>
          )}

          <div className="viewer-footer-row">
            <div className="thumb-strip" role="tablist" aria-label="친구 그림 선택">
              {items.map((item, idx) => (
                <button
                  key={item.drawing.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === currentIndex}
                  className={`thumb-btn ${idx === currentIndex ? 'active' : ''}`}
                  aria-label={`${item.member.nickname} 그림`}
                  onClick={() => onChangeDrawing?.(item.drawing.id)}
                >
                  <span className="thumb-btn-inner">
                    <img src={item.drawing.imageUrl} alt="" loading="lazy" decoding="async" />
                  </span>
                </button>
              ))}
            </div>

            <div className="viewer-mobile-nav">
              <button
                type="button"
                className="viewer-icon-btn"
                aria-label="이전 그림 (모바일)"
                disabled={items.length <= 1}
                onClick={() => step(-1)}
              >
                <ChevronLeft size={22} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="viewer-icon-btn"
                aria-label="다음 그림 (모바일)"
                disabled={items.length <= 1}
                onClick={() => step(1)}
              >
                <ChevronRight size={22} strokeWidth={1.75} />
              </button>
            </div>
          </div>
        </footer>
      </div>
    </section>
  );
}
