'use client';

import { useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  Shuffle,
  X,
  Plus,
  Minus,
  Scale,
  CheckCircle2,
  AlertTriangle,
  Users,
  Sparkles,
} from 'lucide-react';

export interface RoleCatalogEntry {
  id: string;
  name: string;
  camp: string;
  wake_priority: number;
  mj_guide: string;
}

export interface PlayerBasicEntry {
  id: string;
  full_name: string;
  role_id: string | null;
  current_camp: string;
}

interface CompositionBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  gameId: string;
  players: PlayerBasicEntry[];
  roles: RoleCatalogEntry[];
  onDistributionSuccess: () => Promise<void> | void;
}

// Pondération d'équilibrage par rôle (positif = force Village, négatif = force Loups/Menace)
function getRoleBalanceWeight(role: RoleCatalogEntry): number {
  const n = role.name.toLowerCase();
  if (role.camp === 'Loups-Garous') {
    if (n.includes('infect')) return -4.5;
    if (n.includes('grand méchant') || n.includes('grand mechant')) return -4;
    if (n.includes('blanc')) return -1.5; // Affaiblit le camp des Loups car il joue solo
    return -3;
  }
  if (role.camp === 'Solo' || role.camp === 'Solitaire') {
    return -2;
  }
  // Rôles du Village
  if (n.includes('voyante')) return 2.5;
  if (n.includes('sorcière') || n.includes('sorciere')) return 2.5;
  if (n.includes('salvateur') || n.includes('garde')) return 2;
  if (n.includes('chasseur')) return 1.5;
  if (n.includes('cupidon')) return 0.5;
  if (n.includes('petite fille') || n.includes('renard') || n.includes('corbeau')) return 1.5;
  return 1; // Simple Villageois ou rôle standard
}

