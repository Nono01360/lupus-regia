'use client';

import { TeamInvitesPanel } from '@/components/game/TeamInvitesPanel';
import { PostMortemBoard } from '@/components/game/PostMortemBoard';
import { DayVotePanel } from '@/components/game/DayVotePanel';
import { useEffect, useState, useCallback, Suspense } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { offlineDb } from '@/lib/offline/db';
import { resolveNightTurn, type NightEventRecord, type ResolutionOutput } from '@/lib/engine/night-resolver';
import type { GameRecord, GameStatus, GmRole, PlayerRecord, RoleCatalogItem } from '@/types/database';
import {
  Moon,
  Sun,
  Vote,
  Sparkles,
  Users,
  Lock,
  Unlock,
  CheckCircle2,
  RotateCcw,
  Timer,
  Wifi,
  WifiOff,
  Radio,
  ShieldAlert,
  Volume2,
  Skull,
  Tag,
  ArrowLeft,
} from 'lucide-react';
import { SlideToConfirm } from '@/components/ui/SlideToConfirm';

interface LocalGmIdentity {
  gmId: string;
  displayName: string;
  gmRole: GmRole;
  assignedZone: string | null;
}

interface NightLock {
  game_id: string;
  turn_number: number;
  role_id: string;
  locked_by_gm_id: string;
  expires_at: string;
}

const ABILITY_LABELS_FR: Record<string, string> = {
  KILL: 'Éliminer / Dévorer une cible',
  ABSOLUTE_KILL: 'Élimination absolue (Potion de mort / Tir)',
  PROTECT: 'Protéger un joueur contre les Loups',
  HEAL: 'Ressusciter la victime des Loups (Potion de vie)',
  INSPECT_ROLE: 'Découvrir le rôle exact d’un joueur',
  INSPECT_CAMP: 'Flairer un groupe de 3 joueurs (Renard)',
  LINK_PLAYERS: 'Lier des joueurs (Amoureux / Modèle)',
  CONVERT_CAMP: 'Infecter la victime (Transformer en Loup-Garou)',
  BLOCK_ABILITY: 'Neutraliser les pouvoirs d’un joueur',
  MODIFY_VOTE_WEIGHT: 'Ajouter +2 voix contre un joueur (Corbeau)',
  CUSTOM_NARRATIVE: 'Action spéciale / Charmer',
};

