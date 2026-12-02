import type { PlayerRecord, RoleCatalogItem } from '@/types/database';

export interface NightEventRecord {
  id: string;
  turn_number: number;
  phase: string;
  gm_id: string | null;
  actor_player_id: string | null;
  target_player_ids: string[];
  event_type: string;
  action_payload: Record<string, unknown>;
  is_cancelled: boolean;
}

export interface ResolutionOutput {
  updatedPlayers: PlayerRecord[];
  deaths: { player: PlayerRecord; reason: string }[];
  technicalReport: string[];
  publicNarratorScript: string[];
  globalModifiersPatch: Record<string, unknown>;
}

export function resolveNightTurn(
  players: PlayerRecord[],
  roles: RoleCatalogItem[],
  events: NightEventRecord[],
  turnNumber: number,
  revealRoleOnDeath: boolean,
  globalModifiers: Record<string, unknown>
): ResolutionOutput {
  // Clonage profond pour calcul déterministe pur
  const state = new Map<string, PlayerRecord>(
    players.map((p) => [p.id, { ...p, status_tags: [...(p.status_tags ?? [])] }])
  );
  const roleMap = new Map<string, RoleCatalogItem>(roles.map((r) => [r.id, r]));

  const technicalReport: string[] = [];
  const publicNarratorScript: string[] = [];
  const modifiersPatch: Record<string, unknown> = { ...globalModifiers };

  const activeEvents = events.filter((e) => e.turn_number === turnNumber && !e.is_cancelled);

  const blockedActors = new Set<string>();
  const protectedTargets = new Set<string>();
  const healedTargets = new Set<string>();
  const convertedTargets = new Set<string>();

  interface AttackIntent {
    targetId: string;
    source: string;
    isAbsolute: boolean;
    attackerId?: string;
  }
  const attackIntents: AttackIntent[] = [];

  // =========================================================================
  // PASSE 1 : BLOCAGES DE POUVOIRS & EFFETS PASSIFS PRÉLIMINAIRES
  // =========================================================================
  for (const ev of activeEvents) {
    if (ev.event_type === 'BLOCK_ABILITY') {
      ev.target_player_ids.forEach((tid) => {
        blockedActors.add(tid);
        const target = state.get(tid);
        if (target && !target.status_tags.includes('POWER_LOCKED')) {
          target.status_tags.push('POWER_LOCKED');
        }
        technicalReport.push(`[Blocage] Les pouvoirs de ${target?.full_name ?? tid} ont été neutralisés.`);
      });
    }
  }

  // =========================================================================
  // PASSE 2 : INTENTIONS D'ATTAQUE, CONVERSION, LIAISON, INSPECTION & STATUTS
  // =========================================================================
  for (const ev of activeEvents) {
    const actor = ev.actor_player_id ? state.get(ev.actor_player_id) : undefined;
    if (actor && (blockedActors.has(actor.id) || actor.status_tags.includes('POWER_LOCKED'))) {
      technicalReport.push(`[Annulé] Action ${ev.event_type} de ${actor.full_name} bloquée.`);
      continue;
    }

    switch (ev.event_type) {
      case 'KILL':
      case 'ABSOLUTE_KILL': {
        const isAbsolute = ev.event_type === 'ABSOLUTE_KILL';
        const source = String(ev.action_payload?.attack_source ?? (isAbsolute ? 'POTION_MORT' : 'WOLVES'));
        ev.target_player_ids.forEach((tid) => {
          attackIntents.push({ targetId: tid, source, isAbsolute, attackerId: actor?.id });
          const target = state.get(tid);
          technicalReport.push(
            `[Intention Attaque] ${target?.full_name ?? tid} ciblé par ${source}${isAbsolute ? ' (Absolue)' : ''}.`
          );
        });
        break;
      }

      case 'CONVERT_CAMP': {
        const newCamp = String(ev.action_payload?.new_camp ?? 'Loups-Garous');
        const tag = String(ev.action_payload?.tag ?? 'INFECTED');
        const cancelsWolfKill = Boolean(ev.action_payload?.cancels_wolf_kill);

        ev.target_player_ids.forEach((tid) => {
          const target = state.get(tid);
          if (target) {
            target.current_camp = newCamp;
            if (!target.status_tags.includes(tag)) target.status_tags.push(tag);
            if (cancelsWolfKill) convertedTargets.add(tid);
            technicalReport.push(`[Conversion] ${target.full_name} rejoint le camp ${newCamp} (${tag}).`);
          }
        });
        break;
      }

      case 'LINK_PLAYERS': {
        const tag = String(ev.action_payload?.tag ?? 'LOVERS');
        if (tag === 'LOVERS' && ev.target_player_ids.length === 2) {
          const [p1Id, p2Id] = ev.target_player_ids;
          const p1 = state.get(p1Id);
          const p2 = state.get(p2Id);
          if (p1 && p2) {
            p1.status_tags.push(`LOVERS:${p2Id}`);
            p2.status_tags.push(`LOVERS:${p1Id}`);
            technicalReport.push(`[Liaison] ${p1.full_name} et ${p2.full_name} sont désormais liés (Amoureux).`);
          }
        } else if (tag === 'WILD_CHILD_MODEL' && actor && ev.target_player_ids[0]) {
          actor.status_tags.push(`MODEL:${ev.target_player_ids[0]}`);
          technicalReport.push(`[Modèle] ${actor.full_name} a choisi son modèle.`);
        }
        break;
      }

      case 'MODIFY_VOTE_WEIGHT': {
        const tag = String(ev.action_payload?.tag ?? 'EXTRA_VOTES');
        ev.target_player_ids.forEach((tid) => {
          const target = state.get(tid);
          if (target && !target.status_tags.includes(tag)) {
            target.status_tags.push(tag);
            technicalReport.push(`[Vote] ${target.full_name} reçoit le modificateur ${tag} (+2 voix).`);
          }
        });
        break;
      }

      case 'CUSTOM_NARRATIVE': {
        const tag = ev.action_payload?.tag ? String(ev.action_payload.tag) : null;
        if (tag) {
          ev.target_player_ids.forEach((tid) => {
            const target = state.get(tid);
            if (target && !target.status_tags.includes(tag)) {
              target.status_tags.push(tag);
              technicalReport.push(`[Statut] Tag ${tag} appliqué à ${target.full_name}.`);
            }
          });
        }
        break;
      }

      default:
        break;
    }
  }

  // =========================================================================
  // PASSE 3 : PROTECTIONS, IMMUNITÉS & SOINS
  // =========================================================================
  for (const ev of activeEvents) {
    const actor = ev.actor_player_id ? state.get(ev.actor_player_id) : undefined;
    if (actor && (blockedActors.has(actor.id) || actor.status_tags.includes('POWER_LOCKED'))) continue;

    if (ev.event_type === 'PROTECT') {
      ev.target_player_ids.forEach((tid) => {
        protectedTargets.add(tid);
        const target = state.get(tid);
        technicalReport.push(`[Protection] ${target?.full_name ?? tid} est protégé cette nuit.`);
      });
    } else if (ev.event_type === 'HEAL') {
      ev.target_player_ids.forEach((tid) => {
        healedTargets.add(tid);
        const target = state.get(tid);
        technicalReport.push(`[Soin] Potion de vie utilisée sur ${target?.full_name ?? tid}.`);
      });
    }
  }

  // =========================================================================
  // PASSE 4 : RÉSOLUTION DES MORTS & CASCADES RÉCURSIVES
  // =========================================================================
  const confirmedDeaths: { player: PlayerRecord; reason: string }[] = [];

  function killPlayerWithCascades(playerId: string, reason: string, isWolfAttack: boolean) {
    const victim = state.get(playerId);
    if (!victim || !victim.is_alive) return;

    const role = victim.role_id ? roleMap.get(victim.role_id) : undefined;

    // Immunité de l'Ancien contre la 1ère attaque des Loups
    if (
      isWolfAttack &&
      role?.slug === 'ancien' &&
      !victim.status_tags.includes('ANCIENT_SHIELD_USED')
    ) {
      victim.status_tags.push('ANCIENT_SHIELD_USED');
      technicalReport.push(`[Immunité] L'Ancien (${victim.full_name}) a survécu à sa première attaque de Loups !`);
      return;
    }

    victim.is_alive = false;
    victim.death_reason = reason;
    victim.death_turn = turnNumber;
    confirmedDeaths.push({ player: victim, reason });
    technicalReport.push(`[Décès] ${victim.full_name} (${role?.name ?? 'Sans rôle'}) éliminé — Cause : ${reason}.`);

    // Réaction : Ancien tué par un pouvoir du Village (Sorcière, Chasseur)
    if (!isWolfAttack && role?.slug === 'ancien') {
      modifiersPatch.village_powers_disabled = true;
      technicalReport.push(`[ALERTE RÈGLES] L'Ancien a été tué par le Village : tous les pouvoirs du Village sont désactivés !`);
    }

    // Réaction : Chasseur
    if (role?.slug === 'chasseur') {
      technicalReport.push(`[ACTION REQUISE] Le Chasseur (${victim.full_name}) est mort : il doit effectuer son tir immédiat au réveil !`);
    }

    // Réaction : Chevalier à l'Épée Rouillée dévoré par les Loups
    if (isWolfAttack && role?.slug === 'chevalier-epee-rouillee') {
      technicalReport.push(`[RÈGLE CHEVALIER] Le Chevalier à l'Épée Rouillée a été dévoré : contaminer le Loup le plus proche à sa gauche pour la nuit suivante.`);
    }

    // Cascade 1 : Amoureux lié (mort de chagrin)
    const loverTag = victim.status_tags.find((t) => t.startsWith('LOVERS:'));
    if (loverTag) {
      const partnerId = loverTag.split(':')[1];
      const partner = state.get(partnerId);
      if (partner && partner.is_alive) {
        technicalReport.push(`[Cascade Amoureux] ${partner.full_name} meurt de chagrin suite au décès de ${victim.full_name}.`);
        killPlayerWithCascades(partnerId, 'Chagrin d’amour', false);
      }
    }

    // Cascade 2 : Enfant Sauvage dont le modèle vient de mourir
    state.forEach((candidate) => {
      if (candidate.is_alive && candidate.status_tags.includes(`MODEL:${playerId}`)) {
        candidate.current_camp = 'Loups-Garous';
        candidate.status_tags.push('TRANSFORMED_WOLF');
        technicalReport.push(`[Cascade Enfant Sauvage] Le modèle de ${candidate.full_name} est mort : il devient Loup-Garou !`);
      }
    });
  }

  for (const intent of attackIntents) {
    const isWolf = intent.source === 'WOLVES' || intent.source === 'BIG_BAD_WOLF';

    if (convertedTargets.has(intent.targetId) && isWolf) {
      technicalReport.push(`[Survie] Attaque des Loups annulée sur ${state.get(intent.targetId)?.full_name} suite à son infection.`);
      continue;
    }

    if (!intent.isAbsolute && protectedTargets.has(intent.targetId)) {
      technicalReport.push(`[Sauvé] ${state.get(intent.targetId)?.full_name} a été sauvé par la protection du Salvateur.`);
      continue;
    }

    if (healedTargets.has(intent.targetId)) {
      technicalReport.push(`[Sauvé] ${state.get(intent.targetId)?.full_name} a été ressuscité par la Sorcière.`);
      continue;
    }

    killPlayerWithCascades(intent.targetId, intent.source, isWolf);
  }

  // =========================================================================
  // PASSE 5 : GÉNÉRATION DU SCRIPT NARRATEUR PUBLIC (ZÉRO-SPOILER)
  // =========================================================================
  publicNarratorScript.push(`Le jour se lève sur le village (Matin ${turnNumber}). Tout le monde ouvre les yeux.`);

  if (confirmedDeaths.length === 0) {
    publicNarratorScript.push(`Miracle cette nuit : aucune victime n'est à déplorer au réveil !`);
  } else {
    publicNarratorScript.push(
      `Cette nuit a été funeste. ${confirmedDeaths.length} ${
        confirmedDeaths.length > 1 ? 'joueurs ont péri' : 'joueur a péri'
      } :`
    );
    confirmedDeaths.forEach(({ player }) => {
      const role = player.role_id ? roleMap.get(player.role_id) : undefined;
      const badgeStr = player.badge_number ? ` (Dossard #${player.badge_number})` : '';
      const roleReveal = revealRoleOnDeath && role ? ` — Son rôle était : ${role.name}.` : '.';
      publicNarratorScript.push(`• ${player.full_name}${badgeStr}${roleReveal}`);
    });
  }

  // Vérification Montreur d'Ours vivant
  const bearTamerAlive = Array.from(state.values()).some((p) => {
    const r = p.role_id ? roleMap.get(p.role_id) : undefined;
    return p.is_alive && r?.slug === 'montreur-d-ours';
  });
  if (bearTamerAlive) {
    technicalReport.push(`[Vérification Montreur d'Ours] Contrôler les voisins directs du Montreur d'Ours avant de lire la fin de l'annonce.`);
  }

  return {
    updatedPlayers: Array.from(state.values()),
    deaths: confirmedDeaths,
    technicalReport,
    publicNarratorScript,
    globalModifiersPatch: modifiersPatch,
  };
}