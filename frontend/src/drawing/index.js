import { board, compose } from './render.js';
import { header, history, validateStroke } from './history.js';
import { collect, smooth } from './input.js';
import { view, inverse, pair, pinch } from './viewport.js';

export function createDrawingEngine({ surface, onState = () => {} }) {
  const mask = board(),
    scratch = board(),
    display = surface.getContext('2d', { willReadFrequently: true });
  let h = history(mask),
    active = 1,
    phase = 'idle',
    clean = 0,
    session = 0,
    dead = false;
  let tool = { tool: 'pen', rgb: '#202124', width: 8, opacity: 255, smoothing: 0.5, usePressure: true };
  let rect, v, stroke, gesture, frame;
  const pointers = new Map();
  const ready = () => !dead && phase === 'idle';
  const local = (e) => [e.clientX - rect.left, e.clientY - rect.top];
  const xy = (e) => inverse(v, local(e));
  function commands() {
    if (!stroke) return [];
    const { brush, smoothing, parts } = stroke;
    return parts.map((raw) => ({ ...brush, points: smooth(raw, smoothing) }));
  }
  function draw() {
    cancelAnimationFrame(frame);
    frame = null;
    if (dead || !rect.width || !rect.height) return;
    const sx = surface.width / rect.width,
      sy = surface.height / rect.height;
    display.resetTransform();
    display.clearRect(0, 0, surface.width, surface.height);
    display.setTransform(sx * v.s, 0, 0, sy * v.s, sx * v.x, sy * v.y);
    compose(display, h.layers, commands(), mask, scratch);
  }
  function update() {
    if (dead) return;
    if (!h.layers.some((l) => l.id === active)) active = h.layers.at(-1).id;
    if (phase === 'drawing') frame ??= requestAnimationFrame(draw);
    else draw();
    onState({
      phase,
      canUndo: ready() && h.cursor > 0,
      canRedo: ready() && h.canRedo,
      layers: h.layers.map(({ id, visible, opacity }) => ({ id, visible, opacity })),
      activeLayer: active,
      zoom: v.z,
      dirty: h.cursor !== clean,
      exportable: h.exportable,
    });
  }
  function push(s, joined) {
    h.push(s, joined);
    if (h.cursor <= clean) clean = -1;
  }
  function finish() {
    commands().forEach((s, index) => push(s, index > 0));
    stroke = null;
  }
  function resize() {
    const r = surface.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio, 1536 / Math.max(r.width, r.height));
    const w = Math.max(1, Math.round(r.width * scale)),
      height = Math.max(1, Math.round(r.height * scale));
    if (
      rect &&
      ['left', 'top', 'width', 'height'].every((k) => r[k] === rect[k]) &&
      surface.width === w &&
      surface.height === height
    )
      return;
    if (stroke || gesture) {
      finish();
      gesture = null;
      phase = 'gesture';
    }
    const center = v?.s ? inverse(v, [rect.width / 2, rect.height / 2]) : [512, 512];
    rect = r;
    const z = v?.z ?? 1,
      s = (Math.min(r.width, r.height) * z) / 1024;
    v = view(r.width, r.height, z, (512 - center[0]) * s, (512 - center[1]) * s);
    surface.width = w;
    surface.height = height;
    update();
  }
  function down(e) {
    if (e.button !== 0 || !['idle', 'drawing', 'gesture'].includes(phase)) return;
    resize();
    if (!v.s) return;
    if (e.isTrusted) surface.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { type: e.pointerType, pos: local(e) });
    if (phase === 'gesture' || stroke?.type === 'pen') return;
    if (stroke && e.pointerType !== 'pen') {
      if (e.pointerType === 'touch' && stroke.type === 'touch' && pointers.size === 2) {
        stroke = null;
        phase = 'gesture';
        gesture = { start: positions(), v };
        update();
      }
      return;
    }
    const { smoothing, usePressure, ...settings } = tool;
    stroke = {
      id: e.pointerId,
      type: e.pointerType,
      pressure: usePressure && e.pointerType === 'pen',
      start: e.timeStamp,
      parts: [],
      smoothing,
      brush: {
        ...settings,
        op: 'stroke',
        layer: active,
        seed: crypto.getRandomValues(new Uint32Array(1))[0],
      },
    };
    collect(stroke, e, xy);
    phase = 'drawing';
    update();
  }
  const positions = () => pair([...pointers.values()].map((p) => p.pos));
  function move(e) {
    const ptr = pointers.get(e.pointerId);
    if (!ptr) return;
    resize();
    ptr.pos = local(e);
    if (gesture && pointers.size === 2) {
      v = pinch(rect.width, rect.height, gesture.start, gesture.v, positions());
      update();
    } else if (stroke?.id === e.pointerId) {
      collect(stroke, e, xy);
      frame ??= requestAnimationFrame(draw);
    }
  }
  function end(e) {
    if (!pointers.has(e.pointerId)) return;
    if (e.type === 'pointerup') resize();
    pointers.delete(e.pointerId);
    if (gesture) gesture = null;
    if (stroke?.id === e.pointerId) {
      if (e.type === 'pointerup') {
        collect(stroke, e, xy);
        finish();
      } else stroke = null;
    }
    if (!stroke) phase = pointers.size ? 'gesture' : 'idle';
    update();
  }
  const listeners = [];
  function listen(target, type, fn) {
    if (!target) return;
    target.addEventListener(type, fn, true);
    listeners.push(() => target.removeEventListener(type, fn, true));
  }
  listen(surface, 'pointerdown', down);
  listen(surface, 'pointermove', move);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(surface, name, end);
  for (const target of [window, window.visualViewport])
    for (const type of ['resize', 'scroll']) listen(target, type, resize);
  const observer = new ResizeObserver(resize);
  observer.observe(surface);
  resize();
  function begin() {
    if (dead || phase === 'saving') throw new Error('Engine unavailable');
    pointers.clear();
    stroke = gesture = null;
    phase = 'loading';
    update();
    return ++session;
  }
  function replace(next) {
    h = next;
    active = h.layers.at(-1).id;
    clean = h.cursor;
    v = view(rect.width, rect.height);
    phase = 'idle';
    update();
  }
  function edit(op, layer, fields = {}) {
    if (!ready()) return;
    push({ ...fields, op, layer });
    if (op === 'layer-add') active = layer;
    update();
    return layer;
  }
  function step(delta) {
    if (!ready()) return;
    h.step(delta);
    update();
  }
  return {
    setTool(options) {
      const next = { ...tool, ...options };
      if (options.tool && options.tool !== tool.tool && options.opacity === undefined)
        next.opacity = options.tool === 'highlighter' ? 82 : 255;
      validateStroke({ ...next, seed: 0, points: [[0, 0, 0, 0]] });
      if (!(next.smoothing >= 0 && next.smoothing <= 1)) throw new RangeError('Invalid smoothing');
      tool = next;
    },
    undo: () => step(-1),
    redo: () => step(1),
    clear: (id = null) => edit('clear', id),
    addLayer: () => edit('layer-add', h.next, { index: h.layers.length }),
    removeLayer: (id) => edit('layer-remove', id),
    moveLayer: (id, index) => edit('layer-move', id, { index }),
    setLayer: (id, fields) => edit('layer-set', id, fields),
    selectLayer(id) {
      if (ready() && h.layers.some((l) => l.id === id)) {
        active = id;
        update();
      }
    },
    resetView() {
      if (ready()) {
        v = view(rect.width, rect.height);
        update();
      }
    },
    async loadImage(source) {
      const id = begin();
      let url;
      try {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.src = source instanceof Blob ? (url = URL.createObjectURL(source)) : source;
        await image.decode();
        if (id === session) replace(history(mask, board(image).canvas));
      } catch (err) {
        if (id === session) {
          phase = 'error';
          update();
          throw err;
        }
      } finally {
        if (url) URL.revokeObjectURL(url);
      }
    },
    loadDocument(doc) {
      begin();
      try {
        if (!Object.keys(header).every((k) => doc[k] === header[k]) || !Array.isArray(doc.ops))
          throw new Error('Unsupported drawing document');
        const next = history(mask);
        for (const op of structuredClone(doc.ops)) next.push(op);
        replace(next);
      } catch (err) {
        phase = 'error';
        update();
        throw err;
      }
    },
    toDocument: () => h.document(),
    async toBlob() {
      if (!ready()) throw new Error('Drawing is busy');
      phase = 'saving';
      update();
      try {
        const out = board();
        compose(out, h.layers);
        return await new Promise((resolve, reject) =>
          out.canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed'))),
            'image/png',
          ),
        );
      } finally {
        phase = 'idle';
        update();
      }
    },
    destroy() {
      dead = true;
      session++;
      observer.disconnect();
      listeners.forEach((fn) => fn());
      cancelAnimationFrame(frame);
    },
  };
}
