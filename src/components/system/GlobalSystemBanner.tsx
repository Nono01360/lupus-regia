'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import type { MaintenanceMode } from '@/types/database';
import { AlertTriangle, Info, ShieldAlert, Wrench } from 'lucide-react';

interface SystemConfigState {
  maintenance_mode: MaintenanceMode;
  maintenance_title: string | null;
  maintenance_message: string | null;
  broadcast_active: boolean;
  broadcast_level: 'info' | 'warning' | 'critical';
  broadcast_message: string | null;
}

export function GlobalSystemBanner() {
  const pathname = usePathname();
  const supabase = createClient();
  const [config, setConfig] = useState<SystemConfigState | null>(null);

  useEffect(() => {
    // Enregistrement du Service Worker PWA
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    async function fetchConfig() {
      const { data } = await supabase
        .from('platform_config')
        .select('maintenance_mode, maintenance_title, maintenance_message, broadcast_active, broadcast_level, broadcast_message')
        .eq('id', 1)
        .single();

      if (data) setConfig(data as SystemConfigState);
    }

    fetchConfig();

    const channel = supabase
      .channel('global_platform_config')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'platform_config', filter: 'id=eq.1' },
        (payload) => {
          if (payload.new) setConfig(payload.new as SystemConfigState);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase]);

  if (!config) return null;

  // Mode Maintenance Hard (verrouille tout sauf /admin)
  if (config.maintenance_mode === 'hard' && !pathname.startsWith('/admin')) {
    return (
      <div className="fixed inset-0 z-50 bg-[#09090B] text-white flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
          <Wrench className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold">{config.maintenance_title || 'Maintenance technique en cours'}</h1>
        <p className="text-sm text-[#A1A1AA] max-w-md">
          {config.maintenance_message || 'La plateforme LUPUS REGIA est temporairement indisponible pour maintenance.'}
        </p>
      </div>
    );
  }

  return (
    <>
      {config.maintenance_mode === 'soft' && (
        <div className="w-full bg-amber-500/15 border-b border-amber-500/40 px-4 py-2 text-xs text-amber-200 flex items-center justify-center gap-2">
          <Wrench className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Mode maintenance préventive actif : les parties en cours continuent normalement.</span>
        </div>
      )}

      {config.broadcast_active && config.broadcast_message && (
        <div
          className={`w-full px-4 py-2.5 text-xs font-medium border-b flex items-center justify-center gap-2 ${
            config.broadcast_level === 'critical'
              ? 'bg-rose-600/25 border-rose-500/50 text-rose-200'
              : config.broadcast_level === 'warning'
              ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
              : 'bg-sky-500/20 border-sky-500/40 text-sky-200'
          }`}
        >
          {config.broadcast_level === 'critical' ? (
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
          ) : config.broadcast_level === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-sky-400 shrink-0" />
          )}
          <span>{config.broadcast_message}</span>
        </div>
      )}
    </>
  );
}