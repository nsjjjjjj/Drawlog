import { useEffect, useRef, useState } from 'react';
import { Brush, Eraser, Highlighter, Redo2, Save, Trash2, Undo2, X } from 'lucide-react';
import { request } from './apiClient.js';
import { drawingImageUrl } from './utils.js';

import { createDrawingEngine } from './drawing/index.js';

export default function DrawingModal({ auth, onAuth, groupId, existingDrawing, onClose, onSaved }) {
  const canvasRef = useRef(null);
  const engine = useRef(null);
  const [state, setState] = useState({ phase: 'loading' });
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const imageUrl = drawingImageUrl(existingDrawing);
  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState('#202124');
  const [size, setSize] = useState(8);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const current = createDrawingEngine({ surface: canvasRef.current, onState: setState });
    engine.current = current;
    setError('');
    if (imageUrl) current.loadImage(imageUrl).catch(err => {
      if (engine.current === current) setError(err.message || '이미지를 불러오지 못했습니다.');
    });
    return () => {
      engine.current = null;
      current.destroy();
    };
  }, [existingDrawing?.id, imageUrl, retry]);

  useEffect(() => {
    engine.current.setTool({
      tool, rgb: color, width: tool === 'highlighter' ? size * 1.8 : size,
    });
  }, [tool, color, size, existingDrawing?.id, imageUrl, retry]);

  async function save() {
    if (saving || state.phase !== 'idle') return;
    setSaving(true);
    try {
      const blob = await engine.current.toBlob();
      if (!blob) throw new Error('이미지를 만들지 못했습니다.');
      const formData = new FormData();
      formData.append('image', blob, blob.type === 'image/png' ? 'drawing.png' : 'drawing.webp');
      await request(`/groups/${groupId}/drawings/today`, {
        method: existingDrawing ? 'PUT' : 'POST',
        body: formData,
      }, auth, onAuth);
      onSaved();
      onClose();
    } catch (err) {
      alert(err.message || '저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  const { canUndo, canRedo, phase } = state;

  return (
    <div className="modal-backdrop">
      <section className="draw-modal">
        <div className="modal-header">
          <h2>{existingDrawing ? '내 그림 수정' : '내 그림 그리기'}</h2>
          <button className="submit" title="저장" onClick={save} disabled={saving || phase !== 'idle'}><Save size={18} /> {saving ? '저장 중' : '저장'}</button>
          <button disabled={saving} title="닫기" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="toolbar" inert={saving ? '' : undefined}>
          <button title="펜" className={tool === 'pen' ? 'active' : ''} onClick={() => setTool('pen')}><Brush size={18} /></button>
          {Object.entries({ pencil: '연필', marker: '마커', watercolor: '수채', fill: '채우기' }).map(([id, label]) => (
            <button key={id} title={label} className={tool === id ? 'active' : ''} onClick={() => setTool(id)}>{label}</button>
          ))}
          <button title="형광펜" className={tool === 'highlighter' ? 'active' : ''} onClick={() => setTool('highlighter')}><Highlighter size={18} /></button>
          <button title="지우개" className={tool === 'eraser' ? 'active' : ''} onClick={() => setTool('eraser')}><Eraser size={18} /></button>
          <button title="뒤로" disabled={!canUndo} onClick={() => engine.current.undo()}><Undo2 size={18} /></button>
          <button title="앞으로" disabled={!canRedo} onClick={() => engine.current.redo()}><Redo2 size={18} /></button>
          <input title="색상" type="color" value={color} onChange={(event) => setColor(event.target.value)} />
          <input title="굵기" type="range" min="2" max="36" value={size} onChange={(event) => setSize(Number(event.target.value))} />
          <span className="size-chip">{size}px</span>
          <button title="전체 지우기" onClick={() => engine.current.clear()}><Trash2 size={18} /></button>
          <button onClick={() => engine.current.resetView()}>원위치</button>
        </div>
        <div className="canvas-viewport">
          <canvas ref={canvasRef} className="drawing-canvas" inert={saving ? '' : undefined}
            onContextMenu={event => event.preventDefault()} />
          {error && <div role="alert">{error} <button onClick={() => setRetry(n => n + 1)}>다시 시도</button></div>}
          {phase === 'loading' && <div role="status">불러오는 중</div>}
        </div>
      </section>
    </div>
  );
}
