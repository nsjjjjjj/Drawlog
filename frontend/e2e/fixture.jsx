import { createDrawingEngine } from '../src/drawing/index.js';
if (location.search === '?modal') {
  await import('../src/styles/tokens.css');
  const { createRoot } = await import('react-dom/client');
  const { default: Studio } = await import('../src/screens/Studio.jsx');
  createRoot(document.body.appendChild(document.createElement('main'))).render(
    <Studio
      me={{ id: 'u0', nickname: '테스트' }}
      group={{ id: 1, name: '테스트 그룹' }}
      topic={{ id: 1, text: '비 오는 날의 고양이' }}
      today="2027-01-10"
      undoTitle="뒤로"
      onClose={() => {}}
      onSaved={() => {}}
    />,
  );
} else {
  const c = document.body.appendChild(document.createElement('canvas'));
  c.style.cssText = 'width:90vmin;height:90vmin;touch-action:none';
  window.c = c;
  window.engine = createDrawingEngine({ surface: c, onState: (s) => (window.state = s) });
  window.fire = (type, x, y, id = 1, pointerType = 'touch', pressure = 0.5) => {
    const r = c.getBoundingClientRect();
    c.dispatchEvent(
      new PointerEvent(type === 'lostpointercapture' ? type : 'pointer' + type, {
        pointerId: id,
        pointerType,
        clientX: r.left + x * r.width,
        clientY: r.top + y * r.height,
        pressure,
        button: 0,
      }),
    );
  };
  window.line = (y, n = 2) => {
    fire('down', 0.1, y);
    for (let i = 1; i <= n; i++) fire('move', 0.1 + (0.8 * i) / n, y);
    fire('up', 0.9, y);
  };
  window.pixel = (x, y) =>
    Array.from(
      c.getContext('2d').getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data,
    );
  window.zoom = () => {
    fire('down', 0.35, 0.5);
    fire('down', 0.65, 0.5, 2);
    fire('move', 0.2, 0.5);
    fire('move', 0.8, 0.5, 2);
    fire('up', 0.2, 0.5);
    fire('up', 0.8, 0.5, 2);
  };
}
