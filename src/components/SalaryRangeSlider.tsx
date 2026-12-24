import React, { useRef, useCallback } from 'react';

interface Props {
  min: number;
  max: number;
  upperLimit?: number;
  isFiltered?: boolean;
  onChange: (min: number, max: number) => void;
}

const SalaryRangeSlider: React.FC<Props> = ({ min, max, upperLimit = 50, isFiltered = true, onChange }) => {
  const trackRef = useRef<HTMLDivElement>(null);

  const getVal = useCallback((clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.round(pct * upperLimit);
  }, [upperLimit]);

  const startDrag = (thumb: 'min' | 'max') => (e: React.MouseEvent | React.TouchEvent) => {
    if (e.type === 'mousedown') e.preventDefault();
    const move = (ev: MouseEvent | TouchEvent) => {
      const clientX = 'touches' in ev ? ev.touches[0].clientX : ev.clientX;
      const v = getVal(clientX);
      if (thumb === 'min') onChange(Math.min(v, max - 1), max);
      else onChange(min, Math.max(v, min + 1));
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('touchend', up);
      window.removeEventListener('touchcancel', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('mouseup', up);
    window.addEventListener('touchend', up);
    window.addEventListener('touchcancel', up);
  };

  const minPct = (min / upperLimit) * 100;
  const maxPct = (max / upperLimit) * 100;
  const rangeColor = isFiltered ? 'bg-blue-500' : 'bg-gray-400';

  return (
    <div ref={trackRef} className="relative h-5 flex items-center cursor-pointer select-none">
      {/* Base track */}
      <div className="absolute inset-x-0 h-1.5 bg-gray-200 rounded-full" />
      {/* Active fill */}
      <div
        className={`absolute h-1.5 rounded-full ${isFiltered ? 'bg-blue-500' : 'bg-gray-200'}`}
        style={{ left: `${minPct}%`, right: `${100 - maxPct}%` }}
      />
      {/* Min thumb */}
      <div
        className={`absolute w-4 h-4 border-2 border-white rounded-full shadow-md touch-none cursor-grab active:cursor-grabbing ${rangeColor}`}
        style={{ left: `calc(${minPct}% - 8px)`, zIndex: min >= max - 1 ? 4 : 3 }}
        onMouseDown={startDrag('min')}
        onTouchStart={startDrag('min')}
      />
      {/* Max thumb */}
      <div
        className={`absolute w-4 h-4 border-2 border-white rounded-full shadow-md touch-none cursor-grab active:cursor-grabbing ${rangeColor}`}
        style={{ left: `calc(${maxPct}% - 8px)`, zIndex: 3 }}
        onMouseDown={startDrag('max')}
        onTouchStart={startDrag('max')}
      />
    </div>
  );
};

export default SalaryRangeSlider;
