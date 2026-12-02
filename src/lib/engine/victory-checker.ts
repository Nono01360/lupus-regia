import type { PlayerRecord, RoleCatalogItem } from '@/types/database';

export interface VictoryEvaluation {
  hasWinner: boolean;
  winningCamp: string | null;
  reason: string | null;
  winners: PlayerRecord[];
}

export function evaluateVictoryConditions(
  players: PlayerRecord[],
  roles: RoleCatalogItem[]
): VictoryEvaluation {
  const alive = players.filter((p) => p.is_alive);
  const roleMap = new Map<string, RoleCatalogItem>(roles.map((r) => [r.id, r]));

  if (players.length === 0) {
    return { hasWinner: false, winningCamp: null, reason: null, winners: [] };
  }

  // 1. Égalité mortelle (0 survivant)
  if (alive.length === 0) {
    return {
      hasWinner: true,
      winningCamp: 'Aucun survivant',
      reason: 'Tous les joueurs ont péri durant la partie.',
      winners: [],
    };
  }

  // 2. Victoire Solitaire : Joueur de Flûte (tous les autres vivants sont charmés)
  const piper = alive.find((p) => roleMap.get(p.role_id ?? '')?.slug === 'joueur-de-flute');
  if (piper) {
    const nonCharmedOthers = alive.filter((p) => p.id !== piper.id && !p.status_tags.includes('CHARMED'));
    if (nonCharmedOthers.length === 0) {
      return {
        hasWinner: true,
        winningCamp: 'Solitaire (Joueur de Flûte)',
        reason: `${piper.full_name} a charmé l'intégralité des survivants du village !`,
        winners: [piper],
      };
    }
  }

  // 3. Victoire Solitaire : Loup-Garou Blanc (dernier survivant)
  if (alive.length === 1 && roleMap.get(alive[0].role_id ?? '')?.slug === 'loup-garou-blanc') {
    return {
      hasWinner: true,
      winningCamp: 'Solitaire (Loup-Garou Blanc)',
      reason: `${alive[0].full_name} est l'ultime survivant après avoir éliminé le village et la meute.`,
      winners: [alive[0]],
    };
  }

  // 4. Victoire des Amoureux (2 derniers survivants liés)
  if (alive.length === 2) {
    const [p1, p2] = alive;
    if (p1.status_tags.includes(`LOVERS:${p2.id}`)) {
      return {
        hasWinner: true,
        winningCamp: 'Amoureux',
        reason: `${p1.full_name} et ${p2.full_name} ont survécu ensemble jusqu'à la fin.`,
        winners: [p1, p2],
      };
    }
  }

  const aliveWolves = alive.filter((p) => p.current_camp === 'Loups-Garous');
  const aliveNonWolves = alive.filter((p) => p.current_camp !== 'Loups-Garous');

  // 5. Victoire du Village (0 Loup-Garou vivant)
  if (aliveWolves.length === 0) {
    return {
      hasWinner: true,
      winningCamp: 'Village',
      reason: 'Tous les Loups-Garous et menaces nocturnes ont été éliminés.',
      winners: alive.filter((p) => p.current_camp === 'Village'),
    };
  }

  // 6. Victoire des Loups-Garous (plus aucun non-Loup en vie ou supériorité absolue sans pouvoir de défense)
  if (aliveNonWolves.length === 0) {
    return {
      hasWinner: true,
      winningCamp: 'Loups-Garous',
      reason: 'La meute des Loups-Garous a dévoré l’ensemble du village.',
      winners: aliveWolves,
    };
  }

  return { hasWinner: false, winningCamp: null, reason: null, winners: [] };
}