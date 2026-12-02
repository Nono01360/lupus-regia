'use client';

import { useState } from 'react';
import { ChevronsRight, Check } from 'lucide-react';

interface SlideToConfirmProps {
  label: string;
  confirmedLabel?: string;
  disabled?: boolean;
  variant?: 'emerald' | 'rose' | 'amber';
  onConfirm: () => void | Promise<void>;
}

export function SlideToConfirm({
  label,
  confirmedLabel = 'Validé !',
  disabled = false,
  variant = 'emerald',
  onConfirm,
}: SlideToConfirmProps) {
  const [progress, setProgress] = useState(0);
  const [confirmed, setConfirmed] = useState(false);

  const trackColors = {
    emerald: 'border-emerald-500/40 bg-emerald-950/30',
    rose: 'border-rose-500/40 bg-rose-950/30',
    amber: 'border-amber-500/40 bg-amber-950/30',
  };

  const fillColors = {
    emerald: 'bg-emerald-600/30',
    rose: 'bg-rose-600/30',
    amber: 'bg-amber-500/30',
  };

  const thumbColors = {
    emerald: 'bg-emerald-500 text-black',
    rose: 'bg-rose-600 text-white',
    amber: 'bg-amber-400 text-black',
  };

  async function handleRelease() {
    if (disabled || confirmed) return;

    if (progress >= 88) {
      setProgress(100);
      setConfirmed(true);
      await onConfirm();
      setTimeout(() => {
        setConfirmed(false);
        setProgress(0);
      }, 1500);
    } else {
      setProgress(0);
    }
  }

  return (
    <div
      className={`relative w-full h-14 rounded-2xl border overflow-hidden select-none flex items-center justify-center ${
        trackColors[variant]
      } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
    >
      {/* Barre de progression dynamique */}
      <div
        className={`absolute inset-y-0 left-0 transition-all duration-75 ${fillColors[variant]}`}
        style={{ width: `${progress}%` }}
      />

      {/* Texte central */}
      <span className="relative z-10 text-xs font-bold uppercase tracking-wider text-white pointer-events-none">
        {confirmed ? confirmedLabel : label}
      </span>

      {/* Curseur tactile */}
      <div
        className={`absolute left-1.5 top-1.5 bottom-1.5 w-11 rounded-xl flex items-center justify-center shadow-lg pointer-events-none transition-transform duration-75 ${thumbColors[variant]}`}
        style={{ transform: `translateX(calc(${progress} * (100cqw - 3.5rem) / 100))` }}
      >
        {confirmed ? <Check className="w-5 h-5" /> : <ChevronsRight className="w-5 h-5" />}
      </div>

      {/* Input range natif invisible pour fluidité tactile 60fps iOS & Android */}
      <input
        type="range"
        min={0}
        max={100}
        value={progress}
        disabled={disabled || confirmed}
        aria-label={label}
        onChange={(e) => setProgress(Number(e.target.value))}
        onMouseUp={handleRelease}
        onTouchEnd={handleRelease}
        className="absolute inset-0 w-full h-full opacity-0 cursor-grab active:cursor-grabbing z-20"
      />
    </div>
  );
}