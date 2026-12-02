import type { PlayerRecord, RoleCatalogItem } from '@/types/database';

export interface VoteEntry {
  voterId: string;
  targetId: string;
}

export interface CandidateScore {
  player: PlayerRecord;
  baseVotes: number;
  corbeauPenalty: number;
  totalVotes: number;
  voters: string[];
}

export interface VoteResolutionOutput {
  ranking: CandidateScore[];
  isTie: boolean;
  eliminatedPlayer: PlayerRecord | null;
  reactionMessages: string[];
  publicAnnouncement: string[];
  updatedPlayers: PlayerRecord[];
  angelInstantWin: boolean;
  villagePowersDisabled: boolean;
}

export function computeAndResolveVote(
  players: PlayerRecord[],
  roles: RoleCatalogItem[],
  votes: VoteEntry[],
  turnNumber: number,
  revealRoleOnDeath: boolean
): VoteResolutionOutput {
  const state = new Map<string, PlayerRecord>(
    players.map((p) => [p.id, { ...p, status_tags: [...(p.status_tags ?? [])] }])
  );
  const roleMap = new Map<string, RoleCatalogItem>(roles.map((r) => [r.id, r]));

  const alivePlayers = Array.from(state.values()).filter((p) => p.is_alive);
  const scoreMap = new Map<string, CandidateScore>();

  // Initialiser les compteurs avec les pénalités du Corbeau (+2 voix)
  for (const p of alivePlayers) {
    const hasCorbeau = p.status_tags.includes('EXTRA_VOTES');
    scoreMap.set(p.id, {
      player: p,
      baseVotes: 0,
      corbeauPenalty: hasCorbeau ? 2 : 0,
      totalVotes: hasCorbeau ? 2 : 0,
      voters: hasCorbeau ? ['Corbeau (+2)'] : [],
    });
  }

  // Compter les bulletins des joueurs ayant le droit de vote
  for (const v of votes) {
    const voter = state.get(v.voterId);
    const targetScore = scoreMap.get(v.targetId);
    if (!voter || !voter.is_alive || !targetScore) continue;
    if (voter.status_tags.includes('NO_VOTE')) continue;

    const weight = voter.status_tags.includes('MAYOR') ? 2 : 1;
    targetScore.baseVotes += weight;
    targetScore.totalVotes += weight;
    targetScore.voters.push(`${voter.full_name}${weight > 1 ? ' (x2)' : ''}`);
  }

  // Nettoyer le tag temporaire EXTRA_VOTES (Corbeau) après le vote
  alivePlayers.forEach((p) => {
    p.status_tags = p.status_tags.filter((t) => t !== 'EXTRA_VOTES');
  });

  const ranking = Array.from(scoreMap.values()).sort((a, b) => b.totalVotes - a.totalVotes);
  const reactionMessages: string[] = [];
  const publicAnnouncement: string[] = [];
  let eliminatedPlayer: PlayerRecord | null = null;
  let angelInstantWin = false;
  let villagePowersDisabled = false;

  if (ranking.length === 0 || ranking[0].totalVotes === 0) {
    publicAnnouncement.push(`Aucun vote valide n'a été exprimé aujourd'hui. Personne n'est éliminé.`);
    return {
      ranking,
      isTie: false,
      eliminatedPlayer: null,
      reactionMessages,
      publicAnnouncement,
      updatedPlayers: Array.from(state.values()),
      angelInstantWin,
      villagePowersDisabled,
    };
  }

  const topScore = ranking[0].totalVotes;
  const tiedCandidates = ranking.filter((c) => c.totalVotes === topScore);
  const isTie = tiedCandidates.length > 1;

  // Vérifier si le Capitaine (MAYOR) a voté pour départager l'égalité
  const mayor = alivePlayers.find((p) => p.status_tags.includes('MAYOR'));
  const mayorVote = mayor ? votes.find((v) => v.voterId === mayor.id) : undefined;
  const mayorBreakTieTarget = isTie && mayorVote
    ? tiedCandidates.find((c) => c.player.id === mayorVote.targetId)
    : undefined;

  let condemnedCandidate: CandidateScore | null = null;

  if (!isTie) {
    condemnedCandidate = ranking[0];
  } else if (mayorBreakTieTarget) {
    condemnedCandidate = mayorBreakTieTarget;
    reactionMessages.push(
      `[Égalité départagée] Le Capitaine (${mayor?.full_name}) tranche en faveur de l'élimination de ${condemnedCandidate.player.full_name}.`
    );
  } else {
    // Règle Bouc Émissaire en cas d'égalité non départagée
    const scapegoat = alivePlayers.find((p) => {
      const r = p.role_id ? roleMap.get(p.role_id) : undefined;
      return r?.slug === 'bouc-emissaire';
    });

    if (scapegoat) {
      condemnedCandidate = scoreMap.get(scapegoat.id) ?? null;
      reactionMessages.push(
        `[Bouc Émissaire] Égalité parfaite au vote ! Le Bouc Émissaire (${scapegoat.full_name}) est automatiquement éliminé à la place des ex-aequo.`
      );
    } else {
      publicAnnouncement.push(
        `Égalité parfaite (${topScore} voix) entre ${tiedCandidates.map((c) => c.player.full_name).join(', ')}. Le village ne parvient pas à se décider : personne n'est éliminé.`
      );
      return {
        ranking,
        isTie: true,
        eliminatedPlayer: null,
        reactionMessages,
        publicAnnouncement,
        updatedPlayers: Array.from(state.values()),
        angelInstantWin,
        villagePowersDisabled,
      };
    }
  }

  if (condemnedCandidate) {
    const victim = state.get(condemnedCandidate.player.id)!;
    const role = victim.role_id ? roleMap.get(victim.role_id) : undefined;

    // Réaction 1 : Idiot du Village gracié au vote
    if (role?.slug === 'idiot-du-village' && !victim.status_tags.includes('NO_VOTE')) {
      victim.status_tags.push('NO_VOTE');
      reactionMessages.push(`[Idiot du Village] ${victim.full_name} révèle sa carte : il est gracié mais perd définitivement son droit de vote.`);
      publicAnnouncement.push(
        `Le village a voulu éliminer ${victim.full_name}, mais il s'agit de l'Idiot du Village ! Il est gracié et reste en vie, privé de droit de vote.`
      );
      return {
        ranking,
        isTie,
        eliminatedPlayer: null,
        reactionMessages,
        publicAnnouncement,
        updatedPlayers: Array.from(state.values()),
        angelInstantWin,
        villagePowersDisabled,
      };
    }

    // Élimination effective
    victim.is_alive = false;
    victim.death_reason = 'Vote du Village';
    victim.death_turn = turnNumber;
    eliminatedPlayer = victim;

    const roleReveal = revealRoleOnDeath && role ? ` (${role.name})` : '';
    publicAnnouncement.push(
      `À l'issue du scrutin (Jour ${turnNumber}), le village a décidé d'éliminer ${victim.full_name}${roleReveal}.`
    );

    // Réaction 2 : Victoire immédiate de l'Ange au Jour 1
    if (role?.slug === 'ange' && turnNumber <= 1) {
      angelInstantWin = true;
      reactionMessages.push(`[VICTOIRE DE L'ANGE] ${victim.full_name} s'est fait éliminer dès le Jour 1 : il remporte immédiatement la partie seul !`);
    }

    // Réaction 3 : Ancien éliminé par le vote du village
    if (role?.slug === 'ancien') {
      villagePowersDisabled = true;
      reactionMessages.push(`[ALERTE ANCIEN] Le village a exécuté l'Ancien ! Tous les rôles spéciaux du Village perdent leurs pouvoirs.`);
    }

    // Réaction 4 : Chasseur
    if (role?.slug === 'chasseur') {
      reactionMessages.push(`[TIR DU CHASSEUR] ${victim.full_name} doit immédiatement désigner sa cible avant de quitter le jeu.`);
    }

    // Réaction 5 : Cascade Amoureux
    const loverTag = victim.status_tags.find((t) => t.startsWith('LOVERS:'));
    if (loverTag) {
      const partnerId = loverTag.split(':')[1];
      const partner = state.get(partnerId);
      if (partner && partner.is_alive) {
        partner.is_alive = false;
        partner.death_reason = 'Chagrin d’amour';
        partner.death_turn = turnNumber;
        const partnerRole = partner.role_id ? roleMap.get(partner.role_id) : undefined;
        reactionMessages.push(`[Cascade Amoureux] ${partner.full_name} meurt immédiatement de chagrin.`);
        publicAnnouncement.push(
          `Dans un ultime soupir, ${partner.full_name}${revealRoleOnDeath && partnerRole ? ` (${partnerRole.name})` : ''} s'effondre de chagrin d'amour.`
        );
      }
    }
  }

  return {
    ranking,
    isTie,
    eliminatedPlayer,
    reactionMessages,
    publicAnnouncement,
    updatedPlayers: Array.from(state.values()),
    angelInstantWin,
    villagePowersDisabled,
  };
}