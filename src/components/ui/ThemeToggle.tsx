'use client';

import { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';

export function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const saved = (localStorage.getItem('lupus_theme') as 'light' | 'dark') || 'light';
    setTheme(saved);
    document.documentElement.setAttribute('data-theme', saved);
  }, []);

  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    localStorage.setItem('lupus_theme', next);
    document.documentElement.setAttribute('data-theme', next);
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={theme === 'light' ? 'Passer en Mode Nuit Tactique' : 'Passer en Mode Clair Chaleureux'}
      className="fixed bottom-20 sm:bottom-5 left-4 z-40 h-11 px-3.5 rounded-full bg-[#18181B] border border-[#27272A] shadow-lg flex items-center gap-2 text-xs font-semibold cursor-pointer hover:scale-105 transition"
    >
      {theme === 'light' ? (
        <>
          <Moon className="w-4 h-4 text-indigo-500" />
          <span>Mode Nuit</span>
        </>
      ) : (
        <>
          <Sun className="w-4 h-4 text-amber-400" />
          <span>Mode Clair</span>
        </>
      )}
    </button>
  );
}