function LiveRegieContent() {
  const params = useParams<{ gameId: string }>();
  const gameId = params.gameId;
  const router = useRouter();
  const supabase = createClient();

  const [gmIdentity, setGmIdentity] = useState<LocalGmIdentity | null>(null);
  const [game, setGame] = useState<GameRecord | null>(null);
  const [players, setPlayers] = useState<PlayerRecord[]>([]);
  const [roles, setRoles] = useState<RoleCatalogItem[]>([]);
  const [locks, setLocks] = useState<NightLock[]>([]);
  const [eventsLog, setEventsLog] = useState<(NightEventRecord & { pre_event_snapshot: PlayerRecord[]; created_at: string })[]>([]);
  const [onlineGms, setOnlineGms] = useState<string[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingOutboxCount, setPendingOutboxCount] = useState<number>(0);

  // Onglets de navigation terrain
  const [activeTab, setActiveTab] = useState<'night' | 'players' | 'resolution' | 'history'>('night');
  const [zoneFilter, setZoneFilter] = useState<string>('ALL');

  // Action nocturne en cours par le MJ courant
  const [activeRoleForAction, setActiveRoleForAction] = useState<RoleCatalogItem | null>(null);
  const [selectedAbilityType, setSelectedAbilityType] = useState<string>('KILL');
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([]);
  const [submittingAction, setSubmittingAction] = useState(false);

  // Résolution du matin
  const [resolutionPreview, setResolutionPreview] = useState<ResolutionOutput | null>(null);
  const [applyingResolution, setApplyingResolution] = useState(false);

  // Chronomètre synchronisé
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  // Chargement initial + Cache Dexie Offline
  const refreshAllData = useCallback(async () => {
    const [{ data: gData }, { data: pData }, { data: rData }, { data: lData }, { data: eData }] = await Promise.all([
      supabase.from('games').select('*').eq('id', gameId).single(),
      supabase.from('players').select('*').eq('game_id', gameId).order('badge_number', { ascending: true }),
      supabase.from('roles_catalog').select('*').eq('is_archived', false).order('wake_priority', { ascending: true }),
      supabase.from('night_action_locks').select('*').eq('game_id', gameId),
      supabase.from('game_events_log').select('*').eq('game_id', gameId).order('created_at', { ascending: false }),
    ]);

    if (gData) {
      setGame(gData as GameRecord);
      await offlineDb.games.put(gData as GameRecord);
    }
    if (pData) {
      setPlayers(pData as PlayerRecord[]);
      await offlineDb.players.bulkPut(pData as PlayerRecord[]);
    }
    if (rData) {
      setRoles(rData as RoleCatalogItem[]);
      await offlineDb.roles.bulkPut(rData as RoleCatalogItem[]);
    }
    if (lData) setLocks(lData as NightLock[]);
    if (eData) setEventsLog(eData);
  }, [gameId, supabase]);

  // Synchronisation de la file Outbox hors-ligne dès le retour du réseau
  const flushOutbox = useCallback(async () => {
    const pending = await offlineDb.outbox.where('game_id').equals(gameId).toArray();
    setPendingOutboxCount(pending.length);
    if (!navigator.onLine || pending.length === 0) return;

    for (const item of pending) {
      try {
        if (item.table_name === 'game_events_log' && item.operation === 'INSERT') {
          await supabase.from('game_events_log').insert(item.payload);
        } else if (item.table_name === 'players' && item.operation === 'UPDATE') {
          const { id, ...rest } = item.payload;
          await supabase.from('players').update(rest).eq('id', id);
        }
        if (item.id) await offlineDb.outbox.delete(item.id);
      } catch {
        // Conservé en file d'attente pour la prochaine tentative
      }
    }
    const remaining = await offlineDb.outbox.where('game_id').equals(gameId).count();
    setPendingOutboxCount(remaining);
    await refreshAllData();
  }, [gameId, refreshAllData, supabase]);

  useEffect(() => {
    const stored = localStorage.getItem(`lupus_gm_${gameId}`);
    if (stored) {
      const parsed = JSON.parse(stored) as LocalGmIdentity;
      setGmIdentity(parsed);
      if (parsed.gmRole === 'regie_son') {
        setActiveTab('resolution');
      }
    }

    refreshAllData();

    const handleOnline = () => {
      setIsOnline(true);
      flushOutbox();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOnline(navigator.onLine);

    // Abonnement Supabase Realtime (Postgres Changes + Presence MJ)
    const channel = supabase
      .channel(`regie_live_${gameId}`, {
        config: { presence: { key: stored ? JSON.parse(stored).displayName : 'MJ' } },
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'games', filter: `id=eq.${gameId}` }, (payload) => {
        if (payload.new) setGame(payload.new as GameRecord);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `game_id=eq.${gameId}` }, () => {
        refreshAllData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'night_action_locks', filter: `game_id=eq.${gameId}` }, () => {
        refreshAllData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_events_log', filter: `game_id=eq.${gameId}` }, () => {
        refreshAllData();
      })
      .on('presence', { event: 'sync' }, () => {
        const presenceState = channel.presenceState();
        setOnlineGms(Object.keys(presenceState));
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ online_at: new Date().toISOString() });
        }
      });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      supabase.removeChannel(channel);
    };
  }, [flushOutbox, gameId, refreshAllData, supabase]);

  // Décompte du chronomètre maître synchronisé
  useEffect(() => {
    if (!game?.timer_ends_at) {
      setSecondsLeft(null);
      return;
    }
    const interval = setInterval(() => {
      const diff = Math.max(0, Math.floor((new Date(game.timer_ends_at!).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    }, 500);
    return () => clearInterval(interval);
  }, [game?.timer_ends_at]);

  // Transition Machine à États (Régisseur Principal)
  async function handlePhaseTransition(nextStatus: GameStatus) {
    if (!game) return;
    const nextTurn = nextStatus === 'night' && game.status !== 'night' ? game.turn_number + 1 : game.turn_number;

    await supabase
      .from('games')
      .update({
        status: nextStatus,
        turn_number: nextTurn,
        finished_at: nextStatus === 'finished' ? new Date().toISOString() : null,
      })
      .eq('id', gameId);

    if (nextStatus === 'resolution') {
      setActiveTab('resolution');
      const output = resolveNightTurn(
        players,
        roles,
        eventsLog,
        game.turn_number,
        Boolean(game.settings?.reveal_role_on_death),
        game.global_modifiers ?? {}
      );
      setResolutionPreview(output);
    }
  }

  // Lancer / Réinitialiser le chronomètre maître (Broadcast via Postgres)
  async function handleStartTimer(durationSeconds: number | null) {
    const endsAt = durationSeconds ? new Date(Date.now() + durationSeconds * 1000).toISOString() : null;
    await supabase.from('games').update({ timer_ends_at: endsAt }).eq('id', gameId);
  }

  // Prise en charge exclusive d'un rôle la nuit (Verrouillage optimiste TTL 5 min)
  async function handleClaimRoleLock(role: RoleCatalogItem) {
    if (!game || !gmIdentity) return;
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    const { error } = await supabase.from('night_action_locks').upsert({
      game_id: gameId,
      turn_number: game.turn_number,
      role_id: role.id,
      locked_by_gm_id: gmIdentity.gmId,
      expires_at: expiresAt,
    });

    if (!error) {
      setActiveRoleForAction(role);
      setSelectedAbilityType(role.abilities[0]?.type ?? 'CUSTOM_NARRATIVE');
      setSelectedTargetIds([]);
    }
  }

  async function handleReleaseRoleLock(roleId: string) {
    if (!game) return;
    await supabase
      .from('night_action_locks')
      .delete()
      .eq('game_id', gameId)
      .eq('turn_number', game.turn_number)
      .eq('role_id', roleId);
    setActiveRoleForAction(null);
  }

  // Enregistrement d'une action nocturne avec Snapshot pré-événement (et fallback Outbox hors-ligne)
  async function handleSubmitNightAction() {
    if (!game || !activeRoleForAction) return;
    setSubmittingAction(true);

    const actor = players.find((p) => p.is_alive && p.role_id === activeRoleForAction.id);
    const ability = activeRoleForAction.abilities.find((a) => a.type === selectedAbilityType);

    const eventPayload = {
      game_id: gameId,
      turn_number: game.turn_number,
      phase: game.status,
      gm_id: gmIdentity?.gmId ?? null,
      actor_player_id: actor?.id ?? null,
      target_player_ids: selectedTargetIds,
      event_type: selectedAbilityType,
      action_payload: ability?.params ?? {},
      pre_event_snapshot: players,
    };

    try {
      if (navigator.onLine) {
        const { error } = await supabase.from('game_events_log').insert(eventPayload);
        if (error) throw error;
      } else {
        await offlineDb.outbox.add({
          mutation_uuid: crypto.randomUUID(),
          game_id: gameId,
          table_name: 'game_events_log',
          operation: 'INSERT',
          payload: eventPayload,
          created_at: Date.now(),
          retry_count: 0,
          status: 'pending',
        });
        setPendingOutboxCount((c) => c + 1);
      }

      setActiveRoleForAction(null);
      setSelectedTargetIds([]);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de la validation de l’action.');
    } finally {
      setSubmittingAction(false);
    }
  }

  // Application définitive de la Résolution du Matin
  async function handleApplyMorningResolution() {
    if (!game || !resolutionPreview) return;
    setApplyingResolution(true);

    try {
      for (const updated of resolutionPreview.updatedPlayers) {
        await supabase
          .from('players')
          .update({
            is_alive: updated.is_alive,
            death_reason: updated.death_reason,
            death_turn: updated.death_turn,
            current_camp: updated.current_camp,
            status_tags: updated.status_tags,
          })
          .eq('id', updated.id);
      }

      await supabase
        .from('games')
        .update({
          status: 'day',
          global_modifiers: resolutionPreview.globalModifiersPatch,
        })
        .eq('id', gameId);

      await refreshAllData();
    } finally {
      setApplyingResolution(false);
    }
  }

  // Time-Travel : Rollback d'un événement en un clic
  async function handleRollbackEvent(eventId: string, snapshot: PlayerRecord[]) {
    if (!confirm('Annuler cette action et restaurer l’état exact des joueurs avant cet événement ?')) return;

    await supabase.from('game_events_log').update({ is_cancelled: true }).eq('id', eventId);

    for (const snapPlayer of snapshot) {
      await supabase
        .from('players')
        .update({
          is_alive: snapPlayer.is_alive,
          death_reason: snapPlayer.death_reason,
          death_turn: snapPlayer.death_turn,
          current_camp: snapPlayer.current_camp,
          status_tags: snapPlayer.status_tags,
          remaining_charges: snapPlayer.remaining_charges,
        })
        .eq('id', snapPlayer.id);
    }

    await refreshAllData();
  }

  // Ajout / retrait rapide d'un tag joueur sur le terrain
  async function handleTogglePlayerTag(player: PlayerRecord, tag: string) {
    const exists = player.status_tags.includes(tag);
    const nextTags = exists ? player.status_tags.filter((t) => t !== tag) : [...player.status_tags, tag];

    await supabase.from('players').update({ status_tags: nextTags }).eq('id', player.id);
    setPlayers((prev) => prev.map((p) => (p.id === player.id ? { ...p, status_tags: nextTags } : p)));
  }

  if (!game) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-sm text-[#A1A1AA]">
        Connexion à la salle de régie...
      </div>
    );
  }

  const isZeroSpoiler = gmIdentity?.gmRole === 'regie_son';
  const isRegisseur = !gmIdentity || gmIdentity.gmRole === 'regisseur';

  // Filtrage des rôles actifs présents dans la partie et appelables cette nuit
  const activeRoleIdsInGame = new Set(players.filter((p) => p.is_alive && p.role_id).map((p) => p.role_id!));
  const nightQueueRoles = roles.filter((r) => {
    if (!activeRoleIdsInGame.has(r.id)) return false;
    if (r.wake_frequency === 'every_night') return true;
    if (r.wake_frequency === 'first_night' && game.turn_number === 1) return true;
    if (r.wake_frequency === 'even_nights' && game.turn_number % 2 === 0) return true;
    if (r.wake_frequency === 'odd_nights' && game.turn_number % 2 === 1) return true;
    return false;
  });

  const zones = Array.from(new Set(players.map((p) => p.zone).filter(Boolean))) as string[];
  const filteredPlayers = zoneFilter === 'ALL' ? players : players.filter((p) => p.zone === zoneFilter);

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] pb-24">
      {/* Barre de télémétrie Live-Ops */}
      <header className="sticky top-0 z-30 bg-[#18181B]/95 backdrop-blur-md border-b border-[#27272A] px-3 sm:px-6 py-3">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="p-2.5 rounded-xl bg-[#27272A] hover:opacity-80 shrink-0 cursor-pointer"
              title="Retour au Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-bold text-sm sm:text-base truncate">{game.title}</h1>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold uppercase bg-rose-500/20 text-rose-500 border border-rose-500/30">
                  {game.status} • T{game.turn_number}
                </span>
              </div>
              <p className="text-[11px] text-[#A1A1AA] truncate">
                Code : {game.join_code} • {isRegisseur ? 'Régisseur Principal' : 'MJ Terrain'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {secondsLeft !== null && secondsLeft > 0 && (
              <span className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 font-mono font-bold text-xs text-amber-500">
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
              </span>
            )}
            <span
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 border ${
                isOnline
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isOnline ? 'En ligne' : 'Hors-ligne'}</span>
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 space-y-6 pb-24 sm:pb-8">
        <TeamInvitesPanel gameId={game.id} isRegisseur={isRegisseur} />
        {/* Pupitre Régisseur Principal : Machine à États & Chronomètres Maîtres */}
        {isRegisseur && !isZeroSpoiler && (
          <section className="bg-[#18181B] border border-[#27272A] rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA] flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-rose-500" />
                Machine à États & Chronos Maîtres
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => handleStartTimer(180)}
                  className="px-3 py-1.5 rounded-lg bg-[#09090B] border border-[#27272A] hover:border-amber-400 text-xs font-mono cursor-pointer"
                >
                  Chrono 3m
                </button>
                <button
                  onClick={() => handleStartTimer(300)}
                  className="px-3 py-1.5 rounded-lg bg-[#09090B] border border-[#27272A] hover:border-amber-400 text-xs font-mono cursor-pointer"
                >
                  Chrono 5m
                </button>
                <button
                  onClick={() => handleStartTimer(null)}
                  className="px-3 py-1.5 rounded-lg bg-[#09090B] border border-[#27272A] text-xs text-[#A1A1AA] cursor-pointer"
                >
                  Stop Chrono
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <button
                type="button"
                onClick={() => handlePhaseTransition('night')}
                className={`btn-tactical rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  game.status === 'night'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-indigo-600/15 border-indigo-500/40 hover:bg-indigo-600/25 text-indigo-400'
                }`}
              >
                <Moon className="w-4 h-4" /> Nuit Suivante
              </button>

              <button
                type="button"
                onClick={() => handlePhaseTransition('resolution')}
                className={`btn-tactical rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  game.status === 'resolution'
                    ? 'bg-amber-500 text-stone-950 border-amber-500 font-bold shadow-sm'
                    : 'bg-amber-500/15 border-amber-500/40 hover:bg-amber-500/25 text-amber-400'
                }`}
              >
                <Sparkles className="w-4 h-4" /> Résolution Matin
              </button>

              <button
                type="button"
                onClick={() => handlePhaseTransition('day')}
                className={`btn-tactical rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  game.status === 'day'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                    : 'bg-emerald-600/15 border-emerald-500/40 hover:bg-emerald-600/25 text-emerald-400'
                }`}
              >
                <Sun className="w-4 h-4" /> Phase Jour
              </button>

              <button
                type="button"
                onClick={() => handlePhaseTransition('vote')}
                className={`btn-tactical rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  game.status === 'vote'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                    : 'bg-rose-600/15 border-rose-500/40 hover:bg-rose-600/25 text-rose-400'
                }`}
              >
                <Vote className="w-4 h-4" /> Ouvrir Vote
              </button>

              <button
                type="button"
                onClick={() => handlePhaseTransition('finished')}
                className={`col-span-2 sm:col-span-1 btn-tactical rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  game.status === 'finished'
                    ? 'bg-stone-700 text-white border-stone-700 shadow-sm'
                    : 'bg-[#27272A] border-[#27272A] hover:border-rose-400 text-[#A1A1AA]'
                }`}
              >
                Fin de Partie
              </button>
            </div>
          </section>
        )}

        {/* VUE SPÉCIALE RÉGIE SON : MODE ZÉRO-SPOILER */}
        {isZeroSpoiler ? (
          <section className="bg-[#18181B] border border-[#27272A] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-amber-400">
              <Volume2 className="w-5 h-5" />
              <h2 className="text-lg font-bold">Pupitre Régie Son & Ambiance (Mode Zéro-Spoiler)</h2>
            </div>
            <p className="text-sm text-[#A1A1AA]">
              Phase actuelle : <strong className="text-white uppercase">{game.status}</strong> — Tour {game.turn_number}.
              Aucun rôle secret n’est affiché sur ce terminal.
            </p>
            <div className="p-4 rounded-xl bg-[#09090B] border border-[#27272A] space-y-2">
              <h3 className="text-xs font-semibold uppercase text-[#A1A1AA]">Script Narrateur Public du Matin</h3>
              {resolutionPreview ? (
                resolutionPreview.publicNarratorScript.map((line, i) => (
                  <p key={i} className="text-sm text-white leading-relaxed">
                    {line}
                  </p>
                ))
              ) : (
                <p className="text-xs text-[#A1A1AA]">En attente de la résolution du matin par le Régisseur.</p>
              )}
            </div>
          </section>
        ) : (
          <>
          {game.status === 'vote' && (
            <DayVotePanel
                game={game}
                players={players}
                roles={roles}
                isRegisseur={isRegisseur}
                onVoteApplied={refreshAllData}
            />
            )}
            {game.status === 'finished' && (
            <PostMortemBoard
                game={game}
                players={players}
                roles={roles}
                eventsLog={eventsLog}
            />
            )}
            {/* Navigation Tactile Multi-MJ */}
            <nav className="fixed bottom-0 inset-x-0 z-30 sm:static grid grid-cols-4 gap-1.5 bg-[#18181B]/95 backdrop-blur-md p-2 sm:p-1.5 border-t sm:border border-[#27272A] sm:rounded-2xl shadow-lg">
              <button
                onClick={() => setActiveTab('night')}
                className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'night' ? 'bg-rose-600 text-white' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                <Moon className="w-4 h-4" /> Appels Nuit
              </button>
              <button
                onClick={() => setActiveTab('players')}
                className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'players' ? 'bg-rose-600 text-white' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                <Users className="w-4 h-4" /> Joueurs ({players.filter((p) => p.is_alive).length}/{players.length})
              </button>
              <button
                onClick={() => {
                  setActiveTab('resolution');
                  setResolutionPreview(
                    resolveNightTurn(
                      players,
                      roles,
                      eventsLog,
                      game.turn_number,
                      Boolean(game.settings?.reveal_role_on_death),
                      game.global_modifiers ?? {}
                    )
                  );
                }}
                className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'resolution' ? 'bg-rose-600 text-white' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                <Sparkles className="w-4 h-4" /> Résolution
              </button>
              <button
                onClick={() => setActiveTab('history')}
                className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'history' ? 'bg-rose-600 text-white' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                <RotateCcw className="w-4 h-4" /> Audit / Rollback
              </button>
            </nav>

            {/* ONGLET 1 : FILE D'APPEL NOCTURNE & VERROUILLAGE MULTI-MJ */}
            {activeTab === 'night' && (
              <section className="space-y-4">
                {game.global_modifiers?.village_powers_disabled && (
                  <div className="p-4 rounded-2xl bg-rose-950/60 border border-rose-500/50 text-xs text-rose-200 flex items-center gap-2">
                    <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
                    ALERTE RÈGLES : L’Ancien a été éliminé par le Village. Les pouvoirs spéciaux du Village sont désactivés !
                  </div>
                )}

                {/* Modale de saisie d'action nocturne */}
                {activeRoleForAction && (() => {
                  const currentAbility =
                    activeRoleForAction.abilities.find((a) => a.type === selectedAbilityType) ??
                    activeRoleForAction.abilities[0];
                  const maxTargets = currentAbility?.target_count ?? 1;
                  const actor = players.find((p) => p.is_alive && p.role_id === activeRoleForAction.id);

                  // Identifier la victime actuelle des Loups sur ce tour (pour Sorcière HEAL et Infect Père)
                  const wolfEventsThisTurn = eventsLog.filter(
                    (e) => e.turn_number === game.turn_number && !e.is_cancelled && e.event_type === 'KILL'
                  );
                  const wolfVictimIds = new Set(wolfEventsThisTurn.flatMap((e) => e.target_player_ids));

                  // Filtrer uniquement les joueurs éligibles à cette action
                  const eligiblePlayers = players.filter((p) => {
                    if (!p.is_alive) return false;
                    if (currentAbility?.allow_self === false && actor && p.id === actor.id) return false;

                    if (selectedAbilityType === 'HEAL' || selectedAbilityType === 'CONVERT_CAMP') {
                      return wolfVictimIds.has(p.id);
                    }
                    if (currentAbility?.params?.target_camp_restriction === 'Loups-Garous') {
                      return p.current_camp === 'Loups-Garous';
                    }
                    if (selectedAbilityType === 'KILL' && activeRoleForAction.camp === 'Loups-Garous' && !currentAbility?.params?.target_camp_restriction) {
                      return p.current_camp !== 'Loups-Garous';
                    }
                    return true;
                  });

                  // Révélation instantanée Voyante (INSPECT_ROLE) & Renard (INSPECT_CAMP)
                  const inspectedTargets = eligiblePlayers.filter((p) => selectedTargetIds.includes(p.id));
                  const foxFoundWolf = inspectedTargets.some((p) => p.current_camp === 'Loups-Garous');

                  return (
                    <div className="bg-[#18181B] border-2 border-rose-500 rounded-2xl p-5 space-y-4 shadow-2xl">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-xs font-mono text-rose-400 uppercase">
                            Priorité {activeRoleForAction.wake_priority} • {activeRoleForAction.camp}
                          </span>
                          <h3 className="text-lg font-bold">{activeRoleForAction.name}</h3>
                        </div>
                        <button
                          onClick={() => handleReleaseRoleLock(activeRoleForAction.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#27272A] text-xs flex items-center gap-1 cursor-pointer"
                        >
                          <Unlock className="w-3.5 h-3.5" /> Libérer
                        </button>
                      </div>

                      <p className="text-xs text-amber-700 dark:text-amber-200 bg-amber-500/15 border border-amber-500/30 p-3 rounded-xl">
                        <strong>Guide MJ :</strong> {activeRoleForAction.mj_guide}
                      </p>

                      {activeRoleForAction.abilities.length > 0 && (
                        <div>
                          <label className="block text-xs uppercase text-[#A1A1AA] mb-1.5">Action à effectuer</label>
                          <select
                            value={selectedAbilityType}
                            onChange={(e) => {
                              setSelectedAbilityType(e.target.value);
                              setSelectedTargetIds([]);
                            }}
                            className="w-full h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm font-medium"
                          >
                            {activeRoleForAction.abilities.map((ab, idx) => (
                              <option key={idx} value={ab.type}>
                                {ABILITY_LABELS_FR[ab.type] ?? ab.type} (Max : {ab.target_count} cible{ab.target_count > 1 ? 's' : ''})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Encart de révélation immédiate pour la Voyante */}
                      {selectedAbilityType === 'INSPECT_ROLE' && inspectedTargets.length > 0 && (
                        <div className="p-4 rounded-xl bg-indigo-500/15 border border-indigo-500/40 space-y-1">
                          <p className="text-xs uppercase font-bold text-indigo-400">Vision de la Voyante (À montrer au joueur) :</p>
                          {inspectedTargets.map((target) => {
                            const targetRole = roles.find((r) => r.id === target.role_id);
                            return (
                              <p key={target.id} className="text-base font-bold">
                                {target.full_name} est : <span className="text-rose-500">{targetRole?.name ?? 'Inconnu'}</span> ({target.current_camp})
                              </p>
                            );
                          })}
                        </div>
                      )}

                      {/* Encart de révélation immédiate pour le Renard */}
                      {selectedAbilityType === 'INSPECT_CAMP' && inspectedTargets.length > 0 && (
                        <div className="p-4 rounded-xl bg-amber-500/15 border border-amber-500/40 space-y-1">
                          <p className="text-xs uppercase font-bold text-amber-500">Flair du Renard ({inspectedTargets.length}/{maxTargets} sélectionnés) :</p>
                          <p className="text-sm font-bold">
                            {foxFoundWolf
                              ? 'OUI — Au moins un Loup-Garou se cache dans ce groupe (Le Renard conserve son pouvoir).'
                              : 'NON — Aucun Loup-Garou dans ce groupe (Le Renard perd son pouvoir).'}
                          </p>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs uppercase text-[#A1A1AA] mb-2">
                          Joueurs éligibles ({selectedTargetIds.length} / {maxTargets} max)
                        </label>

                        {eligiblePlayers.length === 0 ? (
                          <p className="text-xs text-[#A1A1AA] p-3 rounded-xl bg-[#09090B] border border-[#27272A]">
                            Aucune cible éligible pour cette action actuellement (ex: aucune victime des Loups à sauver).
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                            {eligiblePlayers.map((p) => {
                              const isSelected = selectedTargetIds.includes(p.id);
                              const limitReached = !isSelected && selectedTargetIds.length >= maxTargets;

                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  disabled={limitReached}
                                  onClick={() =>
                                    setSelectedTargetIds((prev) =>
                                      prev.includes(p.id)
                                        ? prev.filter((id) => id !== p.id)
                                        : prev.length < maxTargets
                                        ? [...prev, p.id]
                                        : prev
                                    )
                                  }
                                  className={`p-3 rounded-xl border text-left text-xs flex items-center justify-between transition ${
                                    isSelected
                                      ? 'bg-rose-600/20 border-rose-500 font-semibold cursor-pointer'
                                      : limitReached
                                      ? 'bg-[#09090B] border-[#27272A] opacity-40 cursor-not-allowed'
                                      : 'bg-[#09090B] border-[#27272A] hover:border-rose-400 cursor-pointer'
                                  }`}
                                >
                                  <span>
                                    {p.badge_number && <strong className="font-mono text-rose-500 mr-1">#{p.badge_number}</strong>}
                                    {p.full_name} {p.zone && `(${p.zone})`}
                                  </span>
                                  {isSelected && <CheckCircle2 className="w-4 h-4 text-rose-500" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={submittingAction || (maxTargets > 0 && selectedTargetIds.length === 0)}
                        onClick={handleSubmitNightAction}
                        className="btn-tactical w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-semibold text-sm text-white cursor-pointer"
                      >
                        {submittingAction ? 'Enregistrement...' : 'Valider l’Action Nocturne'}
                      </button>
                    </div>
                  );
                })()}

                {/* Liste chronologique des rôles à appeler */}
                <div className="space-y-2.5">
                  {nightQueueRoles.map((role) => {
                    const currentLock = locks.find((l) => l.turn_number === game.turn_number && l.role_id === role.id);
                    const isLockedByOther = currentLock && currentLock.locked_by_gm_id !== gmIdentity?.gmId;
                    const alreadyDone = eventsLog.some(
                      (e) =>
                        e.turn_number === game.turn_number &&
                        !e.is_cancelled &&
                        players.find((p) => p.id === e.actor_player_id)?.role_id === role.id
                    );

                    return (
                      <div
                        key={role.id}
                        className="bg-[#18181B] border border-[#27272A] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-[#09090B] border border-[#27272A] text-xs font-mono text-[#A1A1AA]">
                              #{role.wake_priority}
                            </span>
                            <h3 className="font-semibold text-sm">{role.name}</h3>
                            <span className="text-xs text-[#A1A1AA]">({role.camp})</span>
                            {alreadyDone && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-xs">
                                Validé
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#A1A1AA] mt-1 line-clamp-1">{role.mj_guide}</p>
                        </div>

                        <button
                          type="button"
                          disabled={Boolean(isLockedByOther)}
                          onClick={() => handleClaimRoleLock(role)}
                          className={`btn-tactical px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                            isLockedByOther
                              ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                              : 'bg-rose-600 hover:bg-rose-500 text-white'
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5" />
                          {isLockedByOther ? 'Pris en charge par un autre MJ' : 'Prendre en charge'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ONGLET 2 : BASE JOUEURS TERRAIN & TAG ENGINE */}
            {activeTab === 'players' && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setZoneFilter('ALL')}
                    className={`px-3 py-1.5 rounded-lg text-xs cursor-pointer ${
                      zoneFilter === 'ALL' ? 'bg-rose-600 text-white' : 'bg-[#18181B] text-[#A1A1AA]'
                    }`}
                  >
                    Toutes les zones
                  </button>
                  {zones.map((z) => (
                    <button
                      key={z}
                      onClick={() => setZoneFilter(z)}
                      className={`px-3 py-1.5 rounded-lg text-xs cursor-pointer ${
                        zoneFilter === z ? 'bg-rose-600 text-white' : 'bg-[#18181B] text-[#A1A1AA]'
                      }`}
                    >
                      {z}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredPlayers.map((player) => {
                    const role = roles.find((r) => r.id === player.role_id);
                    return (
                      <div
                        key={player.id}
                        className={`bg-[#18181B] border rounded-2xl p-4 space-y-3 ${
                          player.is_alive ? 'border-[#27272A]' : 'border-rose-900/50 opacity-60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-semibold text-sm flex items-center gap-1.5">
                              {!player.is_alive && <Skull className="w-4 h-4 text-rose-500" />}
                              {player.badge_number && <span className="font-mono text-rose-400">#{player.badge_number}</span>}
                              {player.full_name}
                            </h3>
                            <p className="text-xs text-amber-300">
                              {role?.name ?? 'Sans rôle'} • Camp : {player.current_camp}
                            </p>
                            {player.costume_notes && (
                              <p className="text-xs text-[#A1A1AA] mt-1">{player.costume_notes}</p>
                            )}
                          </div>
                          {player.zone && (
                            <span className="px-2 py-0.5 rounded bg-[#09090B] text-xs text-[#A1A1AA]">{player.zone}</span>
                          )}
                        </div>

                        {/* Tags cumulables rapides */}
                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#27272A]">
                          {['MAYOR', 'CHARMED', 'PROTECTED', 'INFECTED', 'EXTRA_VOTES'].map((tag) => {
                            const active = player.status_tags.includes(tag);
                            return (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => handleTogglePlayerTag(player, tag)}
                                className={`px-2 py-1 rounded text-[11px] font-mono flex items-center gap-1 cursor-pointer ${
                                  active
                                    ? 'bg-amber-500/20 border border-amber-500/50 text-amber-300'
                                    : 'bg-[#09090B] border border-[#27272A] text-zinc-500'
                                }`}
                              >
                                <Tag className="w-3 h-3" />
                                {tag}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ONGLET 3 : MOTEUR DE RÉSOLUTION DU MATIN (5 PASSES) */}
            {activeTab === 'resolution' && resolutionPreview && (
              <section className="space-y-4">
                <div className="bg-[#18181B] border border-amber-500/40 rounded-2xl p-5 space-y-3">
                  <h2 className="text-base font-bold text-amber-300">Rapport Technique MJ (Confidentiel)</h2>
                  <ul className="space-y-1.5 text-xs font-mono text-zinc-300">
                    {resolutionPreview.technicalReport.length === 0 ? (
                      <li>Aucune action nocturne enregistrée pour ce tour.</li>
                    ) : (
                      resolutionPreview.technicalReport.map((line, i) => <li key={i}>{line}</li>)
                    )}
                  </ul>
                </div>

                <div className="bg-[#18181B] border border-emerald-500/40 rounded-2xl p-5 space-y-3">
                  <h2 className="text-base font-bold text-emerald-300">Script Narrateur Public (Zéro-Spoiler)</h2>
                  <div className="space-y-2 text-sm text-white">
                    {resolutionPreview.publicNarratorScript.map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </div>
                </div>

                {isRegisseur && (
                  <SlideToConfirm
                    label="Glisser pour appliquer le réveil du matin"
                    variant="emerald"
                    disabled={applyingResolution}
                    onConfirm={handleApplyMorningResolution}
                  />
                )}
              </section>
            )}

            {/* ONGLET 4 : AUDIT LOG & TIME-TRAVEL (ROLLBACK) */}
            {activeTab === 'history' && (
              <section className="space-y-3">
                {eventsLog.map((ev) => {
                  const actor = players.find((p) => p.id === ev.actor_player_id);
                  return (
                    <div
                      key={ev.id}
                      className={`bg-[#18181B] border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 ${
                        ev.is_cancelled ? 'border-zinc-800 opacity-50' : 'border-[#27272A]'
                      }`}
                    >
                      <div className="text-xs space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-rose-400">Tour {ev.turn_number}</span>
                          <span className="font-bold text-white">{ev.event_type}</span>
                          {ev.is_cancelled && <span className="text-rose-400">(ANNULÉ)</span>}
                        </div>
                        <p className="text-[#A1A1AA]">
                          Acteur : {actor?.full_name ?? 'Système'} • Cibles : {ev.target_player_ids.length} joueur(s)
                        </p>
                      </div>

                      {isRegisseur && !ev.is_cancelled && (
                        <button
                          type="button"
                          onClick={() => handleRollbackEvent(ev.id, ev.pre_event_snapshot)}
                          className="btn-tactical px-3 rounded-xl bg-rose-600/20 border border-rose-500/40 hover:bg-rose-600/30 text-rose-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Rollback
                        </button>
                      )}
                    </div>
                  );
                })}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
export default function LiveRegiePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-sm text-[#A1A1AA]">
          Chargement de la salle de régie...
        </div>
      }
    >
      <LiveRegieContent />
    </Suspense>
  );
}