import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Brush,
  Download,
  Droplet,
  Eraser,
  Eye,
  EyeOff,
  Highlighter,
  Image as ImageIcon,
  Info,
  Layers,
  Maximize2,
  PaintBucket,
  PenTool,
  Pencil,
  Pipette,
  Plus,
  Redo2,
  RefreshCw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import Modal from '../components/Modal.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import {
  createDrawingEngine,
  decodeDocument,
  drafts,
  encodeDocument,
} from '../components/drawingCaps.js';
import '../styles/studio.css';

const SWATCHES = [
  { hex: '#24262B', label: '진한 먹색', hideLs: false },
  { hex: '#2563EB', label: '코발트 블루', hideLs: false },
  { hex: '#F5B82E', label: '따뜻한 노랑', hideLs: false },
  { hex: '#E6833A', label: '치즈 주황', hideLs: false },
  { hex: '#E0524B', label: '코랄 레드', hideLs: false },
  { hex: '#6BA5E7', label: '하늘 파랑', hideLs: true },
  { hex: '#FFFFFF', label: '흰색', hideLs: true },
];

const TOOLS = [
  { id: 'pen', label: '펜', icon: PenTool, defaultOpacity: 100 },
  { id: 'pencil', label: '연필', icon: Pencil, defaultOpacity: 100 },
  { id: 'marker', label: '마커', icon: Brush, defaultOpacity: 65 },
  { id: 'watercolor', label: '수채', icon: Droplet, defaultOpacity: 75 },
  { id: 'highlighter', label: '형광펜', icon: Highlighter, defaultOpacity: 32 },
  { id: 'eraser', label: '지우개', icon: Eraser, defaultOpacity: 100 },
  { id: 'fill', label: '채우기', icon: PaintBucket, defaultOpacity: 100 },
  { id: 'eyedropper', label: '스포이드', icon: Pipette, defaultOpacity: 100 },
];

const DEFAULT_TRACE = { visible: true, x: 0, y: 0, scale: 1, opacity: 0.38 };

function computeInitialTrace(img) {
  const nw = img?.naturalWidth || img?.width || 1024;
  const nh = img?.naturalHeight || img?.height || 1024;
  const fit = Math.min(1024 / nw, 1024 / nh);
  return {
    visible: true,
    x: Math.round((1024 - nw * fit) / 2),
    y: Math.round((1024 - nh * fit) / 2),
    scale: 1,
    opacity: 0.38,
    fitScale: fit,
  };
}

