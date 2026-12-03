import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';

export type ResizeEdge = 'left' | 'top' | 'top-left';

const MIN_WIDTH = 340;
const MIN_HEIGHT = 420;
const EDGE_GUTTER = 16;
const TOP_CLEARANCE = 12;
const DOCK_CLEARANCE = 96;

/** Resize the floating chat panel from its left edge, top edge, or top-left corner. */
export function useChatResize(panel: RefObject<HTMLElement | null>) {
  const session = useRef<{
    id: number;
    edge: ResizeEdge;
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
    fixedRight: number;
    fixedBottom: number;
    positionedByLeftTop: boolean;
  } | null>(null);
  const resized = useRef(false);

  function clampAndApply(
    nextWidth: number,
    nextHeight: number,
    fixedRight: number,
    fixedBottom: number,
    positionedByLeftTop: boolean,
  ) {
    const node = panel.current;
    const parent = node?.parentElement;
    if (!node || !parent || node.hidden) return;
    const bounds = parent.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    const scale = rect.width / node.offsetWidth || 1;

    const minW = Math.min(MIN_WIDTH, Math.max(260, bounds.width - EDGE_GUTTER * 2));
    const minH = Math.min(MIN_HEIGHT, Math.max(280, bounds.height - DOCK_CLEARANCE));
    const maxW = Math.max(minW, fixedRight - EDGE_GUTTER);
    const maxH = Math.max(
      minH,
      Math.min(fixedBottom - TOP_CLEARANCE, bounds.height - DOCK_CLEARANCE),
    );

    const width = Math.max(minW, Math.min(nextWidth, maxW));
    const height = Math.max(minH, Math.min(nextHeight, maxH));

    node.style.width = `${width / scale}px`;
    node.style.height = `${height / scale}px`;
    node.style.animation = 'none';

    if (positionedByLeftTop) {
      const left = Math.max(EDGE_GUTTER, fixedRight - width);
      const top = Math.max(TOP_CLEARANCE, fixedBottom - height);
      node.style.left = `${left / scale}px`;
      node.style.top = `${top / scale}px`;
      node.style.right = 'auto';
      node.style.bottom = 'auto';
    }
  }

  useEffect(() => {
    const node = panel.current;
    const parent = node?.parentElement;
    if (!node || !parent) return;

    const observer = new ResizeObserver(() => {
      if (!resized.current || node.hidden || session.current) return;
      const a = node.getBoundingClientRect();
      const b = parent.getBoundingClientRect();
      const positionedByLeftTop = Boolean(node.style.left && node.style.left !== 'auto');
      clampAndApply(
        a.width,
        a.height,
        a.right - b.left,
        a.bottom - b.top,
        positionedByLeftTop,
      );
    });

    observer.observe(parent);
    return () => observer.disconnect();
  }, [panel]);

  function onHandlePointerDown(edge: ResizeEdge, event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    const node = panel.current;
    const parent = node?.parentElement;
    if (!node || !parent) return;

    const bounds = parent.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    const positionedByLeftTop = Boolean(node.style.left && node.style.left !== 'auto');

    session.current = {
      id: event.pointerId,
      edge,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: rect.width,
      startHeight: rect.height,
      fixedRight: rect.right - bounds.left,
      fixedBottom: rect.bottom - bounds.top,
      positionedByLeftTop,
    };

    event.currentTarget.setPointerCapture(event.pointerId);
    node.dataset.resizing = 'true';
    event.stopPropagation();
    event.preventDefault();
  }

  function onHandlePointerMove(event: PointerEvent<HTMLElement>) {
    const active = session.current;
    if (!active || active.id !== event.pointerId) return;

    resized.current = true;
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;

    const nextWidth =
      active.edge === 'left' || active.edge === 'top-left'
        ? active.startWidth - dx
        : active.startWidth;
    const nextHeight =
      active.edge === 'top' || active.edge === 'top-left'
        ? active.startHeight - dy
        : active.startHeight;

    clampAndApply(
      nextWidth,
      nextHeight,
      active.fixedRight,
      active.fixedBottom,
      active.positionedByLeftTop,
    );
  }

  function finish(event: PointerEvent<HTMLElement>) {
    if (session.current?.id !== event.pointerId) return;
    session.current = null;
    if (panel.current) {
      delete panel.current.dataset.resizing;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function getHandleProps(edge: ResizeEdge) {
    return {
      onPointerDown: (event: PointerEvent<HTMLElement>) => onHandlePointerDown(edge, event),
      onPointerMove: onHandlePointerMove,
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
    };
  }

  return { getHandleProps };
}
