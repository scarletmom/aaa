'use client';

import { forwardRef, type KeyboardEvent, type PointerEvent, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { clock, readThumbnails } from '@/lib/frames';
import MarkerLoop from './MarkerLoop';

const FRAME_HEIGHT = 80;
const GAP = 4;
const DRAG_THRESHOLD = 4;

export interface FilmStripHandle {
  moveTo: (seconds: number, smooth?: boolean) => void;
}

interface FilmStripProps {
  src: string;
  duration: number;
  aspect: number;
  startAt: number | null;
  time: number;
  /** The film moved under the loop, by hand or through moveTo. */
  onMove: (seconds: number) => void;
  /** The visitor took hold of the film. */
  onGrab: () => void;
}

const prefersStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The clip as film that slides under a fixed loop. Its scroll position is the chosen time. */
const FilmStrip = forwardRef<FilmStripHandle, FilmStripProps>(function FilmStrip(
  { src, duration, aspect, startAt, time, onMove, onGrab }, ref,
) {
  const count = Math.min(40, Math.max(12, Math.ceil(duration * 1.5)));
  const frameWidth = Math.round(Math.min(124, Math.max(50, FRAME_HEIGHT * aspect)));
  const length = count * (frameWidth + GAP);
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef({ active: false, moved: false, x: 0, left: 0 });
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});

  useImperativeHandle(ref, () => ({
    moveTo: (seconds, smooth = false) => scroller.current?.scrollTo({
      left: (Math.min(duration, Math.max(0, seconds)) / duration) * length,
      behavior: smooth && !prefersStill() ? 'smooth' : 'instant',
    }),
  }), [duration, length]);

  useEffect(() => {
    // A new clip opens with its first frame inside the loop.
    if (scroller.current) scroller.current.scrollLeft = startAt === null ? (frameWidth + GAP) / 2 : (startAt / duration) * length;
  }, [startAt, duration, length, frameWidth]);

  useEffect(() => {
    const controller = new AbortController();
    setThumbnails({});
    readThumbnails(src, count, (index, image) => setThumbnails((all) => ({ ...all, [index]: image })), controller.signal)
      .catch(() => { /* the strip still works with blank frames */ });
    return () => controller.abort();
  }, [src, count]);

  const nudge = (seconds: number) => {
    onGrab();
    scroller.current?.scrollTo({ left: ((time + seconds) / duration) * length, behavior: 'instant' });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 1 : 0.1;
    const moves: Record<string, number> = {
      ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, Home: -duration, End: duration,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    nudge(moves[event.key]);
  };

  // Touch scrolls the film natively; a mouse has to drag it.
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    onGrab();
    drag.current = { active: event.pointerType === 'mouse', moved: false, x: event.clientX, left: event.currentTarget.scrollLeft };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current.active) return;
    const distance = event.clientX - drag.current.x;
    if (!drag.current.moved && Math.abs(distance) < DRAG_THRESHOLD) return;
    drag.current.moved = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.scrollLeft = drag.current.left - distance;
  };
  const endDrag = () => { drag.current.active = false; };

  const bringToLoop = (clientX: number) => {
    const box = scroller.current?.getBoundingClientRect();
    if (!box || drag.current.moved) return;
    scroller.current?.scrollBy({ left: clientX - (box.left + box.width / 2), behavior: prefersStill() ? 'instant' : 'smooth' });
  };

  return (
    <div className="relative py-3">
      <div
        ref={scroller}
        role="slider"
        tabIndex={0}
        aria-label="Frame"
        aria-valuemin={0}
        aria-valuemax={Number(duration.toFixed(1))}
        aria-valuenow={Number(time.toFixed(1))}
        aria-valuetext={`${clock(time, true)} of ${clock(duration, true)}`}
        onKeyDown={onKeyDown}
        onScroll={(event) => onMove(Math.min(1, Math.max(0, event.currentTarget.scrollLeft / length)) * duration)}
        onWheel={onGrab}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={(event) => bringToLoop(event.clientX)}
        className="no-scrollbar flex cursor-grab touch-pan-x overflow-x-auto overscroll-x-contain select-none active:cursor-grabbing"
      >
        {/* Half a screen of blank leader each side lets the first and last frames reach the loop. */}
        <div aria-hidden="true" className="ws-film flex flex-none px-[50cqw] py-[22px]">
          {Array.from({ length: count }, (_, index) => (
            <div key={index} className="flex-none" style={{ width: frameWidth + GAP, paddingInline: GAP / 2 }}>
              <div className="overflow-hidden rounded-[3px] bg-(--film-frame)" style={{ height: FRAME_HEIGHT }}>
                {thumbnails[index] && <img src={thumbnails[index]} alt="" draggable={false} className="ws-develop size-full object-cover" />}
              </div>
            </div>
          ))}
        </div>
      </div>
      <MarkerLoop width={frameWidth + 32} height={FRAME_HEIGHT + 30} className="absolute top-1/2 left-1/2 -translate-1/2" />
    </div>
  );
});

export default FilmStrip;