// Every layer change is one undo step, so the slider commits once, on release, not on every tick.
function LayerOpacity({ value, onCommit }) {
  const ref = useRef(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  useEffect(() => {
    const input = ref.current;
    const commit = () => commitRef.current(Number(input.value));
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, []);
  useEffect(() => {
    ref.current.value = value;
  }, [value]);
  return <input ref={ref} className="studio-range" type="range" min={0} max={100} defaultValue={value} aria-label="선택 레이어 불투명도" />;
}

export default function Studio({
  me,
  group,
  topic,
  today,
  existingDrawing = null,
  saveDrawing,
  downloadStrokes,
  downloadImage,
  undoTitle = '되돌리기',
  onClose,
  onSaved,
}) {
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const baseBlobRef = useRef(null);
  const traceFileRef = useRef(null);
  const traceImageRef = useRef(null);
  const traceDragRef = useRef(null);
  const noticeTimerRef = useRef(null);
  const lastDrawToolRef = useRef('pen');
  const hydratedRef = useRef(false);

  const [engineState, setEngineState] = useState({
    phase: existingDrawing ? 'loading' : 'idle',
    canUndo: false,
    canRedo: false,
    layers: [{ id: 1, visible: true, opacity: 255 }],
    activeLayer: 1,
    zoom: 1,
    dirty: false,
    exportable: true,
  });

  const [loadError, setLoadError] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [floatingNotice, setFloatingNotice] = useState('');

  // Tool settings
  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState('#24262B');
  const [width, setWidth] = useState(8);
  const [opacityPct, setOpacityPct] = useState(100);
  const [smoothingPct, setSmoothingPct] = useState(40);
  const [activeParam, setActiveParam] = useState('size');

  // Sub-panels: 'none' | 'layers' | 'trace'
  const [panelMode, setPanelMode] = useState('none');
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  // Reference photo (trace)
  const [hasRefImage, setHasRefImage] = useState(false);
  const [trace, setTrace] = useState({ ...DEFAULT_TRACE, fitScale: 1 });

  // Save & close dialogs
  const [saveOpen, setSaveOpen] = useState(false);
  const [shareProcess, setShareProcess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);

  const draftKey = useMemo(() => {
    const uid = me?.id;
    const gid = Number(group?.id);
    const tid = Number(topic?.id);
    if (typeof uid === 'string' && uid.length > 0 && Number.isSafeInteger(gid) && Number.isSafeInteger(tid)) {
      return { userId: uid, groupId: gid, topicId: tid };
    }
    return null;
  }, [me?.id, group?.id, topic?.id]);

  const showNotice = useCallback((msg) => {
    setFloatingNotice(msg);
    clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setFloatingNotice(''), 2600);
  }, []);

  useEffect(() => () => clearTimeout(noticeTimerRef.current), []);

  // Lock body scroll while Studio is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Create engine & hydrate from draft or existing drawing
  useEffect(() => {
    const surface = canvasRef.current;
    if (!surface) return undefined;

    let cancelled = false;
    hydratedRef.current = false;
    baseBlobRef.current = null;

    const engine = createDrawingEngine({
      surface,
      onState: (next) => {
        if (!cancelled) setEngineState(next);
      },
    });
    engineRef.current = engine;
    setLoadError('');

    async function hydrate() {
      // 1. Check local draft first if revision matches current server revision
      if (draftKey && typeof drafts?.load === 'function') {
        try {
          const savedDraft = await drafts.load(draftKey);
          if (cancelled) return;
          const expectedRevision = existingDrawing?.revision ?? null;
          if (savedDraft?.document && (savedDraft.revision ?? null) === expectedRevision) {
            if (savedDraft.document.base) {
              if (savedDraft.base instanceof Blob) {
                baseBlobRef.current = savedDraft.base;
                await engine.loadImage(savedDraft.base);
                if (cancelled) return;
                engine.loadDocument(savedDraft.document);
                hydratedRef.current = true;
                showNotice('임시 저장한 그림을 불러왔어요.');
                return;
              }
            } else if (savedDraft.document.ops?.length > 0) {
              engine.loadDocument(savedDraft.document);
              hydratedRef.current = true;
              showNotice('임시 저장한 그림을 불러왔어요.');
              return;
            }
          }
        } catch {
          // Ignore corrupt/inaccessible IndexedDB draft and fall through
        }
      }

      // 2. Otherwise hydrate existing server drawing
      if (existingDrawing) {
        let loaded = false;
        if (existingDrawing.strokePath && typeof downloadStrokes === 'function' && typeof decodeDocument === 'function') {
          try {
            const gz = await downloadStrokes(existingDrawing.strokePath);
            if (cancelled) return;
            const doc = await decodeDocument(gz);
            if (cancelled) return;
            engine.loadDocument(doc);
            loaded = true;
          } catch {
            if (cancelled) return;
            showNotice('그린 기록을 못 불러와 완성 그림만 열었어요.');
          }
        }
        if (!loaded && existingDrawing.imagePath && typeof downloadImage === 'function') {
          try {
            const blob = await downloadImage(existingDrawing.imagePath);
            if (cancelled) return;
            baseBlobRef.current = blob;
            await engine.loadImage(blob);
          } catch (err) {
            if (!cancelled) {
              setLoadError(err.message || '기존 그림을 불러오지 못했어요.');
            }
          }
        }
      }

      hydratedRef.current = true;
    }

    hydrate();

    return () => {
      cancelled = true;
      drafts?.flush?.().catch(() => {});
      engineRef.current = null;
      engine.destroy();
    };
  }, [existingDrawing?.id, existingDrawing?.revision, draftKey, reloadNonce]);

  // Flush drafts on pagehide / hidden visibility
  useEffect(() => {
    const onFlush = () => {
      drafts?.flush?.().catch(() => {});
    };
    const onVis = () => {
      if (document.hidden) drafts?.flush?.().catch(() => {});
    };
    window.addEventListener('pagehide', onFlush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', onFlush);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Auto-save draft whenever canvas becomes dirty and idle
  useEffect(() => {
    if (!hydratedRef.current || !draftKey || !engineState.dirty || engineState.phase !== 'idle') return;
    if (typeof drafts?.save !== 'function') return;
    const eng = engineRef.current;
    if (!eng) return;
    try {
      const doc = eng.toDocument();
      drafts
        .save(draftKey, {
          document: doc,
          base: doc.base ? baseBlobRef.current : undefined,
          revision: existingDrawing?.revision ?? null,
        })
        .catch(() => {});
    } catch {
      // Ignore transient draft save errors
    }
  }, [draftKey, existingDrawing?.revision, engineState.dirty, engineState.phase, engineState.canUndo, engineState.canRedo, engineState.layers]);

  // Sync tool configuration to engine
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || tool === 'eyedropper') return;
    const effectiveOpacity = Math.max(1, Math.min(255, Math.round((opacityPct / 100) * 255)));
    try {
      engine.setTool({
        tool,
        rgb: color,
        width: tool === 'highlighter' ? Math.min(128, Math.round(width * 1.8)) : width,
        opacity: effectiveOpacity,
        smoothing: smoothingPct / 100,
        usePressure: true,
      });
    } catch {
      const label = TOOLS.find((t) => t.id === tool)?.label || tool;
      showNotice(`${label} 도구를 적용하지 못했어요.`);
    }
  }, [tool, color, width, opacityPct, smoothingPct, reloadNonce, showNotice]);

  // Sync reference image to engine
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || typeof engine.setReference !== 'function') return;
    const img = hasRefImage && trace.visible ? traceImageRef.current : null;
    engine.setReference(img, {
      x: trace.x,
      y: trace.y,
      scale: trace.scale * (trace.fitScale || 1),
      opacity: trace.opacity,
    });
  }, [hasRefImage, trace, reloadNonce]);

  function handleSelectTool(nextId) {
    if (nextId !== 'eyedropper') {
      lastDrawToolRef.current = nextId;
      const meta = TOOLS.find((t) => t.id === nextId);
      if (meta && nextId !== tool) {
        setOpacityPct(meta.defaultOpacity);
      }
    }
    setTool(nextId);
  }

  function handleEyedropperPick(event) {
    const engine = engineRef.current;
    if (!engine) return;
    try {
      const picked = engine.pickColor(event.clientX, event.clientY);
      if (picked && /^#[\da-f]{6}$/i.test(picked)) {
        setColor(picked);
        showNotice(`색상을 골랐어요 (${picked.toUpperCase()})`);
      }
    } catch {
      showNotice('색상을 가져오지 못했어요.');
    } finally {
      setTool(lastDrawToolRef.current);
    }
  }

  function handleTraceFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      traceImageRef.current = img;
      setHasRefImage(true);
      setTrace(computeInitialTrace(img));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      showNotice('사진을 불러오지 못했어요.');
    };
    img.src = url;
  }

  function handleRemoveTrace() {
    traceImageRef.current = null;
    setHasRefImage(false);
    setTrace({ ...DEFAULT_TRACE, fitScale: 1 });
    engineRef.current?.setReference?.(null, DEFAULT_TRACE);
  }

  function handleTracePointerDown(event) {
    if (!hasRefImage || !trace.visible) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    traceDragRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: trace.x,
      originY: trace.y,
      rect: event.currentTarget.getBoundingClientRect(),
    };
  }

  function handleTracePointerMove(event) {
    const drag = traceDragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const scaleToCanvas = drag.rect.width ? 1024 / drag.rect.width : 1;
    const dx = Math.round((event.clientX - drag.startX) * scaleToCanvas);
    const dy = Math.round((event.clientY - drag.startY) * scaleToCanvas);
    setTrace((prev) => ({
      ...prev,
      x: drag.originX + dx,
      y: drag.originY + dy,
    }));
  }

  function handleTracePointerUp(event) {
    if (traceDragRef.current?.id === event.pointerId) {
      traceDragRef.current = null;
    }
  }

  function handleAttemptClose() {
    if (saving) return;
    if (engineState.dirty) {
      setDiscardConfirmOpen(true);
    } else {
      onClose?.();
    }
  }

  function handleOpenSaveModal() {
    if (saving || engineState.phase !== 'idle') return;
    setSaveError(null);
    setShareProcess(Boolean(existingDrawing?.shareProcess));
    setSaveOpen(true);
  }

  async function handleDownloadRescue() {
    const engine = engineRef.current;
    if (!engine) return;
    try {
      const blob = await engine.toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `drawlog-${today || 'drawing'}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showNotice('현재 그림을 기기에 저장했어요.');
    } catch {
      showNotice('그림 파일을 만들지 못했어요.');
    }
  }

  async function handleConfirmSave() {
    const engine = engineRef.current;
    if (!engine || saving || engineState.phase !== 'idle') return;
    setSaving(true);
    setSaveError(null);
    try {
      const image = await engine.toBlob();
      let strokes = null;
      if (engineState.exportable && typeof encodeDocument === 'function') {
        try {
          strokes = await encodeDocument(engine.toDocument());
        } catch (err) {
          // If gzip exceeds 768 KiB limit, save image only per contract
          if (!(err instanceof RangeError)) throw err;
          strokes = null;
        }
      }
      await saveDrawing({
        userId: me?.id,
        groupId: group?.id,
        topicId: topic?.id,
        image,
        strokes,
        shareProcess: Boolean(shareProcess && strokes),
        revision: existingDrawing?.revision ?? null,
      });
      if (draftKey) await drafts?.remove?.(draftKey).catch(() => {});
      setSaveOpen(false);
      await onSaved?.();
    } catch (err) {
      const code = err?.code || 'ERROR';
      let message = err?.message || '저장에 실패했어요. 현재 그림은 그대로 남아 있습니다.';
      if (code === 'DRAWING_CONFLICT') {
        message =
          '다른 곳에서 그림이 먼저 수정됐어요. 현재 그림은 그대로 남아 있으니 기기에 저장하거나 다시 시도해 주세요.';
      } else if (code === 'DRAWING_LOCKED') {
        message =
          '날짜가 바뀌어 이 주제에는 더 이상 저장할 수 없어요. 작업한 그림은 기기에 저장해 둘 수 있습니다.';
      }
      setSaveError({ code, message });
    } finally {
      setSaving(false);
    }
  }

  const layers = engineState.layers || [{ id: 1, visible: true, opacity: 255 }];
  const activeLayerObj = layers.find((l) => l.id === engineState.activeLayer) || layers[layers.length - 1];
  const activeLayerOpacityPct = Math.round(((activeLayerObj?.opacity ?? 255) / 255) * 100);
  const canShareProcess = Boolean(engineState.exportable && typeof encodeDocument === 'function');

  const portraitSlider =
    activeParam === 'size'
      ? { min: 1, max: 64, value: width, onChange: (v) => setWidth(Number(v)) }
      : activeParam === 'opacity'
        ? { min: 10, max: 100, value: opacityPct, onChange: (v) => setOpacityPct(Number(v)) }
        : { min: 0, max: 100, value: smoothingPct, onChange: (v) => setSmoothingPct(Number(v)) };

  return (
    <section
      className={`studio-screen ${panelMode !== 'none' ? 'panel-open' : ''}`}
      aria-label="그리기 스튜디오"
    >
      <div className="draw-studio">
        {/* Always-visible Top Bar */}
        <header className="draw-topbar">
          <div className="draw-top-left">
            <button
              type="button"
              className="icon-btn"
              aria-label="닫기"
              disabled={saving}
              onClick={handleAttemptClose}
            >
              <X size={21} strokeWidth={1.75} />
            </button>
            <span className="draw-topic-label">{topic?.text || '그리기'}</span>
          </div>

          <div className="draw-always-actions">
            <button
              type="button"
              className="icon-btn"
              aria-label="되돌리기"
              title={undoTitle}
              disabled={saving || !engineState.canUndo}
              onClick={() => engineRef.current?.undo()}
            >
              <Undo2 size={20} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="다시 실행"
              title="다시 실행"
              disabled={saving || !engineState.canRedo}
              onClick={() => engineRef.current?.redo()}
            >
              <Redo2 size={20} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="btn-save"
              title="저장"
              disabled={saving || engineState.phase !== 'idle'}
              onClick={handleOpenSaveModal}
            >
              {saving ? '저장 중' : '저장'}
            </button>
          </div>
        </header>

        {/* Center 1:1 Canvas Stage */}
        <main className="draw-stage">
          {floatingNotice && (
            <div className="studio-floating-notice" role="status" aria-live="polite">
              {floatingNotice}
            </div>
          )}

          <div className="canvas-paper">
            <canvas
              ref={canvasRef}
              className="drawing-canvas"
              aria-label="그리기 캔버스"
              onContextMenu={(event) => event.preventDefault()}
            />

            {/* Eyedropper capture overlay */}
            {tool === 'eyedropper' && panelMode === 'none' && (
              <div
                className="canvas-overlay-layer eyedropper"
                role="button"
                tabIndex={0}
                aria-label="캔버스에서 색 추출"
                onPointerDown={(event) => {
                  event.preventDefault();
                  handleEyedropperPick(event);
                }}
              />
            )}

            {/* Trace photo drag overlay */}
            {panelMode === 'trace' && hasRefImage && trace.visible && (
              <div
                className="canvas-overlay-layer trace-drag"
                aria-label="참고 사진 위치 끌어서 옮기기"
                onPointerDown={handleTracePointerDown}
                onPointerMove={handleTracePointerMove}
                onPointerUp={handleTracePointerUp}
                onPointerCancel={handleTracePointerUp}
              >
                <span className="trace-drag-pill">사진을 끌어 옮겨보세요</span>
              </div>
            )}

            {engineState.phase === 'loading' && (
              <div className="stage-status-overlay" role="status">
                <div className="spinner" aria-hidden="true" />
                <span>그림을 불러오는 중…</span>
              </div>
            )}

            {loadError && (
              <div className="stage-status-overlay" role="alert">
                <strong>불러오지 못했어요</strong>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{loadError}</p>
                <button
                  type="button"
                  className="btn-subtle"
                  onClick={() => setReloadNonce((n) => n + 1)}
                >
                  <RefreshCw size={15} strokeWidth={1.75} />
                  다시 시도
                </button>
              </div>
            )}
          </div>
        </main>

        {/* Dock: normal controls OR Layers/Trace sub-panel */}
        <div className="draw-dock">
          {panelMode === 'none' && (
            <div className="draw-right-panel">
              <div className="draw-utils">
                <button
                  type="button"
                  className="util-chip"
                  onClick={() => setPanelMode('layers')}
                >
                  <Layers size={17} strokeWidth={1.75} />
                  <span>
                    레이어 <span className="num">{layers.length}/3</span>
                  </span>
                </button>

                <button
                  type="button"
                  className={`util-chip ${hasRefImage && trace.visible ? 'active' : ''}`}
                  onClick={() => setPanelMode('trace')}
                >
                  <ImageIcon size={17} strokeWidth={1.75} />
                  <span>
                    사진<span className="util-long"> 대고 그리기</span>
                  </span>
                </button>

                <button
                  type="button"
                  className="util-chip"
                  aria-label="확대 원위치"
                  onClick={() => engineRef.current?.resetView()}
                >
                  <Maximize2 size={16} strokeWidth={1.75} />
                  <span>
                    <span className="util-desktop-only">확대 </span>원위치
                    <span className="util-desktop-only num">
                      {' '}
                      · {Math.round((engineState.zoom || 1) * 100)}%
                    </span>
                  </span>
                </button>
              </div>

              <div className="draw-params">
                <div className="color-row" role="group" aria-label="색상 선택">
                  <label className="swatch-wheel-label" aria-label="색상 직접 고르기">
                    <span className="swatch-wheel" />
                    <input
                      type="color"
                      className="swatch-color-input"
                      value={color}
                      aria-label="사용자 색상 선택"
                      onChange={(event) => setColor(event.target.value)}
                    />
                  </label>
                  {SWATCHES.map((swatch) => {
                    const active = color.toLowerCase() === swatch.hex.toLowerCase();
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        className={`swatch-btn ${active ? 'active' : ''} ${swatch.hideLs ? 'extra-hide-ls' : ''}`}
                        aria-label={swatch.label}
                        aria-pressed={active}
                        onClick={() => setColor(swatch.hex)}
                      >
                        <span className="swatch-dot" style={{ background: swatch.hex }} />
                      </button>
                    );
                  })}
                </div>

                {/* Portrait compact parameter tabs + shared slider */}
                <div className="param-tabs" role="tablist" aria-label="브러시 세부 설정">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeParam === 'size'}
                    className={`param-tab ${activeParam === 'size' ? 'active' : ''}`}
                    onClick={() => setActiveParam('size')}
                  >
                    굵기 <span className="num">{width}px</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeParam === 'opacity'}
                    className={`param-tab ${activeParam === 'opacity' ? 'active' : ''}`}
                    onClick={() => setActiveParam('opacity')}
                  >
                    불투명 <span className="num">{opacityPct}%</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeParam === 'smooth'}
                    className={`param-tab ${activeParam === 'smooth' ? 'active' : ''}`}
                    onClick={() => setActiveParam('smooth')}
                  >
                    보정 <span className="num">{smoothingPct}%</span>
                  </button>
                </div>
                <div className="param-slider-single">
                  <input
                    className="studio-range"
                    type="range"
                    min={portraitSlider.min}
                    max={portraitSlider.max}
                    value={portraitSlider.value}
                    aria-label={
                      activeParam === 'size'
                        ? '굵기 조절'
                        : activeParam === 'opacity'
                          ? '불투명도 조절'
                          : '보정 조절'
                    }
                    onChange={(event) => portraitSlider.onChange(event.target.value)}
                  />
                </div>

                {/* Landscape & Desktop simultaneous sliders */}
                <div className="param-sliders-all">
                  <div className="slider-row">
                    <div className="slider-head">
                      <span>굵기</span>
                      <strong className="num">{width}px</strong>
                    </div>
                    <input
                      className="studio-range"
                      type="range"
                      min={1}
                      max={64}
                      value={width}
                      aria-label="굵기"
                      onChange={(event) => setWidth(Number(event.target.value))}
                    />
                  </div>
                  <div className="slider-row">
                    <div className="slider-head">
                      <span>불투명도</span>
                      <strong className="num">{opacityPct}%</strong>
                    </div>
                    <input
                      className="studio-range"
                      type="range"
                      min={10}
                      max={100}
                      value={opacityPct}
                      aria-label="불투명도"
                      onChange={(event) => setOpacityPct(Number(event.target.value))}
                    />
                  </div>
                  <div className="slider-row">
                    <div className="slider-head">
                      <span>보정</span>
                      <strong className="num">{smoothingPct}%</strong>
                    </div>
                    <input
                      className="studio-range"
                      type="range"
                      min={0}
                      max={100}
                      value={smoothingPct}
                      aria-label="보정"
                      onChange={(event) => setSmoothingPct(Number(event.target.value))}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Layers Panel */}
          {panelMode === 'layers' && (
            <aside className="studio-subpanel" aria-label="레이어 설정">
              <div className="sheet-handle" aria-hidden="true" />
              <div className="sheet-head">
                <div className="sheet-title-group">
                  <h2>레이어</h2>
                  <span className="num">{layers.length} / 3 · 최대 3개</span>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="레이어 패널 닫기"
                  onClick={() => setPanelMode('none')}
                >
                  <X size={20} strokeWidth={1.75} />
                </button>
              </div>

              <div className="layer-list">
                {[...layers].reverse().map((layer) => {
                  const realIndex = layers.findIndex((l) => l.id === layer.id);
                  const isActive = layer.id === engineState.activeLayer;
                  const pct = Math.round(((layer.opacity ?? 255) / 255) * 100);
                  return (
                    <div
                      key={layer.id}
                      className={`layer-row ${isActive ? 'active' : ''} ${layer.visible ? '' : 'is-hidden'}`}
                    >
                      <button
                        type="button"
                        className="layer-info"
                        onClick={() => engineRef.current?.selectLayer(layer.id)}
                      >
                        <strong>레이어 {layer.id}</strong>
                        <span className="num">
                          {isActive ? `선택 · ${pct}%` : `${pct}%`}
                        </span>
                      </button>

                      <div className="layer-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`레이어 ${layer.id} 위로 이동`}
                          disabled={realIndex >= layers.length - 1}
                          onClick={() => engineRef.current?.moveLayer(layer.id, realIndex + 1)}
                        >
                          <ArrowUp size={16} strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`레이어 ${layer.id} 아래로 이동`}
                          disabled={realIndex <= 0}
                          onClick={() => engineRef.current?.moveLayer(layer.id, realIndex - 1)}
                        >
                          <ArrowDown size={16} strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`레이어 ${layer.id} 표시 전환`}
                          aria-pressed={layer.visible}
                          onClick={() =>
                            engineRef.current?.setLayer(layer.id, { visible: !layer.visible })
                          }
                        >
                          {layer.visible ? (
                            <Eye size={17} strokeWidth={1.75} />
                          ) : (
                            <EyeOff size={17} strokeWidth={1.75} />
                          )}
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger"
                          aria-label={`레이어 ${layer.id} 삭제`}
                          disabled={layers.length <= 1}
                          onClick={() => engineRef.current?.removeLayer(layer.id)}
                        >
                          <Trash2 size={16} strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="slider-row">
                <div className="slider-head">
                  <span>선택 레이어 불투명도</span>
                  <strong className="num">{activeLayerOpacityPct}%</strong>
                </div>
                <LayerOpacity
                  key={activeLayerObj?.id}
                  value={activeLayerOpacityPct}
                  onCommit={(pct) =>
                    activeLayerObj &&
                    engineRef.current?.setLayer(activeLayerObj.id, { opacity: Math.round((pct / 100) * 255) })
                  }
                />
              </div>

              <div className="sheet-footer">
                <button
                  type="button"
                  className="btn-subtle layer-add-btn"
                  disabled={layers.length >= 3}
                  onClick={() => engineRef.current?.addLayer()}
                >
                  <Plus size={16} strokeWidth={1.75} />
                  {layers.length >= 3 ? '최대 (3/3)' : `추가 (${layers.length}/3)`}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setClearConfirmOpen(true)}
                >
                  비우기
                </button>
                <button
                  type="button"
                  className="btn-primary compact"
                  onClick={() => setPanelMode('none')}
                >
                  완료
                </button>
              </div>
            </aside>
          )}

          {/* Photo Trace Panel (NO rotation, drag to move on canvas) */}
          {panelMode === 'trace' && (
            <aside className="studio-subpanel" aria-label="사진 대고 그리기 설정">
              <div className="sheet-handle" aria-hidden="true" />
              <div className="sheet-head">
                <div className="sheet-title-group">
                  <h2>사진 대고 그리기</h2>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="사진 대고 그리기 닫기"
                  onClick={() => setPanelMode('none')}
                >
                  <X size={20} strokeWidth={1.75} />
                </button>
              </div>

              <input
                ref={traceFileRef}
                type="file"
                accept="image/*"
                aria-label="참고 사진 파일 선택"
                onChange={handleTraceFile}
                hidden
              />

              {!hasRefImage ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                    참고할 사진을 올리면 캔버스 위에 겹쳐 놓고 끌어 옮기며 대고 그릴 수 있어요.
                  </p>
                  <button
                    type="button"
                    className="btn-primary compact"
                    onClick={() => traceFileRef.current?.click()}
                  >
                    <ImageIcon size={17} strokeWidth={1.75} />
                    참고 사진 고르기
                  </button>
                </div>
              ) : (
                <>
                  <div className="toggle-row">
                    <div className="toggle-row-text">
                      <strong>참고 사진 표시</strong>
                      <span>캔버스에서 사진을 끌어 위치를 옮길 수 있어요</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={trace.visible}
                      aria-label="참고 사진 표시"
                      className="switch-btn"
                      onClick={() => setTrace((prev) => ({ ...prev, visible: !prev.visible }))}
                    >
                      <span className="switch-track">
                        <span className="switch-knob" />
                      </span>
                    </button>
                  </div>

                  <div className="slider-row">
                    <div className="slider-head">
                      <span>사진 불투명도</span>
                      <strong className="num">{Math.round(trace.opacity * 100)}%</strong>
                    </div>
                    <input
                      className="studio-range"
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(trace.opacity * 100)}
                      aria-label="사진 불투명도"
                      onChange={(event) =>
                        setTrace((prev) => ({ ...prev, opacity: Number(event.target.value) / 100 }))
                      }
                    />
                  </div>

                  <div className="slider-row">
                    <div className="slider-head">
                      <span>사진 크기</span>
                      <strong className="num">{Math.round(trace.scale * 100)}%</strong>
                    </div>
                    <input
                      className="studio-range"
                      type="range"
                      min={50}
                      max={180}
                      value={Math.round(trace.scale * 100)}
                      aria-label="사진 크기"
                      onChange={(event) =>
                        setTrace((prev) => ({ ...prev, scale: Number(event.target.value) / 100 }))
                      }
                    />
                  </div>

                  <div className="trace-actions-row">
                    <button
                      type="button"
                      className="btn-subtle"
                      onClick={() =>
                        setTrace((prev) => ({
                          ...computeInitialTrace(traceImageRef.current),
                          visible: prev.visible,
                        }))
                      }
                    >
                      위치 초기화
                    </button>
                    <button
                      type="button"
                      className="btn-subtle"
                      onClick={() => traceFileRef.current?.click()}
                    >
                      사진 바꾸기
                    </button>
                    <button
                      type="button"
                      className="btn-danger-soft"
                      onClick={handleRemoveTrace}
                    >
                      제거
                    </button>
                  </div>
                </>
              )}

              <div className="trace-note">
                <Info size={16} strokeWidth={1.75} style={{ flexShrink: 0 }} />
                <span>참고 사진은 그릴 때만 보이며 저장할 때 포함되지 않아요.</span>
              </div>

              <div className="sheet-footer" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn-primary compact"
                  onClick={() => setPanelMode('none')}
                >
                  완료
                </button>
              </div>
            </aside>
          )}

          {/* 8 Drawing Tools Strip */}
          <div className="tool-strip" role="toolbar" aria-label="그리기 도구">
            {TOOLS.map(({ id, label, icon: Icon }) => {
              const active = tool === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`tool-btn ${active ? 'active' : ''}`}
                  aria-pressed={active}
                  onClick={() => {
                    if (panelMode !== 'none') setPanelMode('none');
                    handleSelectTool(id);
                  }}
                >
                  <Icon size={18} strokeWidth={1.75} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Save Modal */}
      <Modal
        open={saveOpen}
        title="그림 저장하기"
        ariaLabel="그림 저장하기"
        onClose={() => !saving && setSaveOpen(false)}
        disableClose={saving}
        footer={
          <>
            <button
              type="button"
              className="btn-subtle"
              disabled={saving}
              onClick={() => setSaveOpen(false)}
            >
              취소
            </button>
            {saveError && (
              <button
                type="button"
                className="btn-subtle"
                disabled={saving}
                onClick={handleDownloadRescue}
              >
                <Download size={15} strokeWidth={1.75} />
                이미지 저장
              </button>
            )}
            {saveError?.code !== 'DRAWING_LOCKED' && (
              <button
                type="button"
                className="btn-primary compact"
                disabled={saving}
                onClick={handleConfirmSave}
              >
                {saving ? '올리는 중…' : saveError ? '다시 시도' : '저장하기'}
              </button>
            )}
          </>
        }
      >
        <div className="toggle-row">
          <div className="toggle-row-text">
            <strong>그리는 과정 공개</strong>
            <span>지운 선도 재생에 보일 수 있어요</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={canShareProcess ? shareProcess : false}
            aria-label="그리는 과정 공개"
            className="switch-btn"
            disabled={saving || !canShareProcess}
            onClick={() => setShareProcess((v) => !v)}
          >
            <span className="switch-track">
              <span className="switch-knob" />
            </span>
          </button>
        </div>

        {!canShareProcess && (
          <div className="inline-alert neutral">
            <span>이미지를 불러왔거나 획 수가 많아 완성 그림만 저장돼요.</span>
          </div>
        )}

        {saveError && (
          <div className="inline-alert error" role="alert">
            <span>{saveError.message}</span>
          </div>
        )}
      </Modal>

      {/* Unsaved changes confirm */}
      <ConfirmDialog
        open={discardConfirmOpen}
        title="저장하지 않고 닫을까요?"
        message="지금 닫으면 저장하지 않은 변경 내용이 사라져요."
        confirmLabel="닫기"
        cancelLabel="계속 그리기"
        danger
        onConfirm={async () => {
          if (draftKey) await drafts?.remove?.(draftKey).catch(() => {});
          setDiscardConfirmOpen(false);
          onClose?.();
        }}
        onCancel={() => setDiscardConfirmOpen(false)}
      />

      {/* Clear canvas confirm */}
      <ConfirmDialog
        open={clearConfirmOpen}
        title="선택 레이어를 비울까요?"
        message={`레이어 ${activeLayerObj?.id ?? 1}의 그림을 모두 지워요. 되돌리기로 복구할 수 있습니다.`}
        confirmLabel="비우기"
        danger
        onConfirm={() => {
          if (activeLayerObj) engineRef.current?.clear(activeLayerObj.id);
          setClearConfirmOpen(false);
        }}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </section>
  );
}
