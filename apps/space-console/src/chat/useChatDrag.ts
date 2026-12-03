import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';

/** Move the bottom-right chat panel inside the desktop bounds via its header. */
export function useChatDrag(panel: RefObject<HTMLElement | null>) {
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const moved = useRef(false);

  function place(left: number, top: number) {
    const node = panel.current;
    const parent = node?.parentElement;
    if (!node || !parent || node.hidden) return;
    const bounds = parent.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    const scale = rect.width / node.offsetWidth || 1;
    const x = Math.max(0, Math.min(left, Math.max(0, bounds.width - rect.width)));
    const y = Math.max(0, Math.min(top, Math.max(0, bounds.height - rect.height)));
    Object.assign(node.style, {
      left: `${x / scale}px`,
      top: `${y / scale}px`,
      right: 'auto',
      bottom: 'auto',
      animation: 'none',
    });
  }

  useEffect(() => {
    const node = panel.current;
    const parent = node?.parentElement;
    if (!node || !parent) return;
    const observer = new ResizeObserver(() => {
      if (!moved.current || node.hidden) return;
      const a = node.getBoundingClientRect();
      const b = parent.getBoundingClientRect();
      place(a.left - b.left, a.top - b.top);
    });
    observer.observe(parent);
    observer.observe(node);
    return () => observer.disconnect();
  }, [panel]);

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    const target = event.target as Element;
    if (
      !target.closest('.chat-header') ||
      target.closest('button,input,textarea,a,[role="button"]')
    ) {
      return;
    }
    const node = event.currentTarget;
    const parent = node.parentElement;
    if (!parent) return;
    const a = node.getBoundingClientRect();
    const b = parent.getBoundingClientRect();
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: a.left - b.left,
      top: a.top - b.top,
    };
    node.setPointerCapture(event.pointerId);
    node.dataset.dragging = 'true';
    event.preventDefault();
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    moved.current = true;
    place(active.left + event.clientX - active.x, active.top + event.clientY - active.y);
  }

  function finish(event: PointerEvent<HTMLElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    delete event.currentTarget.dataset.dragging;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: finish,
    onPointerCancel: finish,
    onLostPointerCapture: finish,
  };
}
