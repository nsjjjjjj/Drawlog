import { useEffect, useRef } from 'react';
import { ChevronLeft, X } from 'lucide-react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export default function Modal({
  open,
  title,
  ariaLabel,
  onClose,
  onBack,
  disableClose = false,
  footer = null,
  children,
}) {
  const panelRef = useRef(null);
  const prevFocusRef = useRef(null);
  // Read through a ref: callers pass new functions on every render, and re-running the effect would steal focus while typing.
  const closeRef = useRef(null);
  closeRef.current = disableClose ? null : onClose;

  useEffect(() => {
    if (!open) return undefined;
    prevFocusRef.current = document.activeElement;
    const panel = panelRef.current;

    const focusInitial = () => {
      if (!panel) return;
      const first = panel.querySelector(FOCUSABLE);
      if (first) first.focus();
      else panel.focus();
    };
    const raf = requestAnimationFrame(focusInitial);

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (closeRef.current) {
          event.stopPropagation();
          closeRef.current();
        }
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const nodes = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!nodes.length) {
        event.preventDefault();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      const prev = prevFocusRef.current;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        prev.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !disableClose) onClose?.();
      }}
    >
      <section
        ref={panelRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || title}
        tabIndex={-1}
      >
        <header className="modal-header">
          <div className="modal-header-left">
            {onBack && (
              <button type="button" className="icon-btn" aria-label="뒤로" onClick={onBack}>
                <ChevronLeft size={20} strokeWidth={1.75} />
              </button>
            )}
            <h2>{title}</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="닫기"
            disabled={disableClose}
            onClick={onClose}
          >
            <X size={20} strokeWidth={1.75} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-footer">{footer}</footer>}
      </section>
    </div>
  );
}
