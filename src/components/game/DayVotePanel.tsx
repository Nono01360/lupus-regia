'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { computeAndResolveVote, type VoteEntry, type VoteResolutionOutput } from '@/lib/engine/vote-resolver';
import type { GameRecord, PlayerRecord, RoleCatalogItem } from '@/types/database';
import { Vote, Crown, AlertTriangle, CheckCircle2, Gavel } from 'lucide-react';

interface DayVotePanelProps {
  game: GameRecord;
  players: PlayerRecord[];
  roles: RoleCatalogItem[];
  isRegisseur: boolean;
  onVoteApplied: () => Promise<void>;
}

export function DayVotePanel({ game, players, roles, isRegisseur, onVoteApplied }: DayVotePanelProps) {
  const supabase = createClient();
  const alivePlayers = players.filter((p) => p.is_alive);

  const [selectedVoterId, setSelectedVoterId] = useState<string>('');
  const [selectedTargetId, setSelectedTargetId] = useState<string>('');
  const [votes, setVotes] = useState<VoteEntry[]>([]);
  const [preview, setPreview] = useState<VoteResolutionOutput | null>(null);
  const [applying, setApplying] = useState(false);

  function handleRecordBallot(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedVoterId || !selectedTargetId) return;

    const filtered = votes.filter((v) => v.voterId !== selectedVoterId);
    const updatedVotes = [...filtered, { voterId: selectedVoterId, targetId: selectedTargetId }];
    setVotes(updatedVotes);
    setSelectedVoterId('');
    setSelectedTargetId('');

    setPreview(
      computeAndResolveVote(
        players,
        roles,
        updatedVotes,
        game.turn_number,
        Boolean(game.settings?.reveal_role_on_death)
      )
    );
  }

  async function handleConfirmVoteOutcome() {
    if (!preview) return;
    setApplying(true);

    try {
      for (const updated of preview.updatedPlayers) {
        await supabase
          .from('players')
          .update({
            is_alive: updated.is_alive,
            death_reason: updated.death_reason,
            death_turn: updated.death_turn,
            status_tags: updated.status_tags,
          })
          .eq('id', updated.id);
      }

      await supabase.from('game_events_log').insert({
        game_id: game.id,
        turn_number: game.turn_number,
        phase: 'vote',
        actor_player_id: null,
        target_player_ids: preview.eliminatedPlayer ? [preview.eliminatedPlayer.id] : [],
        event_type: 'DAY_VOTE_EXECUTION',
        action_payload: {
          votes_count: votes.length,
          announcement: preview.publicAnnouncement,
        },
        pre_event_snapshot: players,
      });

      const nextStatus = preview.angelInstantWin ? 'finished' : 'day';
      const nextModifiers = preview.villagePowersDisabled
        ? { ...game.global_modifiers, village_powers_disabled: true }
        : game.global_modifiers;

      await supabase
        .from('games')
        .update({
          status: nextStatus,
          global_modifiers: nextModifiers,
          finished_at: preview.angelInstantWin ? new Date().toISOString() : null,
        })
        .eq('id', game.id);

      setVotes([]);
      setPreview(null);
      await onVoteApplied();
    } finally {
      setApplying(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold flex items-center gap-2 text-rose-400">
            <Vote className="w-5 h-5" />
            Scrutin du Village — Jour {game.turn_number}
          </h2>
          <span className="text-xs font-mono text-[#A1A1AA]">
            {votes.length} / {alivePlayers.filter((p) => !p.status_tags.includes('NO_VOTE')).length} bulletins saisis
          </span>
        </div>

        {/* Saisie rapide d'un bulletin terrain */}
        <form onSubmit={handleRecordBallot} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={selectedVoterId}
            onChange={(e) => setSelectedVoterId(e.target.value)}
            className="h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
          >
            <option value="">1. Choisir le Votant...</option>
            {alivePlayers
              .filter((p) => !p.status_tags.includes('NO_VOTE'))
              .map((p) => {
                const alreadyVoted = votes.some((v) => v.voterId === p.id);
                const isMayor = p.status_tags.includes('MAYOR');
                return (
                  <option key={p.id} value={p.id}>
                    {p.badge_number ? `#${p.badge_number} ` : ''}
                    {p.full_name} {isMayor ? '👑 (x2)' : ''} {alreadyVoted ? '✓' : ''}
                  </option>
                );
              })}
          </select>

          <select
            value={selectedTargetId}
            onChange={(e) => setSelectedTargetId(e.target.value)}
            className="h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
          >
            <option value="">2. Vote contre...</option>
            {alivePlayers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.badge_number ? `#${p.badge_number} ` : ''}
                {p.full_name} {p.status_tags.includes('EXTRA_VOTES') ? '(Corbeau +2)' : ''}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="btn-tactical rounded-xl bg-rose-600 hover:bg-rose-500 font-semibold text-sm text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            Enregistrer le Vote
          </button>
        </form>
      </div>

      {/* Tableau des scores & Prévisualisation des réactions */}
      {preview && (
        <div className="bg-[#18181B] border border-amber-500/40 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
            <Gavel className="w-4 h-4" />
            Dépouillement en Direct
          </h3>

          <div className="space-y-2">
            {preview.ranking
              .filter((r) => r.totalVotes > 0)
              .map((entry, idx) => (
                <div
                  key={entry.player.id}
                  className={`p-3 rounded-xl border flex items-center justify-between text-xs ${
                    idx === 0 ? 'bg-rose-950/40 border-rose-500/50' : 'bg-[#09090B] border-[#27272A]'
                  }`}
                >
                  <div>
                    <span className="font-bold text-white text-sm">{entry.player.full_name}</span>
                    {entry.player.status_tags.includes('MAYOR') && (
                      <Crown className="w-3.5 h-3.5 text-amber-400 inline ml-1.5" />
                    )}
                    <p className="text-[#A1A1AA] mt-0.5">Voix : {entry.voters.join(', ')}</p>
                  </div>
                  <span className="text-lg font-mono font-bold text-rose-400">{entry.totalVotes}</span>
                </div>
              ))}
          </div>

          {preview.reactionMessages.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-1 text-xs text-amber-200">
              {preview.reactionMessages.map((msg, i) => (
                <p key={i} className="flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  {msg}
                </p>
              ))}
            </div>
          )}

          <div className="p-3 rounded-xl bg-[#09090B] border border-[#27272A] space-y-1 text-sm text-white">
            <p className="text-xs uppercase text-[#A1A1AA] font-semibold">Annonce Publique du Verdict :</p>
            {preview.publicAnnouncement.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>

          {isRegisseur && (
            <button
              type="button"
              disabled={applying}
              onClick={handleConfirmVoteOutcome}
              className="btn-tactical w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold text-sm text-white cursor-pointer"
            >
              {applying ? 'Application du verdict...' : 'Clôturer le Scrutin & Appliquer le Verdict'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}