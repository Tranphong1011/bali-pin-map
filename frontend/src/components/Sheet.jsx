import { useEffect, useRef } from 'react';

const SNAPS = ['peek', 'half', 'full'];
export const HALF_RATIO = 0.48;
const TOP_GAP = 68; // room left for the floating search bar

const cssHeight = (snap, peek) => ({
  peek: `calc(${peek}px + env(safe-area-inset-bottom))`,
  half: `${HALF_RATIO * 100}dvh`,
  full: `calc(100dvh - ${TOP_GAP}px - env(safe-area-inset-top))`,
}[snap]);

/**
 * Draggable bottom sheet for phones, with 3 heights: peek / half / full.
 * Drag from the header at any time, from anywhere while peeking, or pull the content down when it is scrolled to the top.
 */
export default function Sheet({ snap, onSnap, peek, head, children }) {
  const ref = useRef();
  const content = useRef();
  const latest = useRef();
  latest.current = { snap, onSnap, peek };

  useEffect(() => {
    const el = ref.current;
    let g = null;

    const start = (e) => {
      const t = e.touches[0];
      g = e.touches.length > 1 || e.target.closest('textarea, select') ? null : {
        x: t.clientX, y: t.clientY, h: el.offsetHeight, drag: false,
        inHead: !!e.target.closest('.sheet-head, .d-bar, .ref-head'),
        atTop: content.current.scrollTop <= 0,
        lastY: t.clientY, lastT: e.timeStamp, v: 0,
      };
    };

    const move = (e) => {
      if (!g) return;
      const t = e.touches[0];
      const dy = t.clientY - g.y;
      if (!g.drag) {
        if (Math.hypot(t.clientX - g.x, dy) < 4) return;
        const vertical = Math.abs(dy) > Math.abs(t.clientX - g.x);
        const wants = g.inHead || latest.current.snap === 'peek' || (g.atTop && dy > 0);
        if (!vertical || !wants || !e.cancelable) {
          g = null; // let the browser scroll
          return;
        }
        g.drag = true;
        el.style.transition = 'none';
      }
      e.preventDefault();
      if (e.timeStamp > g.lastT) g.v = (t.clientY - g.lastY) / (e.timeStamp - g.lastT);
      g.lastY = t.clientY;
      g.lastT = e.timeStamp;
      const max = window.innerHeight - TOP_GAP;
      el.style.height = `${Math.max(60, Math.min(max, g.h - dy))}px`;
    };

    const end = () => {
      if (!g?.drag) {
        g = null;
        return;
      }
      const h = el.offsetHeight;
      const px = [latest.current.peek, window.innerHeight * HALF_RATIO, window.innerHeight - TOP_GAP];
      let i;
      if (g.v > 0.4) i = Math.max(0, px.filter((p) => p < h - 8).length - 1); // flick down
      else if (g.v < -0.4) i = Math.min(2, px.filter((p) => p <= h + 8).length); // flick up
      else i = px.reduce((best, p, k) => (Math.abs(p - h) < Math.abs(px[best] - h) ? k : best), 0);
      g = null;
      el.style.transition = '';
      el.style.height = cssHeight(SNAPS[i], latest.current.peek);
      latest.current.onSnap(SNAPS[i]);
    };

    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);

  return (
    <aside ref={ref} className={`sheet ${snap}`} style={{ height: cssHeight(snap, peek) }}>
      <div className="sheet-head">
        <button type="button" className="sheet-handle" aria-label="Expand or collapse the panel"
          onClick={() => onSnap(snap === 'half' ? 'full' : 'half')}><span /></button>
        {head}
      </div>
      <div className="scroll" ref={content}
        onFocus={(e) => e.target.matches('input:not([type=checkbox]), textarea') && onSnap('full')}>
        {children}
      </div>
    </aside>
  );
}