export function CompositionBuilderModal({
  isOpen,
  onClose,
  gameId,
  players,
  roles,
  onDistributionSuccess,
}: CompositionBuilderModalProps) {
  const supabase = createClient();

  // Dictionnaire { [roleId]: quantité }
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [campFilter, setCampFilter] = useState<'ALL' | 'Loups-Garous' | 'Village' | 'Solo'>('ALL');
  const [distributing, setDistributing] = useState(false);

  const playerCount = players.length;

  const totalSelected = useMemo(
    () => Object.values(counts).reduce((acc, qty) => acc + qty, 0),
    [counts]
  );

  // Calcul des statistiques par camp & diagnostic d'équilibre
  const balanceAnalysis = useMemo(() => {
    let wolves = 0;
    let villagers = 0;
    let solos = 0;
    let balanceScore = 0;

    for (const role of roles) {
      const qty = counts[role.id] ?? 0;
      if (qty === 0) continue;

      if (role.camp === 'Loups-Garous') wolves += qty;
      else if (role.camp === 'Solo' || role.camp === 'Solitaire') solos += qty;
      else villagers += qty;

      balanceScore += getRoleBalanceWeight(role) * qty;
    }

    const total = wolves + villagers + solos;
    const wolfRatio = total > 0 ? wolves / total : 0;

    let status: 'empty' | 'balanced' | 'wolves_favored' | 'village_favored' | 'solo_heavy' = 'empty';
    let label = 'Sélectionnez des rôles';
    let detail = 'Ajoutez des rôles jusqu’à atteindre le nombre de joueurs inscrits.';

    if (total > 0) {
      if (wolves === 0 && solos === 0) {
        status = 'village_favored';
        label = 'Aucun ennemi nocturne';
        detail = 'Ajoutez au moins 1 Loup-Garou ou rôle Solo pour lancer la partie.';
      } else if (solos >= Math.max(2, Math.ceil(total * 0.25))) {
        status = 'solo_heavy';
        label = 'Composition très chaotique (Solos nombreux)';
        detail = `${solos} rôles solitaires présents : la partie sera très imprévisible.`;
      } else if (wolfRatio > 0.34 || balanceScore < -2.5) {
        status = 'wolves_favored';
        label = 'Avantage Loups-Garous';
        detail = `${Math.round(wolfRatio * 100)}% de Loups (recommandé : 20% à 28%). Ajoutez des rôles protecteurs ou des Villageois.`;
      } else if (wolfRatio < 0.16 || balanceScore > 4.5) {
        status = 'village_favored';
        label = 'Avantage Village';
        detail = `${Math.round(wolfRatio * 100)}% de Loups ou trop de pouvoirs défensifs : les Loups risquent d’être vite éliminés.`;
      } else {
        status = 'balanced';
        label = 'Composition Équilibrée ✓';
        detail = `${wolves} Loup(s), ${villagers} Villageois, ${solos} Solo(s) — Ratio idéal (${Math.round(
          wolfRatio * 100
        )}% de Loups).`;
      }
    }

    return { wolves, villagers, solos, balanceScore, status, label, detail };
  }, [counts, roles]);

  if (!isOpen) return null;

  function updateCount(roleId: string, delta: number) {
    setCounts((prev) => {
      const current = prev[roleId] ?? 0;
      const next = Math.max(0, current + delta);
      return { ...prev, [roleId]: next };
    });
  }

  // Remplir automatiquement le reste avec "Simple Villageois"
  function handleFillWithVillagers() {
    const remaining = playerCount - totalSelected;
    if (remaining <= 0) return;

    const villagerRole =
      roles.find((r) => r.name.toLowerCase().includes('simple villageois')) ??
      roles.find((r) => r.name.toLowerCase().includes('villageois') && r.camp === 'Village');

    if (!villagerRole) {
      alert('Aucun rôle "Simple Villageois" trouvé dans le catalogue.');
      return;
    }

    updateCount(villagerRole.id, remaining);
  }

  // Générer une composition équilibrée automatique selon le nombre de joueurs
  function handleAutoSuggestBalanced() {
    if (playerCount === 0) return;
    const nextCounts: Record<string, number> = {};

    const findRole = (keyword: string) =>
      roles.find((r) => r.name.toLowerCase().includes(keyword.toLowerCase()));

    const wolfCount = Math.max(1, Math.round(playerCount * 0.24));
    const basicWolf = findRole('loup-garou') ?? roles.find((r) => r.camp === 'Loups-Garous');
    const seer = findRole('voyante');
    const witch = findRole('sorci');
    const hunter = findRole('chasseur');
    const guard = findRole('salvateur');
    const villager = findRole('simple villageois') ?? roles.find((r) => r.camp === 'Village');

    let allocated = 0;

    if (basicWolf) {
      nextCounts[basicWolf.id] = wolfCount;
      allocated += wolfCount;
    }
    if (seer && allocated < playerCount) {
      nextCounts[seer.id] = 1;
      allocated += 1;
    }
    if (witch && allocated < playerCount && playerCount >= 6) {
      nextCounts[witch.id] = 1;
      allocated += 1;
    }
    if (hunter && allocated < playerCount && playerCount >= 7) {
      nextCounts[hunter.id] = 1;
      allocated += 1;
    }
    if (guard && allocated < playerCount && playerCount >= 9) {
      nextCounts[guard.id] = 1;
      allocated += 1;
    }
    if (villager && allocated < playerCount) {
      nextCounts[villager.id] = (nextCounts[villager.id] ?? 0) + (playerCount - allocated);
    }

    setCounts(nextCounts);
  }

  // Mélange aléatoire Fisher-Yates et enregistrement en base
  async function handleConfirmRandomDraw() {
    if (playerCount === 0) {
      alert('Ajoutez d’abord des joueurs à la partie avant de lancer le tirage.');
      return;
    }
    if (totalSelected !== playerCount) {
      alert(
        `Le nombre de rôles sélectionnés (${totalSelected}) doit être égal au nombre de joueurs (${playerCount}).`
      );
      return;
    }

    setDistributing(true);
    try {
      // 1. Construire le paquet de cartes exact
      const deck: RoleCatalogEntry[] = [];
      for (const role of roles) {
        const qty = counts[role.id] ?? 0;
        for (let i = 0; i < qty; i++) {
          deck.push(role);
        }
      }

      // 2. Mélanger aléatoirement (Fisher-Yates)
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }

      // 3. Assigner chaque carte à un joueur
      for (let idx = 0; idx < players.length; idx++) {
        const player = players[idx];
        const assignedRole = deck[idx];

        const { error } = await supabase
          .from('players')
          .update({
            role_id: assignedRole.id,
            current_camp: assignedRole.camp,
          })
          .eq('id', player.id)
          .eq('game_id', gameId);

        if (error) throw error;
      }

      await onDistributionSuccess();
      onClose();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de la distribution des rôles.');
    } finally {
      setDistributing(false);
    }
  }

  const filteredRoles = roles.filter((r) => {
    if (campFilter === 'ALL') return true;
    if (campFilter === 'Solo') return r.camp === 'Solo' || r.camp === 'Solitaire';
    return r.camp === campFilter;
  });

  const remainingToAssign = playerCount - totalSelected;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="bg-[#18181B] border border-[#27272A] rounded-3xl max-w-3xl w-full p-5 sm:p-6 shadow-2xl flex flex-col max-h-[90vh] space-y-4">
        {/* En-tête */}
        <div className="flex items-center justify-between border-b border-[#27272A] pb-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
              <Shuffle className="w-5 h-5 text-rose-500" />
              Composition & Tirage Aléatoire
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Choisissez exactement les rôles et quantités à distribuer aux {playerCount} joueurs inscrits.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-[#27272A] hover:opacity-80 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Bandeau Indicateur d'Équilibre & Compteur */}
        <div
          className={`p-4 rounded-2xl border space-y-2 shrink-0 ${
            balanceAnalysis.status === 'balanced'
              ? 'bg-emerald-500/15 border-emerald-500/40'
              : balanceAnalysis.status === 'empty'
              ? 'bg-[#09090B] border-[#27272A]'
              : 'bg-amber-500/15 border-amber-500/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {balanceAnalysis.status === 'balanced' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : balanceAnalysis.status === 'empty' ? (
                <Scale className="w-4 h-4 text-[#A1A1AA] shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
              )}
              <span className="font-bold text-xs sm:text-sm">{balanceAnalysis.label}</span>
            </div>

            <span
              className={`px-3 py-1 rounded-full font-mono text-xs font-bold flex items-center gap-1.5 ${
                totalSelected === playerCount && playerCount > 0
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#27272A] text-amber-500'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              {totalSelected} / {playerCount} cartes
            </span>
          </div>

          <p className="text-xs text-[#A1A1AA]">{balanceAnalysis.detail}</p>

          {/* Actions rapides d'aide au remplissage */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleAutoSuggestBalanced}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" /> Suggérer compo équilibrée ({playerCount}j)
            </button>

            {remainingToAssign > 0 && (
              <button
                type="button"
                onClick={handleFillWithVillagers}
                className="px-3 py-1.5 rounded-xl bg-[#27272A] hover:border-rose-400 text-xs font-semibold cursor-pointer"
              >
                + Compléter avec {remainingToAssign} Simple(s) Villageois
              </button>
            )}

            {totalSelected > 0 && (
              <button
                type="button"
                onClick={() => setCounts({})}
                className="px-3 py-1.5 rounded-xl bg-[#27272A] text-xs text-rose-500 cursor-pointer"
              >
                Tout vider
              </button>
            )}
          </div>
        </div>

        {/* Filtres par camp */}
        <div className="flex items-center gap-1.5 overflow-x-auto shrink-0 pb-1">
          {(
            [
              { id: 'ALL', label: `Tous (${roles.length})` },
              { id: 'Loups-Garous', label: `Loups-Garous (${balanceAnalysis.wolves})` },
              { id: 'Village', label: `Village (${balanceAnalysis.villagers})` },
              { id: 'Solo', label: `Solo (${balanceAnalysis.solos})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCampFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 cursor-pointer ${
                campFilter === tab.id ? 'bg-rose-600 text-white' : 'bg-[#09090B] text-[#A1A1AA] border border-[#27272A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Liste scrollable des rôles avec compteurs - / + */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {filteredRoles.map((role) => {
            const qty = counts[role.id] ?? 0;
            return (
              <div
                key={role.id}
                className={`p-3 rounded-2xl border flex items-center justify-between gap-3 transition ${
                  qty > 0 ? 'bg-rose-600/10 border-rose-500/40' : 'bg-[#09090B] border-[#27272A]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm truncate">{role.name}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        role.camp === 'Loups-Garous'
                          ? 'bg-rose-500/20 text-rose-500'
                          : role.camp === 'Solo' || role.camp === 'Solitaire'
                          ? 'bg-amber-500/20 text-amber-500'
                          : 'bg-emerald-500/20 text-emerald-400'
                      }`}
                    >
                      {role.camp}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#A1A1AA] line-clamp-1 mt-0.5">{role.mj_guide}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={qty === 0}
                    onClick={() => updateCount(role.id, -1)}
                    className="w-9 h-9 rounded-xl bg-[#27272A] disabled:opacity-30 flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-6 text-center font-mono font-bold text-sm">{qty}</span>
                  <button
                    type="button"
                    onClick={() => updateCount(role.id, 1)}
                    className="w-9 h-9 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bouton de validation finale */}
        <div className="pt-2 border-t border-[#27272A] shrink-0">
          <button
            type="button"
            disabled={distributing || playerCount === 0 || totalSelected !== playerCount}
            onClick={handleConfirmRandomDraw}
            className="btn-tactical w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Shuffle className="w-4 h-4" />
            {distributing
              ? 'Distribution aléatoire en cours...'
              : totalSelected === playerCount
              ? `Lancer le Tirage Aléatoire (${totalSelected} rôles)`
              : `Ajustez les rôles (${totalSelected} / ${playerCount} joueurs)`}
          </button>
        </div>
      </div>
    </div>
  );
}