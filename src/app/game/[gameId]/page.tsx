'use client';

import { Suspense, useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { TeamInvitesPanel } from '@/components/game/TeamInvitesPanel';
import {
  ArrowLeft,
  Wifi,
  WifiOff,
  Moon,
  Sun,
  Sparkles,
  Vote,
  Users,
  ScrollText,
  Lock,
  Unlock,
  CheckCircle2,
  Skull,
  Heart,
  Trophy,
  Download,
  ShieldCheck,
  Loader2,
  Clock,
  Volume2,
} from 'lucide-react';

interface GameData {
  id: string;
  owner_id: string;
  title: string;
  join_code: string;
  status: 'setup' | 'night' | 'resolution' | 'day' | 'vote' | 'finished';
  turn_number: number;
  timer_ends_at: string | null;
  winner_camp: string | null;
  winner_reason: string | null;
}

interface RoleAbility {
  type: string;
  target_count: number;
  allow_self?: boolean;
  params?: {
    target_camp_restriction?: string;
    [key: string]: unknown;
  };
}

interface RoleCatalogItem {
  id: string;
  name: string;
  camp: string;
  wake_priority: number;
  mj_guide: string;
  abilities: RoleAbility[];
}

interface PlayerRecord {
  id: string;
  full_name: string;
  badge_number: string | null;
  zone: string | null;
  role_id: string | null;
  current_camp: string;
  is_alive: boolean;
  death_turn: number | null;
  death_reason: string | null;
}

interface EventLogRecord {
  id: string;
  turn_number: number;
  event_type: string;
  target_player_ids: string[];
  is_cancelled: boolean;
  created_at: string;
}

interface RoleLockRecord {
  role_id: string;
  locked_by_name: string;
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
  const gameId = params?.gameId;
  const router = useRouter();
  const supabase = createClient();

  const [game, setGame] = useState<GameData | null>(null);
  const [roles, setRoles] = useState<RoleCatalogItem[]>([]);
  const [players, setPlayers] = useState<PlayerRecord[]>([]);
  const [eventsLog, setEventsLog] = useState<EventLogRecord[]>([]);
  const [roleLocks, setRoleLocks] = useState<RoleLockRecord[]>([]);

  const [isRegisseur, setIsRegisseur] = useState(false);
  const [gmRoleType, setGmRoleType] = useState<'regisseur' | 'mj_terrain' | 'regie_son'>('regisseur');
  const [gmDisplayName, setGmDisplayName] = useState('Régisseur');
  const [gmAssignedZone, setGmAssignedZone] = useState<string | null>(null);
  const [filterByMyZone, setFilterByMyZone] = useState(false);

  const [activeTab, setActiveTab] = useState<'night' | 'morning' | 'players' | 'journal'>('night');
  const [isOnline, setIsOnline] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  // États action nocturne
  const [activeRoleForAction, setActiveRoleForAction] = useState<RoleCatalogItem | null>(null);
  const [selectedAbilityType, setSelectedAbilityType] = useState<string>('');
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([]);
  const [submittingAction, setSubmittingAction] = useState(false);

  // États vote diurne
  const [voteTargetId, setVoteTargetId] = useState<string>('');
  const [submittingVote, setSubmittingVote] = useState(false);

  const isNonSpoilSound = gmRoleType === 'regie_son';

  const loadGameState = useCallback(async () => {
    if (!gameId) return;

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const [{ data: gameRow }, { data: rolesRows }, { data: playersRows }, { data: eventsRows }] =
      await Promise.all([
        supabase.from('games').select('*').eq('id', gameId).single(),
        supabase.from('roles_catalog').select('*').order('wake_priority', { ascending: true }),
        supabase.from('players').select('*').eq('game_id', gameId).order('full_name', { ascending: true }),
        supabase
          .from('game_events_log')
          .select('*')
          .eq('game_id', gameId)
          .order('created_at', { ascending: false }),
      ]);

    if (gameRow) {
      const typedGame = gameRow as GameData;
      setGame(typedGame);

      // Déterminer le rôle du MJ connecté (propriétaire, table game_gms ou stockage local du lien)
      let resolvedRole: 'regisseur' | 'mj_terrain' | 'regie_son' = 'mj_terrain';
      let resolvedName = 'MJ Terrain';
      let resolvedZone: string | null = null;

      if (user && typedGame.owner_id === user.id) {
        resolvedRole = 'regisseur';
        resolvedName = 'Régisseur Principal';
      } else {
        const savedLocal = localStorage.getItem(`lupus_gm_${gameId}`);
        if (savedLocal) {
          try {
            const parsed = JSON.parse(savedLocal);
            if (parsed.roleType) resolvedRole = parsed.roleType;
            if (parsed.displayName) resolvedName = parsed.displayName;
            if (parsed.assignedZone) resolvedZone = parsed.assignedZone;
          } catch {}
        }

        if (user) {
          const { data: gmRow } = await supabase
            .from('game_gms')
            .select('display_name, role_type, assigned_zone')
            .eq('game_id', gameId)
            .eq('user_id', user.id)
            .maybeSingle();

          if (gmRow) {
            if (gmRow.role_type) resolvedRole = gmRow.role_type as 'regisseur' | 'mj_terrain' | 'regie_son';
            if (gmRow.display_name) resolvedName = gmRow.display_name;
            if (gmRow.assigned_zone) resolvedZone = gmRow.assigned_zone;
          }
        }
      }

      setGmRoleType(resolvedRole);
      setIsRegisseur(resolvedRole === 'regisseur');
      setGmDisplayName(resolvedName);
      setGmAssignedZone(resolvedZone);
    }

    if (rolesRows) setRoles(rolesRows as RoleCatalogItem[]);
    if (playersRows) setPlayers(playersRows as PlayerRecord[]);
    if (eventsRows) setEventsLog(eventsRows as EventLogRecord[]);
    setLoading(false);
  }, [gameId, supabase]);

  useEffect(() => {
    loadGameState();
  }, [loadGameState]);

  // Suivi réseau en ligne / hors-ligne
  useEffect(() => {
    const updateOnline = () => setIsOnline(navigator.onLine);
    updateOnline();
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  // Décompte du Chrono Maître
  useEffect(() => {
    if (!game?.timer_ends_at) {
      setSecondsLeft(null);
      return;
    }

    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(game.timer_ends_at!).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [game?.timer_ends_at]);

  // Abonnement Supabase Realtime sur la partie
  useEffect(() => {
    if (!gameId) return;

    const channel = supabase
      .channel(`live_game_${gameId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'games', filter: `id=eq.${gameId}` }, () => {
        loadGameState();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `game_id=eq.${gameId}` }, () => {
        loadGameState();
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_events_log', filter: `game_id=eq.${gameId}` },
        () => {
          loadGameState();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [gameId, loadGameState, supabase]);

  async function handlePhaseTransition(nextStatus: GameData['status']) {
    if (!game || !isRegisseur) return;
    const nextTurn = nextStatus === 'night' && game.status !== 'setup' ? game.turn_number + 1 : game.turn_number;

    const updates: Partial<GameData> = {
      status: nextStatus,
      turn_number: nextTurn,
    };

    if (nextStatus === 'finished' && !game.winner_camp) {
      const aliveWolves = players.filter((p) => p.is_alive && p.current_camp === 'Loups-Garous').length;
      updates.winner_camp = aliveWolves === 0 ? 'Village' : 'Loups-Garous';
      updates.winner_reason =
        aliveWolves === 0
          ? 'Tous les Loups-Garous et menaces nocturnes ont été éliminés.'
          : 'Les Loups-Garous ont pris le contrôle du village.';
    }

    await supabase.from('games').update(updates).eq('id', game.id);
    if (nextStatus === 'resolution') setActiveTab('morning');
    if (nextStatus === 'night') setActiveTab('night');
    await loadGameState();
  }

  async function handleStartTimer(minutes: number | null) {
    if (!game || !isRegisseur) return;
    const timerEndsAt = minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : null;
    await supabase.from('games').update({ timer_ends_at: timerEndsAt }).eq('id', game.id);
    await loadGameState();
  }

  function handleAcquireRoleLock(role: RoleCatalogItem) {
    setRoleLocks((prev) => [...prev.filter((l) => l.role_id !== role.id), { role_id: role.id, locked_by_name: gmDisplayName }]);
    setActiveRoleForAction(role);
    setSelectedAbilityType(role.abilities[0]?.type ?? 'CUSTOM_NARRATIVE');
    setSelectedTargetIds([]);
  }

  function handleReleaseRoleLock(roleId: string) {
    setRoleLocks((prev) => prev.filter((l) => l.role_id !== roleId));
    setActiveRoleForAction(null);
    setSelectedTargetIds([]);
  }

  async function handleSubmitNightAction() {
    if (!game || !activeRoleForAction) return;
    setSubmittingAction(true);

    try {
      const { error } = await supabase.from('game_events_log').insert({
        game_id: game.id,
        turn_number: game.turn_number,
        event_type: selectedAbilityType,
        target_player_ids: selectedTargetIds,
        is_cancelled: false,
      });

      if (error) throw error;

      handleReleaseRoleLock(activeRoleForAction.id);
      await loadGameState();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement de l’action.');
    } finally {
      setSubmittingAction(false);
    }
  }

  async function handleApplyMorningDeaths() {
    if (!game || !isRegisseur) return;

    const turnEvents = eventsLog.filter((e) => e.turn_number === game.turn_number && !e.is_cancelled);
    const healedIds = new Set(
      turnEvents.filter((e) => e.event_type === 'HEAL' || e.event_type === 'PROTECT').flatMap((e) => e.target_player_ids)
    );
    const killedIds = turnEvents
      .filter((e) => e.event_type === 'KILL' || e.event_type === 'ABSOLUTE_KILL')
      .flatMap((e) => e.target_player_ids)
      .filter((id) => !healedIds.has(id));

    for (const victimId of killedIds) {
      await supabase
        .from('players')
        .update({
          is_alive: false,
          death_turn: game.turn_number,
          death_reason: 'Attaque nocturne',
        })
        .eq('id', victimId);
    }

    await handlePhaseTransition('day');
  }

  async function handleConfirmDayVote() {
    if (!game || !voteTargetId) return;
    setSubmittingVote(true);

    try {
      await supabase
        .from('players')
        .update({
          is_alive: false,
          death_turn: game.turn_number,
          death_reason: 'Vote du Village',
        })
        .eq('id', voteTargetId);

      await supabase.from('game_events_log').insert({
        game_id: game.id,
        turn_number: game.turn_number,
        event_type: 'DAY_VOTE_EXECUTION',
        target_player_ids: [voteTargetId],
        is_cancelled: false,
      });

      setVoteTargetId('');
      await loadGameState();
    } finally {
      setSubmittingVote(false);
    }
  }

  function handleExportPostMortem() {
    if (!game) return;
    const lines = [
      `LUPUS REGIA — BILAN POST-MORTEM`,
      `Session : ${game.title} (${game.join_code})`,
      `Vainqueur : ${game.winner_camp ?? 'Non défini'} — ${game.winner_reason ?? ''}`,
      ``,
      `--- DISTRIBUTION DES RÔLES ---`,
      ...players.map((p) => {
        const roleName = roles.find((r) => r.id === p.role_id)?.name ?? 'Sans rôle';
        return `- ${p.full_name} : ${roleName} (${p.current_camp}) | ${
          p.is_alive ? 'Survivant' : `Éliminé Tour ${p.death_turn ?? '?'} (${p.death_reason ?? ''})`
        }`;
      }),
      ``,
      `--- CHRONOLOGIE ---`,
      ...eventsLog.map(
        (ev) =>
          `[Tour ${ev.turn_number}] ${ABILITY_LABELS_FR[ev.event_type] ?? ev.event_type} -> ${ev.target_player_ids
            .map((id) => players.find((p) => p.id === id)?.full_name ?? id)
            .join(', ')}`
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bilan-${game.join_code.toLowerCase()}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (loading || !game) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-rose-600" />
      </main>
    );
  }

  // Rôles actifs présents dans la partie (triés par ordre de réveil)
  const activeRolesInGame = roles.filter((r) => players.some((p) => p.is_alive && p.role_id === r.id));

  // Filtrage éventuel par la zone du MJ Terrain
  const visiblePlayers =
    filterByMyZone && gmAssignedZone
      ? players.filter((p) => p.zone?.toLowerCase() === gmAssignedZone.toLowerCase())
      : players;

  return (
    <div className="min-h-screen flex flex-col">
      {/* EN-TÊTE ADAPTATIF CLAIR / SOMBRE */}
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
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold uppercase bg-rose-500/20 text-rose-500 border border-rose-500/30">
                  {game.status} • T{game.turn_number}
                </span>
              </div>
              <p className="text-[11px] text-[#A1A1AA] truncate">
                {gmDisplayName} •{' '}
                {gmRoleType === 'regisseur'
                  ? 'Régisseur'
                  : gmRoleType === 'regie_son'
                  ? 'Régie Son (Non-Spoil)'
                  : `MJ Terrain${gmAssignedZone ? ` (${gmAssignedZone})` : ''}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {secondsLeft !== null && secondsLeft > 0 && (
              <span className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 font-mono font-bold text-xs text-amber-500 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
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

      {/* CONTENU PRINCIPAL */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-5 pb-28 sm:pb-10 space-y-5">
        {/* ===================================================================
            VUE SPÉCIALE : RÉGIE SON & LUMIÈRE (100 % NON-SPOIL)
           =================================================================== */}
        {isNonSpoilSound ? (
          <section className="space-y-5">
            <div className="bg-[#18181B] border border-emerald-500/40 rounded-3xl p-6 space-y-4 shadow-lg">
              <div className="flex items-center justify-between">
                <span className="px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-bold uppercase flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5" /> Mode Régie Son • Sans Spoil
                </span>
                <span className="font-mono text-xs text-[#A1A1AA]">Tour {game.turn_number}</span>
              </div>

              <div className="text-center py-8 px-4 rounded-2xl bg-[#09090B] border border-[#27272A] space-y-2">
                <p className="text-xs uppercase tracking-widest text-[#A1A1AA]">Ambiance & Phase en cours</p>
                <h2 className="text-2xl sm:text-3xl font-extrabold uppercase text-rose-500">
                  {game.status === 'night'
                    ? '🌙 Nuit — Musique d’ambiance nocturne'
                    : game.status === 'resolution'
                    ? '🌅 Aube — Réveil du Village'
                    : game.status === 'day'
                    ? '☀️ Jour — Débats du Village'
                    : game.status === 'vote'
                    ? '⚖️ Scrutin — Tension & Vote'
                    : game.status === 'finished'
                    ? '🏆 Partie Terminée'
                    : '⏳ En attente de lancement'}
                </h2>
                {secondsLeft !== null && secondsLeft > 0 && (
                  <p className="text-4xl font-mono font-bold text-amber-500 pt-2">
                    {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
                  </p>
                )}
              </div>
            </div>

            <div className="bg-[#18181B] border border-[#27272A] rounded-3xl p-6 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
                État Public du Village ({players.filter((p) => p.is_alive).length} vivants / {players.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {players.map((p) => (
                  <div
                    key={p.id}
                    className={`p-3.5 rounded-2xl border flex items-center justify-between text-xs ${
                      p.is_alive
                        ? 'bg-[#09090B] border-emerald-500/30 font-semibold'
                        : 'bg-[#09090B] border-[#27272A] opacity-60 line-through'
                    }`}
                  >
                    <span>
                      {p.badge_number && <strong className="font-mono text-rose-500 mr-1.5">#{p.badge_number}</strong>}
                      {p.full_name}
                    </span>
                    <span className={p.is_alive ? 'text-emerald-400' : 'text-rose-500'}>
                      {p.is_alive ? 'En vie' : `Éliminé (T${p.death_turn ?? '?'})`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : (
          /* ===================================================================
              VUE RÉGISSEUR & MJ TERRAIN
             =================================================================== */
          <>
            {/* MACHINE À ÉTATS & CHRONOS MAÎTRES (RÉGISSEUR UNIQUEMENT) */}
            {isRegisseur && (
              <section className="bg-[#18181B] border border-[#27272A] rounded-3xl p-4 sm:p-5 space-y-3 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-rose-500">
                    Machine à États & Chronos Maîtres
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleStartTimer(3)}
                      className="px-2.5 py-1 rounded-lg bg-[#27272A] text-xs font-mono hover:border-amber-500 cursor-pointer"
                    >
                      Chrono 3m
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartTimer(5)}
                      className="px-2.5 py-1 rounded-lg bg-[#27272A] text-xs font-mono hover:border-amber-500 cursor-pointer"
                    >
                      Chrono 5m
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartTimer(null)}
                      className="px-2.5 py-1 rounded-lg bg-[#27272A] text-xs font-mono text-rose-500 cursor-pointer"
                    >
                      Stop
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

            {/* ÉCRAN POST-MORTEM SI PARTIE TERMINÉE */}
            {game.status === 'finished' && (
              <section className="space-y-5">
                <div className="bg-gradient-to-r from-amber-500/15 via-[#18181B] to-rose-500/15 border border-amber-500/40 rounded-3xl p-6 space-y-4 shadow-md">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-500">
                        <Trophy className="w-6 h-6" />
                      </div>
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-amber-500">
                          Partie Terminée • Post-Mortem
                        </span>
                        <h2 className="text-xl sm:text-2xl font-bold">Victoire : {game.winner_camp}</h2>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleExportPostMortem}
                      className="btn-tactical px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-xs flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" /> Exporter le Bilan (.txt)
                    </button>
                  </div>

                  <p className="text-sm text-[#A1A1AA]">{game.winner_reason}</p>

                  <div className="flex items-center gap-2 text-xs text-emerald-400 pt-2 border-t border-[#27272A]">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>
                      Conformité RGPD : les photos terrain de cette session seront automatiquement purgées 30 jours après clôture.
                    </span>
                  </div>
                </div>

                <div className="bg-[#18181B] border border-[#27272A] rounded-3xl p-6 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
                    Révélation Complète des Rôles ({players.length} joueurs)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {players.map((p) => {
                      const roleObj = roles.find((r) => r.id === p.role_id);
                      return (
                        <div
                          key={p.id}
                          className={`p-3.5 rounded-2xl border flex items-center justify-between text-xs ${
                            p.is_alive
                              ? 'bg-[#09090B] border-emerald-500/30'
                              : 'bg-[#09090B] border-[#27272A] opacity-75'
                          }`}
                        >
                          <div>
                            <p className="font-bold text-sm flex items-center gap-1.5">
                              {p.is_alive ? (
                                <Heart className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Skull className="w-3.5 h-3.5 text-rose-500" />
                              )}
                              {p.full_name}
                            </p>
                            <p className="text-amber-500 font-semibold mt-0.5">
                              {roleObj?.name ?? 'Non attribué'} • Camp : {p.current_camp}
                            </p>
                            {!p.is_alive && (
                              <p className="text-[11px] text-[#A1A1AA]">
                                Éliminé Tour {p.death_turn ?? '?'} ({p.death_reason ?? 'Action'})
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* NAVIGATION TACTILE (FIXE EN BAS SUR MOBILE, EN HAUT SUR DESKTOP) */}
            <nav className="fixed bottom-0 inset-x-0 z-30 sm:static grid grid-cols-4 gap-1.5 bg-[#18181B]/95 backdrop-blur-md p-2 sm:p-1.5 border-t sm:border border-[#27272A] sm:rounded-2xl shadow-lg">
              <button
                type="button"
                onClick={() => setActiveTab('night')}
                className={`btn-tactical rounded-xl text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
                  activeTab === 'night' ? 'bg-rose-600 text-white' : 'text-[#A1A1AA]'
                }`}
              >
                <Moon className="w-4 h-4" />
                <span>Nuit</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('morning')}
                className={`btn-tactical rounded-xl text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
                  activeTab === 'morning' ? 'bg-rose-600 text-white' : 'text-[#A1A1AA]'
                }`}
              >
                <Sun className="w-4 h-4" />
                <span>Matin & Vote</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('players')}
                className={`btn-tactical rounded-xl text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
                  activeTab === 'players' ? 'bg-rose-600 text-white' : 'text-[#A1A1AA]'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Joueurs & Équipe</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('journal')}
                className={`btn-tactical rounded-xl text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
                  activeTab === 'journal' ? 'bg-rose-600 text-white' : 'text-[#A1A1AA]'
                }`}
              >
                <ScrollText className="w-4 h-4" />
                <span>Journal</span>
              </button>
            </nav>

            {/* ===============================================================
                ONGLET 1 : ORDRE DE RÉVEIL NOCTURNE & ACTIONS FILTRÉES
               =============================================================== */}
            {activeTab === 'night' && (
              <section className="space-y-4">
                {activeRoleForAction &&
                  (() => {
                    const currentAbility =
                      activeRoleForAction.abilities.find((a) => a.type === selectedAbilityType) ??
                      activeRoleForAction.abilities[0];
                    const maxTargets = currentAbility?.target_count ?? 1;
                    const actor = players.find((p) => p.is_alive && p.role_id === activeRoleForAction.id);

                    const wolfEventsThisTurn = eventsLog.filter(
                      (e) => e.turn_number === game.turn_number && !e.is_cancelled && e.event_type === 'KILL'
                    );
                    const wolfVictimIds = new Set(wolfEventsThisTurn.flatMap((e) => e.target_player_ids));

                    const eligiblePlayers = players.filter((p) => {
                      if (!p.is_alive) return false;
                      if (currentAbility?.allow_self === false && actor && p.id === actor.id) return false;

                      if (selectedAbilityType === 'HEAL' || selectedAbilityType === 'CONVERT_CAMP') {
                        return wolfVictimIds.has(p.id);
                      }
                      if (currentAbility?.params?.target_camp_restriction === 'Loups-Garous') {
                        return p.current_camp === 'Loups-Garous';
                      }
                      if (
                        selectedAbilityType === 'KILL' &&
                        activeRoleForAction.camp === 'Loups-Garous' &&
                        !currentAbility?.params?.target_camp_restriction
                      ) {
                        return p.current_camp !== 'Loups-Garous';
                      }
                      return true;
                    });

                    const inspectedTargets = eligiblePlayers.filter((p) => selectedTargetIds.includes(p.id));
                    const foxFoundWolf = inspectedTargets.some((p) => p.current_camp === 'Loups-Garous');

                    return (
                      <div className="bg-[#18181B] border-2 border-rose-500 rounded-3xl p-5 space-y-4 shadow-xl">
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="text-xs font-mono text-rose-500 uppercase">
                              Priorité {activeRoleForAction.wake_priority} • {activeRoleForAction.camp}
                            </span>
                            <h3 className="text-lg font-bold">{activeRoleForAction.name}</h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleReleaseRoleLock(activeRoleForAction.id)}
                            className="px-3 py-1.5 rounded-xl bg-[#27272A] text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Unlock className="w-3.5 h-3.5" /> Libérer
                          </button>
                        </div>

                        <p className="text-xs text-amber-400 bg-amber-500/15 border border-amber-500/30 p-3.5 rounded-2xl">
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
                                  {ABILITY_LABELS_FR[ab.type] ?? ab.type} (Max : {ab.target_count} cible
                                  {ab.target_count > 1 ? 's' : ''})
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {selectedAbilityType === 'INSPECT_ROLE' && inspectedTargets.length > 0 && (
                          <div className="p-4 rounded-2xl bg-indigo-500/15 border border-indigo-500/40 space-y-1">
                            <p className="text-xs uppercase font-bold text-indigo-400">
                              Vision de la Voyante (À montrer au joueur) :
                            </p>
                            {inspectedTargets.map((target) => {
                              const targetRole = roles.find((r) => r.id === target.role_id);
                              return (
                                <p key={target.id} className="text-base font-bold">
                                  {target.full_name} est :{' '}
                                  <span className="text-rose-500">{targetRole?.name ?? 'Inconnu'}</span> ({target.current_camp})
                                </p>
                              );
                            })}
                          </div>
                        )}

                        {selectedAbilityType === 'INSPECT_CAMP' && inspectedTargets.length > 0 && (
                          <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/40 space-y-1">
                            <p className="text-xs uppercase font-bold text-amber-500">
                              Flair du Renard ({inspectedTargets.length}/{maxTargets} sélectionnés) :
                            </p>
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
                            <p className="text-xs text-[#A1A1AA] p-3.5 rounded-2xl bg-[#09090B] border border-[#27272A]">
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
                                      {p.badge_number && (
                                        <strong className="font-mono text-rose-500 mr-1">#{p.badge_number}</strong>
                                      )}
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

                <div className="space-y-2.5">
                  {activeRolesInGame.length === 0 ? (
                    <div className="bg-[#18181B] border border-[#27272A] rounded-3xl p-8 text-center text-xs text-[#A1A1AA]">
                      Aucun rôle actif attribué pour le moment. Allez dans « Joueurs & Équipe » pour distribuer les rôles.
                    </div>
                  ) : (
                    activeRolesInGame.map((role) => {
                      const lock = roleLocks.find((l) => l.role_id === role.id);
                      const holders = players.filter((p) => p.is_alive && p.role_id === role.id);

                      return (
                        <div
                          key={role.id}
                          className="bg-[#18181B] border border-[#27272A] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-lg bg-[#27272A] font-mono text-[11px] font-bold">
                                #{role.wake_priority}
                              </span>
                              <h3 className="font-bold text-sm">{role.name}</h3>
                              <span className="text-[11px] text-[#A1A1AA]">({role.camp})</span>
                            </div>
                            <p className="text-xs text-[#A1A1AA]">
                              Incarné par :{' '}
                              <strong className="text-white">{holders.map((h) => h.full_name).join(', ')}</strong>
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleAcquireRoleLock(role)}
                            className="btn-tactical px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            {lock ? `Pris par ${lock.locked_by_name}` : 'Réveiller ce rôle'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            )}

            {/* ===============================================================
                ONGLET 2 : RÉSOLUTION MATINALE & SCRUTIN DIURNE
               =============================================================== */}
            {activeTab === 'morning' && (
              <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-[#18181B] border border-[#27272A] rounded-3xl p-5 space-y-4">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-amber-500">
                    Bilan de la Nuit {game.turn_number}
                  </h2>

                  <div className="space-y-2">
                    {eventsLog.filter((e) => e.turn_number === game.turn_number).length === 0 ? (
                      <p className="text-xs text-[#A1A1AA]">Aucune action enregistrée cette nuit.</p>
                    ) : (
                      eventsLog
                        .filter((e) => e.turn_number === game.turn_number)
                        .map((ev) => (
                          <div
                            key={ev.id}
                            className="p-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs flex items-center justify-between"
                          >
                            <span>
                              <strong>{ABILITY_LABELS_FR[ev.event_type] ?? ev.event_type}</strong> →{' '}
                              {ev.target_player_ids
                                .map((id) => players.find((p) => p.id === id)?.full_name ?? 'Inconnu')
                                .join(', ')}
                            </span>
                          </div>
                        ))
                    )}
                  </div>

                  {isRegisseur && (
                    <button
                      type="button"
                      onClick={handleApplyMorningDeaths}
                      className="btn-tactical w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-xs cursor-pointer"
                    >
                      Appliquer les Décès & Passer au Jour
                    </button>
                  )}
                </div>

                <div className="bg-[#18181B] border border-[#27272A] rounded-3xl p-5 space-y-4">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-rose-500">
                    Scrutin du Village (Élimination Diurne)
                  </h2>

                  <select
                    value={voteTargetId}
                    onChange={(e) => setVoteTargetId(e.target.value)}
                    className="w-full h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
                  >
                    <option value="">-- Sélectionner le joueur condamné par le village --</option>
                    {players
                      .filter((p) => p.is_alive)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.badge_number ? `#${p.badge_number} ` : ''}
                          {p.full_name}
                        </option>
                      ))}
                  </select>

                  <button
                    type="button"
                    disabled={!voteTargetId || submittingVote}
                    onClick={handleConfirmDayVote}
                    className="btn-tactical w-full rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-semibold text-xs cursor-pointer"
                  >
                    {submittingVote ? 'Validation...' : 'Exécuter la Sentence du Village'}
                  </button>
                </div>
              </section>
            )}

            {/* ===============================================================
                ONGLET 3 : JOUEURS & GESTION DES LIENS D'ÉQUIPE MJ
               =============================================================== */}
            {activeTab === 'players' && (
              <section className="space-y-5">
                {/* Panneau de génération de liens nominatifs (sans e-mail) pour MJ Terrain, Co-Régisseur & Régie Son */}
                <TeamInvitesPanel gameId={game.id} isRegisseur={isRegisseur} />

                <div className="bg-[#18181B] border border-[#27272A] rounded-3xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold uppercase tracking-wider">
                      Liste des Joueurs ({visiblePlayers.length})
                    </h2>
                    {gmAssignedZone && (
                      <button
                        type="button"
                        onClick={() => setFilterByMyZone((prev) => !prev)}
                        className="px-3 py-1.5 rounded-xl bg-[#27272A] text-xs font-semibold cursor-pointer"
                      >
                        {filterByMyZone ? 'Voir tout le village' : `Filtrer ma zone (${gmAssignedZone})`}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {visiblePlayers.map((p) => {
                      const roleObj = roles.find((r) => r.id === p.role_id);
                      return (
                        <div
                          key={p.id}
                          className={`p-3.5 rounded-2xl border text-xs space-y-1 ${
                            p.is_alive
                              ? 'bg-[#09090B] border-[#27272A]'
                              : 'bg-[#09090B] border-rose-500/30 opacity-65'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-sm">
                              {p.badge_number && (
                                <strong className="font-mono text-rose-500 mr-1">#{p.badge_number}</strong>
                              )}
                              {p.full_name}
                            </span>
                            <span className={p.is_alive ? 'text-emerald-400 font-semibold' : 'text-rose-500'}>
                              {p.is_alive ? 'Vivant' : `Mort T${p.death_turn ?? '?'}`}
                            </span>
                          </div>
                          <p className="text-amber-500 font-semibold">
                            {roleObj?.name ?? 'Rôle non attribué'} • {p.current_camp}
                          </p>
                          {p.zone && <p className="text-[#A1A1AA]">Zone : {p.zone}</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* ===============================================================
                ONGLET 4 : JOURNAL CHRONOLOGIQUE
               =============================================================== */}
            {activeTab === 'journal' && (
              <section className="bg-[#18181B] border border-[#27272A] rounded-3xl p-5 space-y-3">
                <h2 className="text-sm font-bold uppercase tracking-wider">
                  Chronologie Complète de la Partie ({eventsLog.length})
                </h2>
                {eventsLog.length === 0 ? (
                  <p className="text-xs text-[#A1A1AA]">Aucun événement enregistré pour le moment.</p>
                ) : (
                  <div className="space-y-2">
                    {eventsLog.map((ev) => (
                      <div
                        key={ev.id}
                        className="p-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs flex items-center justify-between gap-2"
                      >
                        <span>
                          <strong className="font-mono text-rose-500 mr-2">[T{ev.turn_number}]</strong>
                          <strong>{ABILITY_LABELS_FR[ev.event_type] ?? ev.event_type}</strong> —{' '}
                          {ev.target_player_ids
                            .map((id) => players.find((p) => p.id === id)?.full_name ?? id)
                            .join(', ')}
                        </span>
                        <span className="font-mono text-[11px] text-[#A1A1AA] shrink-0">
                          {new Date(ev.created_at).toLocaleTimeString('fr-FR', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default function LiveGamePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-rose-600" />
        </main>
      }
    >
      <LiveRegieContent />
    </Suspense>
  );
}