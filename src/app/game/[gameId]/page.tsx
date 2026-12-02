'use client';

import { Suspense, useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { TeamInvitesPanel } from '@/components/game/TeamInvitesPanel';
import { CompositionBuilderModal } from '@/components/game/CompositionBuilderModal';
import {
  ArrowLeft,
  Wifi,
  WifiOff,
  Moon,
  Sun,
  Sparkles,
  Vote,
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
  EyeOff,
  AlertTriangle,
  UserPlus,
  Trash2,
  Shuffle,
  Edit3,
  Check,
  X,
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
  KILL: 'Attaque des Loups-Garous',
  ABSOLUTE_KILL: 'Élimination absolue (Potion de mort / Tir / Loup Blanc)',
  PROTECT: 'Protection nocturne (Salvateur / Garde)',
  HEAL: 'Potion de Vie (Sorcière)',
  INSPECT_ROLE: 'Sondage de rôle (Voyante)',
  INSPECT_CAMP: 'Flair d’un groupe de 3 (Renard)',
  LINK_PLAYERS: 'Liaison (Cupidon / Enfant Sauvage)',
  CONVERT_CAMP: 'Infection (Infect Père des Loups)',
  BLOCK_ABILITY: 'Neutralisation des pouvoirs',
  MODIFY_VOTE_WEIGHT: 'Malédiction +2 voix (Corbeau)',
  CUSTOM_NARRATIVE: 'Action spéciale / Charmer (Joueur de Flûte)',
  MORNING_DEATHS_COMMITTED: 'Publication officielle des morts de la nuit',
  DAY_VOTE_EXECUTION: 'Exécution par le Vote du Village',
};

function parseAbilities(rawAbilities: unknown): RoleAbility[] {
  if (Array.isArray(rawAbilities)) return rawAbilities as RoleAbility[];
  if (typeof rawAbilities === 'string') {
    try {
      const parsed = JSON.parse(rawAbilities);
      return Array.isArray(parsed) ? (parsed as RoleAbility[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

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

  const [regisseurTab, setRegisseurTab] = useState<'live' | 'team' | 'journal'>('live');
  const [isOnline, setIsOnline] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [processingTransition, setProcessingTransition] = useState(false);

  // États action nocturne
  const [activeRoleForAction, setActiveRoleForAction] = useState<RoleCatalogItem | null>(null);
  const [selectedAbilityType, setSelectedAbilityType] = useState<string>('');
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([]);
  const [submittingAction, setSubmittingAction] = useState(false);

  // États vote diurne
  const [voteTargetId, setVoteTargetId] = useState<string>('');
  const [submittingVote, setSubmittingVote] = useState(false);

  // États gestion joueurs en direct (Régisseur / Co-Régisseur uniquement)
  const [isCompoModalOpen, setIsCompoModalOpen] = useState(false);
  const [newPlayerBadge, setNewPlayerBadge] = useState('');
  const [newPlayerName, setNewPlayerName] = useState('');
  const [newPlayerZone, setNewPlayerZone] = useState('');
  const [newPlayerRoleId, setNewPlayerRoleId] = useState('');
  const [addingPlayer, setAddingPlayer] = useState(false);

  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editBadge, setEditBadge] = useState('');
  const [editZone, setEditZone] = useState('');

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

    if (rolesRows) {
      const normalizedRoles = (rolesRows as RoleCatalogItem[]).map((r) => ({
        ...r,
        abilities: parseAbilities(r.abilities),
      }));
      setRoles(normalizedRoles);
      setNewPlayerRoleId((prev) => {
        if (prev) return prev;
        const villager = normalizedRoles.find((r) => r.name.toLowerCase().includes('simple villageois'));
        return villager?.id ?? normalizedRoles[0]?.id ?? '';
      });
    }
    if (playersRows) setPlayers(playersRows as PlayerRecord[]);
    if (eventsRows) setEventsLog(eventsRows as EventLogRecord[]);
    setLoading(false);
  }, [gameId, supabase]);

  useEffect(() => {
    loadGameState();
  }, [loadGameState]);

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

  /**
   * Évaluation automatique des conditions de victoire
   */
  const evaluateVictoryConditions = useCallback(
    async (
      currentGame: GameData,
      updatedPlayers: PlayerRecord[],
      allRoles: RoleCatalogItem[],
      allEvents: EventLogRecord[],
      latestExecutionContext?: { executedPlayerId?: string; turnNumber?: number }
    ): Promise<boolean> => {
      if (currentGame.status === 'finished') return true;

      const alive = updatedPlayers.filter((p) => p.is_alive);
      const aliveWolves = alive.filter((p) => p.current_camp === 'Loups-Garous');
      const aliveSolo = alive.filter((p) => p.current_camp === 'Solo' || p.current_camp === 'Solitaire');
      const aliveVillagers = alive.filter((p) => p.current_camp === 'Village');

      let winnerCamp: string | null = null;
      let winnerReason: string | null = null;

      if (latestExecutionContext?.executedPlayerId && (latestExecutionContext.turnNumber ?? currentGame.turn_number) === 1) {
        const execPlayer = updatedPlayers.find((p) => p.id === latestExecutionContext.executedPlayerId);
        const execRole = allRoles.find((r) => r.id === execPlayer?.role_id);
        if (execRole?.name.toLowerCase().includes('ange')) {
          winnerCamp = 'Solo (Ange)';
          winnerReason = `${execPlayer?.full_name} (L'Ange) s'est fait éliminer par le village dès le premier jour !`;
        }
      }

      if (!winnerCamp) {
        const piper = alive.find((p) => {
          const r = allRoles.find((role) => role.id === p.role_id);
          return r?.name.toLowerCase().includes('flûte') || r?.name.toLowerCase().includes('flute');
        });
        if (piper && alive.length > 1) {
          const charmedIds = new Set(
            allEvents
              .filter((e) => !e.is_cancelled && e.event_type === 'CUSTOM_NARRATIVE')
              .flatMap((e) => e.target_player_ids)
          );
          const uncharmedOthers = alive.filter((p) => p.id !== piper.id && !charmedIds.has(p.id));
          if (uncharmedOthers.length === 0) {
            winnerCamp = 'Solo (Joueur de Flûte)';
            winnerReason = `Tous les survivants du village ont été envoûtés par ${piper.full_name}.`;
          }
        }
      }

      if (!winnerCamp && alive.length === 2) {
        const linkedIds = new Set(
          allEvents
            .filter((e) => !e.is_cancelled && e.event_type === 'LINK_PLAYERS')
            .flatMap((e) => e.target_player_ids)
        );
        if (linkedIds.has(alive[0].id) && linkedIds.has(alive[1].id)) {
          winnerCamp = 'Amoureux';
          winnerReason = `${alive[0].full_name} et ${alive[1].full_name} ont survécu ensemble jusqu'à la fin.`;
        }
      }

      if (!winnerCamp && alive.length === 1 && aliveSolo.length === 1) {
        const soloRole = allRoles.find((r) => r.id === aliveSolo[0].role_id);
        winnerCamp = `Solo (${soloRole?.name ?? 'Solitaire'})`;
        winnerReason = `${aliveSolo[0].full_name} est l'unique survivant de la partie.`;
      }

      if (!winnerCamp && alive.length === 0) {
        winnerCamp = 'Aucun vainqueur (Égalité)';
        winnerReason = 'Tous les participants ont péri durant la partie.';
      }

      if (!winnerCamp && aliveWolves.length === 0 && aliveSolo.length === 0 && aliveVillagers.length > 0) {
        winnerCamp = 'Village';
        winnerReason = 'Tous les Loups-Garous et menaces nocturnes ont été éliminés.';
      }

      if (!winnerCamp && aliveWolves.length > 0 && aliveVillagers.length === 0 && aliveSolo.length === 0) {
        winnerCamp = 'Loups-Garous';
        winnerReason = 'Les Loups-Garous ont dévoré l’ensemble du village.';
      }

      if (winnerCamp) {
        await supabase
          .from('games')
          .update({
            status: 'finished',
            winner_camp: winnerCamp,
            winner_reason: winnerReason,
            timer_ends_at: null,
          })
          .eq('id', currentGame.id);

        await loadGameState();
        return true;
      }

      return false;
    },
    [loadGameState, supabase]
  );

  async function handlePhaseTransition(nextStatus: GameData['status']) {
    if (!game || !isRegisseur || processingTransition) return;
    setProcessingTransition(true);

    try {
      const nextTurn =
        nextStatus === 'night' && game.status !== 'setup' && game.status !== 'night'
          ? game.turn_number + 1
          : game.turn_number;

      const updates: Partial<GameData> = {
        status: nextStatus,
        turn_number: nextTurn,
      };

      if (nextStatus === 'finished') {
        const aliveWolves = players.filter((p) => p.is_alive && p.current_camp === 'Loups-Garous').length;
        const aliveSolo = players.filter(
          (p) => p.is_alive && (p.current_camp === 'Solo' || p.current_camp === 'Solitaire')
        ).length;

        if (aliveWolves === 0 && aliveSolo === 0) {
          updates.winner_camp = 'Village';
          updates.winner_reason = 'Tous les Loups-Garous et menaces nocturnes ont été éliminés.';
        } else if (aliveWolves > 0) {
          updates.winner_camp = 'Loups-Garous';
          updates.winner_reason = 'Clôture de la partie : victoire du camp des Loups-Garous.';
        } else {
          updates.winner_camp = 'Camp Solo';
          updates.winner_reason = 'Clôture de la partie : victoire d’un rôle solitaire.';
        }
        updates.timer_ends_at = null;
      }

      const { error } = await supabase.from('games').update(updates).eq('id', game.id);
      if (error) throw error;

      setActiveRoleForAction(null);
      setRegisseurTab('live');
      await loadGameState();
    } catch (err: unknown) {
      const detailedMsg =
        typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Impossible de changer la phase de la partie.';
      alert(`Erreur transition (${nextStatus}) : ${detailedMsg}`);
    } finally {
      setProcessingTransition(false);
    }
  }

  async function handleStartTimer(minutes: number | null) {
    if (!game || !isRegisseur) return;
    const timerEndsAt = minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : null;
    await supabase.from('games').update({ timer_ends_at: timerEndsAt }).eq('id', game.id);
    await loadGameState();
  }

  /* ===================================================================
     GESTION DIRECTE DES JOUEURS EN RÉGIE (RÉGISSEUR / CO-RÉGISSEUR)
     =================================================================== */
  async function handleAddPlayerInRegie(e: React.FormEvent) {
    e.preventDefault();
    if (!game || !isRegisseur || !newPlayerName.trim()) return;
    setAddingPlayer(true);

    try {
      const chosenRole = roles.find((r) => r.id === newPlayerRoleId);
      const { error } = await supabase.from('players').insert({
        game_id: game.id,
        badge_number: newPlayerBadge.trim() || null,
        full_name: newPlayerName.trim(),
        zone: newPlayerZone.trim() || null,
        role_id: chosenRole?.id ?? null,
        current_camp: chosenRole?.camp ?? 'Village',
        is_alive: true,
      });

      if (error) throw error;

      setNewPlayerBadge('');
      setNewPlayerName('');
      setNewPlayerZone('');
      await loadGameState();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de l’ajout du joueur.');
    } finally {
      setAddingPlayer(false);
    }
  }

  async function handleQuickRoleUpdate(playerId: string, newRoleId: string) {
    if (!isRegisseur) return;
    const role = roles.find((r) => r.id === newRoleId);
    if (!role) return;

    await supabase
      .from('players')
      .update({
        role_id: role.id,
        current_camp: role.camp,
      })
      .eq('id', playerId);

    await loadGameState();
  }

  async function handleTogglePlayerAlive(player: PlayerRecord) {
    if (!game || !isRegisseur) return;
    const nextAlive = !player.is_alive;

    await supabase
      .from('players')
      .update({
        is_alive: nextAlive,
        death_turn: nextAlive ? null : game.turn_number,
        death_reason: nextAlive ? null : 'Modification Régie',
      })
      .eq('id', player.id);

    await loadGameState();
  }

  function startEditingPlayer(p: PlayerRecord) {
    setEditingPlayerId(p.id);
    setEditName(p.full_name);
    setEditBadge(p.badge_number ?? '');
    setEditZone(p.zone ?? '');
  }

  async function handleSavePlayerIdentity(playerId: string) {
    if (!isRegisseur || !editName.trim()) return;

    await supabase
      .from('players')
      .update({
        full_name: editName.trim(),
        badge_number: editBadge.trim() || null,
        zone: editZone.trim() || null,
      })
      .eq('id', playerId);

    setEditingPlayerId(null);
    await loadGameState();
  }

  async function handleDeletePlayerInRegie(playerId: string) {
    if (!isRegisseur) return;
    await supabase.from('players').delete().eq('id', playerId);
    await loadGameState();
  }

  /* ===================================================================
     ACTIONS NOCTURNES (RÉVEIL DES RÔLES & ENREGISTREMENT)
     =================================================================== */
  function handleAcquireRoleLock(role: RoleCatalogItem) {
    const normalizedAbilities = parseAbilities(role.abilities);
    const normalizedRole: RoleCatalogItem = {
      ...role,
      abilities: normalizedAbilities,
    };

    setRoleLocks((prev) => [
      ...prev.filter((l) => l.role_id !== role.id),
      { role_id: role.id, locked_by_name: gmDisplayName },
    ]);
    setActiveRoleForAction(normalizedRole);
    setSelectedAbilityType(normalizedAbilities[0]?.type ?? 'CUSTOM_NARRATIVE');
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
        phase: game.status,
        event_type: selectedAbilityType || 'CUSTOM_NARRATIVE',
        target_player_ids: selectedTargetIds,
        is_cancelled: false,
      });

      if (error) throw error;

      handleReleaseRoleLock(activeRoleForAction.id);
      await loadGameState();
    } catch (err: unknown) {
      const msg =
        typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Erreur lors de l’enregistrement de l’action.';
      alert(`Échec action nocturne : ${msg}`);
    } finally {
      setSubmittingAction(false);
    }
  }

  function computeNightSummary(turnNumber: number) {
    const turnEvents = eventsLog.filter((e) => e.turn_number === turnNumber && !e.is_cancelled);

    const protectedIds = new Set(
      turnEvents.filter((e) => e.event_type === 'PROTECT').flatMap((e) => e.target_player_ids)
    );
    const healedIds = new Set(
      turnEvents.filter((e) => e.event_type === 'HEAL').flatMap((e) => e.target_player_ids)
    );
    const convertedIds = new Set(
      turnEvents.filter((e) => e.event_type === 'CONVERT_CAMP').flatMap((e) => e.target_player_ids)
    );

    const wolfKills = turnEvents
      .filter((e) => e.event_type === 'KILL')
      .flatMap((e) => e.target_player_ids)
      .filter((id) => !protectedIds.has(id) && !healedIds.has(id) && !convertedIds.has(id));

    const absoluteKills = turnEvents
      .filter((e) => e.event_type === 'ABSOLUTE_KILL')
      .flatMap((e) => e.target_player_ids);

    const uniqueVictimIds = Array.from(new Set([...wolfKills, ...absoluteKills]));
    const alreadyCommitted = turnEvents.some((e) => e.event_type === 'MORNING_DEATHS_COMMITTED');

    return {
      turnEvents,
      protectedIds,
      healedIds,
      convertedIds,
      uniqueVictimIds,
      alreadyCommitted,
    };
  }

  async function handleCommitMorningDeaths() {
    if (!game || !isRegisseur || processingTransition) return;
    setProcessingTransition(true);

    try {
      const { uniqueVictimIds, convertedIds, alreadyCommitted } = computeNightSummary(game.turn_number);
      if (alreadyCommitted) return;

      const updatedPlayers = players.map((p) => {
        if (uniqueVictimIds.includes(p.id)) {
          return {
            ...p,
            is_alive: false,
            death_turn: game.turn_number,
            death_reason: 'Attaque nocturne',
          };
        }
        if (convertedIds.has(p.id)) {
          return {
            ...p,
            current_camp: 'Loups-Garous',
          };
        }
        return p;
      });

      for (const victimId of uniqueVictimIds) {
        await supabase
          .from('players')
          .update({
            is_alive: false,
            death_turn: game.turn_number,
            death_reason: 'Attaque nocturne',
          })
          .eq('id', victimId);
      }

      for (const infectedId of convertedIds) {
        await supabase
          .from('players')
          .update({
            current_camp: 'Loups-Garous',
          })
          .eq('id', infectedId);
      }

      const { data: commitEvent } = await supabase
        .from('game_events_log')
        .insert({
          game_id: game.id,
          turn_number: game.turn_number,
          phase: game.status,
          event_type: 'MORNING_DEATHS_COMMITTED',
          target_player_ids: uniqueVictimIds,
          is_cancelled: false,
        })
        .select('*')
        .single();

      const nextEvents = commitEvent ? [commitEvent as EventLogRecord, ...eventsLog] : eventsLog;

      const gameEnded = await evaluateVictoryConditions(game, updatedPlayers, roles, nextEvents);

      if (!gameEnded) {
        await supabase.from('games').update({ status: 'day' }).eq('id', game.id);
      }

      await loadGameState();
    } finally {
      setProcessingTransition(false);
    }
  }

  async function handleConfirmDayVote() {
    if (!game || !voteTargetId || submittingVote) return;
    setSubmittingVote(true);

    try {
      const executedId = voteTargetId;

      await supabase
        .from('players')
        .update({
          is_alive: false,
          death_turn: game.turn_number,
          death_reason: 'Vote du Village',
        })
        .eq('id', executedId);

      const { data: voteEv } = await supabase
        .from('game_events_log')
        .insert({
          game_id: game.id,
          turn_number: game.turn_number,
          phase: game.status,
          event_type: 'DAY_VOTE_EXECUTION',
          target_player_ids: [executedId],
          is_cancelled: false,
        })
        .select('*')
        .single();

      const updatedPlayers = players.map((p) =>
        p.id === executedId
          ? { ...p, is_alive: false, death_turn: game.turn_number, death_reason: 'Vote du Village' }
          : p
      );
      const nextEvents = voteEv ? [voteEv as EventLogRecord, ...eventsLog] : eventsLog;

      setVoteTargetId('');

      await evaluateVictoryConditions(game, updatedPlayers, roles, nextEvents, {
        executedPlayerId: executedId,
        turnNumber: game.turn_number,
      });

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

  const activeRolesInGame = roles.filter((r) => players.some((p) => p.is_alive && p.role_id === r.id));
  const visiblePlayers =
    filterByMyZone && gmAssignedZone
      ? players.filter((p) => p.zone?.toLowerCase() === gmAssignedZone.toLowerCase())
      : players;

  const nightSummary = computeNightSummary(game.turn_number);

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
            1. VUE SPÉCIALE : RÉGIE SON & LUMIÈRE (100 % NON-SPOIL)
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
                    ? '🌅 Aube — Réveil en cours (Attente annonce Régie)'
                    : game.status === 'day'
                    ? '☀️ Jour — Débats du Village'
                    : game.status === 'vote'
                    ? '⚖️ Scrutin — Tension & Vote'
                    : game.status === 'finished'
                    ? `🏆 Partie Terminée — Victoire : ${game.winner_camp ?? ''}`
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
              2. VUE RÉGISSEUR & MJ TERRAIN
             =================================================================== */
          <>
            {/* MACHINE À ÉTATS & CHRONOS MAÎTRES (RÉGISSEUR / CO-RÉGISSEUR UNIQUEMENT) */}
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
                    disabled={processingTransition}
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
                    disabled={processingTransition}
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
                    disabled={processingTransition}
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
                    disabled={processingTransition}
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
                    disabled={processingTransition}
                    onClick={() => handlePhaseTransition('finished')}
                    className={`col-span-2 sm:col-span-1 btn-tactical rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      game.status === 'finished'
                        ? 'bg-stone-700 text-white border-stone-700 shadow-sm'
                        : 'bg-[#27272A] border-[#27272A] hover:border-rose-400 text-[#A1A1AA]'
                    }`}
                  >
                    <Trophy className="w-4 h-4" /> Fin de Partie
                  </button>
                </div>

                {/* Sous-navigation réservée au Régisseur / Co-Régisseur */}
                <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-[#27272A]">
                  <button
                    type="button"
                    onClick={() => setRegisseurTab('live')}
                    className={`py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                      regisseurTab === 'live' ? 'bg-rose-600 text-white' : 'bg-[#09090B] text-[#A1A1AA]'
                    }`}
                  >
                    Régie Phase Active
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegisseurTab('team')}
                    className={`py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                      regisseurTab === 'team' ? 'bg-rose-600 text-white' : 'bg-[#09090B] text-[#A1A1AA]'
                    }`}
                  >
                    Équipe & Joueurs ({players.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegisseurTab('journal')}
                    className={`py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                      regisseurTab === 'journal' ? 'bg-rose-600 text-white' : 'bg-[#09090B] text-[#A1A1AA]'
                    }`}
                  >
                    Journal ({eventsLog.length})
                  </button>
                </div>
              </section>
            )}

            {/* ===============================================================
                ÉCRAN POST-MORTEM SI PARTIE TERMINÉE (MANUEL OU AUTOMATIQUE)
               =============================================================== */}
            {game.status === 'finished' ? (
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

                    {isRegisseur && (
                      <button
                        type="button"
                        onClick={handleExportPostMortem}
                        className="btn-tactical px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-xs flex items-center gap-2 cursor-pointer"
                      >
                        <Download className="w-4 h-4" /> Exporter le Bilan (.txt)
                      </button>
                    )}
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
            ) : isRegisseur && regisseurTab === 'team' ? (
              /* ===============================================================
                  ONGLET RÉGISSEUR / CO-RÉGISSEUR : ÉQUIPE & ÉDITION DIRECTE DES JOUEURS
                 =============================================================== */
              <section className="space-y-5">
                <TeamInvitesPanel gameId={game.id} isRegisseur={isRegisseur} />

                {/* Ajout rapide d'un joueur en pleine partie */}
                <div className="bg-[#18181B] border border-[#27272A] rounded-3xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold uppercase tracking-wider flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-rose-500" />
                      Ajouter un Joueur en Direct
                    </h2>
                    <button
                      type="button"
                      onClick={() => setIsCompoModalOpen(true)}
                      className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Shuffle className="w-3.5 h-3.5" /> Composition & Tirage Auto
                    </button>
                  </div>

                  <form onSubmit={handleAddPlayerInRegie} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                    <input
                      type="text"
                      placeholder="N° Dossard"
                      value={newPlayerBadge}
                      onChange={(e) => setNewPlayerBadge(e.target.value)}
                      className="h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs font-mono"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Nom & Prénom *"
                      value={newPlayerName}
                      onChange={(e) => setNewPlayerName(e.target.value)}
                      className="h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Zone / Quartier"
                      value={newPlayerZone}
                      onChange={(e) => setNewPlayerZone(e.target.value)}
                      className="h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
                    />
                    <select
                      value={newPlayerRoleId}
                      onChange={(e) => setNewPlayerRoleId(e.target.value)}
                      className="h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.camp})
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={addingPlayer}
                      className="btn-tactical rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      {addingPlayer ? 'Ajout...' : '+ Ajouter'}
                    </button>
                  </form>
                </div>

                {/* Liste éditable des joueurs */}
                <div className="bg-[#18181B] border border-[#27272A] rounded-3xl p-5 space-y-4">
                  <h2 className="text-sm font-bold uppercase tracking-wider">
                    Gestion & Modification des Joueurs ({players.length})
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {players.map((p) => {
                      const isEditing = editingPlayerId === p.id;
                      return (
                        <div
                          key={p.id}
                          className={`p-4 rounded-2xl border text-xs space-y-3 ${
                            p.is_alive
                              ? 'bg-[#09090B] border-[#27272A]'
                              : 'bg-[#09090B] border-rose-500/40 opacity-80'
                          }`}
                        >
                          {isEditing ? (
                            <div className="space-y-2">
                              <div className="grid grid-cols-3 gap-1.5">
                                <input
                                  type="text"
                                  placeholder="Dossard"
                                  value={editBadge}
                                  onChange={(e) => setEditBadge(e.target.value)}
                                  className="h-9 px-2 rounded-lg bg-[#18181B] border border-[#27272A] text-xs font-mono"
                                />
                                <input
                                  type="text"
                                  placeholder="Nom complet"
                                  value={editName}
                                  onChange={(e) => setEditName(e.target.value)}
                                  className="col-span-2 h-9 px-2 rounded-lg bg-[#18181B] border border-[#27272A] text-xs"
                                />
                              </div>
                              <input
                                type="text"
                                placeholder="Zone / Campement"
                                value={editZone}
                                onChange={(e) => setEditZone(e.target.value)}
                                className="w-full h-9 px-2 rounded-lg bg-[#18181B] border border-[#27272A] text-xs"
                              />
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingPlayerId(null)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#27272A] text-xs flex items-center gap-1 cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" /> Annuler
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSavePlayerIdentity(p.id)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" /> Enregistrer
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-bold text-sm truncate">
                                  {p.badge_number && (
                                    <strong className="font-mono text-rose-500 mr-1">#{p.badge_number}</strong>
                                  )}
                                  {p.full_name}
                                </p>
                                <p className="text-[11px] text-[#A1A1AA]">
                                  Camp : <strong className="text-amber-500">{p.current_camp}</strong>
                                  {p.zone ? ` • Zone : ${p.zone}` : ''}
                                </p>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditingPlayer(p)}
                                  className="p-1.5 rounded-lg bg-[#27272A] hover:text-amber-500 cursor-pointer"
                                  title="Modifier nom / dossard / zone"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePlayerInRegie(p.id)}
                                  className="p-1.5 rounded-lg bg-[#27272A] hover:text-rose-500 cursor-pointer"
                                  title="Supprimer ce joueur"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Sélecteur direct de rôle + Bascule Vivant / Mort */}
                          <div className="pt-2 border-t border-[#27272A] flex items-center gap-2">
                            <select
                              value={p.role_id ?? ''}
                              onChange={(e) => handleQuickRoleUpdate(p.id, e.target.value)}
                              className="flex-1 h-9 px-2 rounded-lg bg-[#18181B] border border-[#27272A] text-xs font-medium"
                            >
                              {roles.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name} ({r.camp})
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={() => handleTogglePlayerAlive(p)}
                              className={`h-9 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0 ${
                                p.is_alive
                                  ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                  : 'bg-rose-500/15 text-rose-500 border border-rose-500/30'
                              }`}
                              title="Cliquer pour basculer Vivant / Éliminé"
                            >
                              {p.is_alive ? <Heart className="w-3.5 h-3.5" /> : <Skull className="w-3.5 h-3.5" />}
                              {p.is_alive ? 'Vivant' : `Mort T${p.death_turn ?? '?'}`}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <CompositionBuilderModal
                  isOpen={isCompoModalOpen}
                  onClose={() => setIsCompoModalOpen(false)}
                  gameId={game.id}
                  players={players}
                  roles={roles}
                  onDistributionSuccess={loadGameState}
                />
              </section>
            ) : isRegisseur && regisseurTab === 'journal' ? (
              /* ===============================================================
                  ONGLET RÉGISSEUR : JOURNAL CHRONOLOGIQUE
                 =============================================================== */
              <section className="bg-[#18181B] border border-[#27272A] rounded-3xl p-5 space-y-3">
                <h2 className="text-sm font-bold uppercase tracking-wider flex items-center gap-2">
                  <ScrollText className="w-4 h-4 text-rose-500" />
                  Chronologie Complète ({eventsLog.length})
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
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              /* ===============================================================
                  3. INTERFACE GUIDÉE PAR PHASE (POUR MJ TERRAIN & RÉGIE LIVE)
                 =============================================================== */
              <>
                {game.status === 'setup' && (
                  <section className="bg-[#18181B] border border-[#27272A] rounded-3xl p-6 text-center space-y-3">
                    <h2 className="text-lg font-bold">Préparation de la partie en cours</h2>
                    <p className="text-xs text-[#A1A1AA] max-w-md mx-auto">
                      {isRegisseur
                        ? 'Cliquez sur « Nuit Suivante » dans la Machine à États ci-dessus dès que tous les joueurs ont reçu leur rôle.'
                        : 'En attente du lancement de la première nuit par le Régisseur principal.'}
                    </p>
                  </section>
                )}

                {game.status === 'night' && (
                  <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-2">
                        <Moon className="w-4 h-4" /> Phase Nuit {game.turn_number} — Réveil des Rôles
                      </h2>
                      {gmAssignedZone && (
                        <button
                          type="button"
                          onClick={() => setFilterByMyZone((prev) => !prev)}
                          className="px-3 py-1.5 rounded-xl bg-[#27272A] text-xs font-semibold cursor-pointer"
                        >
                          {filterByMyZone ? 'Voir tous les rôles' : `Ma zone (${gmAssignedZone})`}
                        </button>
                      )}
                    </div>

                    {activeRoleForAction &&
                      (() => {
                        const normalizedAbilities = parseAbilities(activeRoleForAction.abilities);
                        const currentAbility =
                          normalizedAbilities.find((a) => a.type === selectedAbilityType) ?? normalizedAbilities[0];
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

                            {normalizedAbilities.length > 0 && (
                              <div>
                                <label className="block text-xs uppercase text-[#A1A1AA] mb-1.5">
                                  Action à effectuer
                                </label>
                                <select
                                  value={selectedAbilityType}
                                  onChange={(e) => {
                                    setSelectedAbilityType(e.target.value);
                                    setSelectedTargetIds([]);
                                  }}
                                  className="w-full h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm font-medium"
                                >
                                  {normalizedAbilities.map((ab, idx) => (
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
                                      <span className="text-rose-500">{targetRole?.name ?? 'Inconnu'}</span> (
                                      {target.current_camp})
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
                                    ? 'OUI — Au moins un Loup-Garou se cache dans ce groupe.'
                                    : 'NON — Aucun Loup-Garou dans ce groupe.'}
                                </p>
                              </div>
                            )}

                            <div>
                              <label className="block text-xs uppercase text-[#A1A1AA] mb-2">
                                Joueurs éligibles ({selectedTargetIds.length} / {maxTargets} max)
                              </label>

                              {eligiblePlayers.length === 0 ? (
                                <p className="text-xs text-[#A1A1AA] p-3.5 rounded-2xl bg-[#09090B] border border-[#27272A]">
                                  Aucune cible éligible pour cette action actuellement.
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
                      {activeRolesInGame.map((role) => {
                        const lock = roleLocks.find((l) => l.role_id === role.id);
                        const holders = visiblePlayers.filter((p) => p.is_alive && p.role_id === role.id);
                        if (holders.length === 0) return null;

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
                                <strong className="text-white">
                                  {holders.map((h) => `${h.full_name}${h.zone ? ` [${h.zone}]` : ''}`).join(', ')}
                                </strong>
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
                      })}
                    </div>
                  </section>
                )}

                {game.status === 'resolution' && (
                  <section className="space-y-4">
                    {!isRegisseur ? (
                      <div className="bg-[#18181B] border border-amber-500/40 rounded-3xl p-6 text-center space-y-3">
                        <EyeOff className="w-8 h-8 text-amber-500 mx-auto" />
                        <h2 className="text-base font-bold">Réveil du Village en cours</h2>
                        <p className="text-xs text-[#A1A1AA] max-w-md mx-auto">
                          Aucune révélation des morts n’est encore publiée. Attendez que le Régisseur principal valide
                          le bilan de la nuit avant d’annoncer les victimes sur votre zone.
                        </p>
                      </div>
                    ) : (
                      <div className="bg-[#18181B] border-2 border-amber-500 rounded-3xl p-6 space-y-5 shadow-lg">
                        <div className="flex items-center justify-between border-b border-[#27272A] pb-3">
                          <div>
                            <span className="text-xs font-bold uppercase tracking-wider text-amber-500">
                              Synthèse Privée Régisseur • Nuit {game.turn_number}
                            </span>
                            <h2 className="text-lg font-bold">Résumé de la Nuit & Validation des Morts</h2>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <h3 className="text-xs font-bold uppercase text-[#A1A1AA]">
                            Actions enregistrées cette nuit ({nightSummary.turnEvents.length}) :
                          </h3>
                          {nightSummary.turnEvents.length === 0 ? (
                            <p className="text-xs text-[#A1A1AA] p-3 rounded-xl bg-[#09090B] border border-[#27272A]">
                              Aucune action nocturne saisie sur ce tour.
                            </p>
                          ) : (
                            nightSummary.turnEvents.map((ev) => (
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

                        <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/30 space-y-2">
                          <p className="text-xs font-bold uppercase text-rose-500 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4" />
                            Victimes effectives à annoncer au réveil ({nightSummary.uniqueVictimIds.length}) :
                          </p>
                          {nightSummary.uniqueVictimIds.length === 0 ? (
                            <p className="text-sm font-bold text-emerald-400">
                              Aucun mort cette nuit ! (Cible protégée, sauvée par la Sorcière ou infectée).
                            </p>
                          ) : (
                            <ul className="space-y-1 text-sm font-bold">
                              {nightSummary.uniqueVictimIds.map((vid) => {
                                const victim = players.find((p) => p.id === vid);
                                const vRole = roles.find((r) => r.id === victim?.role_id);
                                return (
                                  <li key={vid}>
                                    • {victim?.full_name} ({vRole?.name ?? 'Rôle inconnu'})
                                  </li>
                                );
                              })}
                            </ul>
                          )}

                          {nightSummary.convertedIds.size > 0 && (
                            <p className="text-xs font-semibold text-amber-500 pt-1">
                              Infection silencieuse (ne pas annoncer publiquement) :{' '}
                              {Array.from(nightSummary.convertedIds)
                                .map((id) => players.find((p) => p.id === id)?.full_name)
                                .join(', ')}
                            </p>
                          )}
                        </div>

                        {nightSummary.alreadyCommitted ? (
                          <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-400 font-semibold">
                            Les morts de cette nuit ont déjà été enregistrés et révélés au village.
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={processingTransition}
                            onClick={handleCommitMorningDeaths}
                            className="btn-tactical w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-sm cursor-pointer shadow-md"
                          >
                            {processingTransition
                              ? 'Enregistrement en cours...'
                              : 'Enregistrer les morts & Révéler au Village'}
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                )}

                {(game.status === 'day' || game.status === 'vote') && (
                  <section className="space-y-5">
                    <div className="bg-[#18181B] border border-[#27272A] rounded-3xl p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-bold uppercase tracking-wider text-rose-500 flex items-center gap-2">
                          <Vote className="w-4 h-4" />
                          {game.status === 'vote'
                            ? 'Scrutin du Village Ouvert — Saisir le Condamné'
                            : 'Débats du Village — Préparation du Vote'}
                        </h2>
                      </div>

                      <select
                        value={voteTargetId}
                        onChange={(e) => setVoteTargetId(e.target.value)}
                        className="w-full h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs font-medium"
                      >
                        <option value="">-- Sélectionner le joueur désigné par le vote du village --</option>
                        {players
                          .filter((p) => p.is_alive)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.badge_number ? `#${p.badge_number} ` : ''}
                              {p.full_name} {p.zone ? `(${p.zone})` : ''}
                            </option>
                          ))}
                      </select>

                      <button
                        type="button"
                        disabled={!voteTargetId || submittingVote}
                        onClick={handleConfirmDayVote}
                        className="btn-tactical w-full rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-semibold text-xs cursor-pointer"
                      >
                        {submittingVote ? 'Validation...' : 'Valider l’Élimination par Vote du Village'}
                      </button>
                    </div>

                    <div className="bg-[#18181B] border border-[#27272A] rounded-3xl p-5 space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
                        État des Joueurs ({players.filter((p) => p.is_alive).length} vivants / {players.length})
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {visiblePlayers.map((p) => {
                          const roleObj = roles.find((r) => r.id === p.role_id);
                          return (
                            <div
                              key={p.id}
                              className={`p-3 rounded-2xl border text-xs flex items-center justify-between ${
                                p.is_alive
                                  ? 'bg-[#09090B] border-[#27272A]'
                                  : 'bg-[#09090B] border-rose-500/30 opacity-60'
                              }`}
                            >
                              <div>
                                <p className="font-bold">
                                  {p.badge_number && (
                                    <strong className="font-mono text-rose-500 mr-1">#{p.badge_number}</strong>
                                  )}
                                  {p.full_name}
                                </p>
                                <p className="text-[11px] text-amber-500">{roleObj?.name ?? 'Sans rôle'}</p>
                              </div>
                              <span className={p.is_alive ? 'text-emerald-400 font-semibold' : 'text-rose-500'}>
                                {p.is_alive ? 'Vivant' : `Mort T${p.death_turn ?? '?'}`}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                )}
              </>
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