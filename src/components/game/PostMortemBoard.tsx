'use client';

import type { GameRecord, PlayerRecord, RoleCatalogItem } from '@/types/database';
import type { NightEventRecord } from '@/lib/engine/night-resolver';
import { evaluateVictoryConditions } from '@/lib/engine/victory-checker';
import { Trophy, Skull, Heart, Download, Clock, ShieldCheck } from 'lucide-react';

interface PostMortemBoardProps {
  game: GameRecord;
  players: PlayerRecord[];
  roles: RoleCatalogItem[];
  eventsLog: (NightEventRecord & { created_at: string })[];
}

export function PostMortemBoard({ game, players, roles, eventsLog }: PostMortemBoardProps) {
  const roleMap = new Map<string, RoleCatalogItem>(roles.map((r) => [r.id, r]));
  const victory = evaluateVictoryConditions(players, roles);

  function handleExportSummary() {
    const lines = [
      `=== BILAN POST-MORTEM : ${game.title} ===`,
      `Code Session : ${game.join_code} | Tours joués : ${game.turn_number}`,
      `Camp Vainqueur : ${victory.winningCamp ?? 'Clôture manuelle Régisseur'}`,
      victory.reason ? `Détail : ${victory.reason}` : '',
      '',
      '--- DISTRIBUTION DES RÔLES ---',
      ...players.map((p) => {
        const role = roleMap.get(p.role_id ?? '');
        const status = p.is_alive ? 'SURVIVANT' : `MORT (Tour ${p.death_turn ?? '?'} - ${p.death_reason ?? 'Éliminé'})`;
        return `• ${p.badge_number ? `#${p.badge_number} ` : ''}${p.full_name} : ${role?.name ?? 'Sans rôle'} [${p.current_camp}] — ${status}`;
      }),
      '',
      '--- CHRONOLOGIE DES ÉVÉNEMENTS ---',
      ...eventsLog
        .filter((e) => !e.is_cancelled)
        .reverse()
        .map((e) => `[Tour ${e.turn_number} - ${e.phase.toUpperCase()}] ${e.event_type}`),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `post-mortem-${game.join_code}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="space-y-6">
      {/* Bannière de Victoire */}
      <div className="bg-gradient-to-br from-amber-500/20 via-[#18181B] to-rose-600/20 border border-amber-500/40 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-amber-300">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <span className="text-xs font-mono uppercase text-amber-300">Partie Terminée • Post-Mortem</span>
              <h2 className="text-xl font-bold text-white">
                {victory.hasWinner ? `Victoire : ${victory.winningCamp}` : 'Session Clôturée'}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportSummary}
            className="btn-tactical px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Exporter le Bilan (.txt)
          </button>
        </div>

        {victory.reason && <p className="text-sm text-zinc-200">{victory.reason}</p>}

        <div className="flex items-center gap-2 text-xs text-[#A1A1AA] pt-2 border-t border-[#27272A]">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          Conformité RGPD : les photos terrain de cette session seront automatiquement purgées 30 jours après clôture.
        </div>
      </div>

      {/* Tableau complet des identités révélées */}
      <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-bold uppercase tracking-wider text-[#A1A1AA]">
          Révélation Complète des Rôles ({players.length} joueurs)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {players.map((p) => {
            const role = roleMap.get(p.role_id ?? '');
            return (
              <div
                key={p.id}
                className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                  p.is_alive ? 'bg-[#09090B] border-emerald-500/30' : 'bg-[#09090B]/60 border-[#27272A] opacity-80'
                }`}
              >
                <div>
                  <p className="font-semibold text-sm flex items-center gap-1.5">
                    {p.is_alive ? (
                      <Heart className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Skull className="w-3.5 h-3.5 text-rose-500" />
                    )}
                    {p.badge_number && <span className="font-mono text-rose-400">#{p.badge_number}</span>}
                    {p.full_name}
                  </p>
                  <p className="text-xs text-amber-300 font-medium mt-0.5">
                    {role?.name ?? 'Sans rôle'} • Camp final : {p.current_camp}
                  </p>
                  {!p.is_alive && (
                    <p className="text-[11px] text-[#A1A1AA] mt-0.5">
                      Éliminé Tour {p.death_turn ?? '?'} ({p.death_reason ?? 'Cause inconnue'})
                    </p>
                  )}
                </div>

                {p.status_tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 justify-end max-w-[140px]">
                    {p.status_tags.map((tag) => (
                      <span
                        key={tag}
                        className="px-1.5 py-0.5 rounded bg-zinc-800 text-[10px] font-mono text-zinc-300"
                      >
                        {tag.split(':')[0]}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Chronologie complète */}
      <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-bold uppercase tracking-wider text-[#A1A1AA] flex items-center gap-2">
          <Clock className="w-4 h-4 text-rose-400" />
          Chronologie Complète de la Partie
        </h3>
        <div className="space-y-2 text-xs font-mono">
          {eventsLog
            .filter((e) => !e.is_cancelled)
            .reverse()
            .map((ev) => {
              const actor = players.find((p) => p.id === ev.actor_player_id);
              return (
                <div key={ev.id} className="p-2.5 rounded-lg bg-[#09090B] border border-[#27272A] flex justify-between">
                  <span>
                    <strong className="text-rose-400">[T{ev.turn_number}]</strong> {ev.event_type}
                    {actor ? ` — ${actor.full_name}` : ''}
                  </span>
                  <span className="text-[#A1A1AA]">{new Date(ev.created_at).toLocaleTimeString('fr-FR')}</span>
                </div>
              );
            })}
        </div>
      </div>
    </section>
  );
}