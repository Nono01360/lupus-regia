'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import type { GameRecord } from '@/types/database';
import {
  Plus,
  Play,
  Users,
  KeyRound,
  LogOut,
  Shield,
  Calendar,
  Sparkles,
  Copy,
  Check,
  Settings,
} from 'lucide-react';

function generateJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function generatePin(): string {
  return Math.floor(1000 + Math.random() * 9000).toString();
}

export default function OrganizerDashboardPage() {
  const router = useRouter();
  const supabase = createClient();

  const [userId, setUserId] = useState<string | null>(null);
  const [username, setUsername] = useState<string>('');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [games, setGames] = useState<GameRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Formulaire création partie
  const [title, setTitle] = useState('');
  const [revealRoleOnDeath, setRevealRoleOnDeath] = useState(true);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    async function loadDashboard() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push('/');
        return;
      }

      setUserId(user.id);

      const { data: profile } = await supabase
        .from('profiles')
        .select('username, platform_role')
        .eq('id', user.id)
        .single();

      if (profile) {
        setUsername(profile.username);
        setIsSuperAdmin(profile.platform_role === 'super_admin' || profile.platform_role === 'support_agent');
      }

      const { data: userGames } = await supabase
        .from('games')
        .select('*')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false });

      if (userGames) {
        setGames(userGames as GameRecord[]);
      }

      setLoading(false);
    }

    loadDashboard();
  }, [router, supabase]);

  async function handleCreateGame(e: React.FormEvent) {
    e.preventDefault();
    if (!userId || !title.trim()) return;
    setCreating(true);

    try {
      const joinCode = generateJoinCode();
      const mjPin = generatePin();

      const { data: newGame, error } = await supabase
        .from('games')
        .insert({
          title: title.trim(),
          join_code: joinCode,
          mj_pin: mjPin,
          owner_id: userId,
          status: 'setup',
          settings: {
            reveal_role_on_death: revealRoleOnDeath,
            allow_offline_queue: true,
          },
        })
        .select('*')
        .single();

      if (error) throw error;

      // Inscrire automatiquement l'organisateur comme Régisseur Principal de la session
      const { data: gmEntry } = await supabase
        .from('game_gms')
        .insert({
          game_id: newGame.id,
          user_id: userId,
          display_name: username || 'Organisateur',
          gm_role: 'regisseur',
          is_online: true,
        })
        .select('id')
        .single();

      if (gmEntry) {
        localStorage.setItem(
          `lupus_gm_${newGame.id}`,
          JSON.stringify({
            gmId: gmEntry.id,
            displayName: username || 'Organisateur',
            gmRole: 'regisseur',
            assignedZone: null,
          })
        );
      }

      setGames([newGame as GameRecord, ...games]);
      setTitle('');
    } catch (err: unknown) {
      console.error('Détail erreur création partie :', err);
      const message =
        typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Erreur inconnue lors de la création de la partie.';
      alert(`Erreur Supabase : ${message}`);
    } finally {
      setCreating(false);
    }
  }

  function copyCredentials(game: GameRecord) {
    navigator.clipboard.writeText(`Session LUPUS REGIA : ${game.title}\nCode : ${game.join_code}\nPIN MJ : ${game.mj_pin}`);
    setCopiedId(game.id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push('/');
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-sm text-[#A1A1AA]">
        Chargement de l’espace Organisateur...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Barre supérieure */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#27272A]">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Tableau de Bord Organisateur</h1>
            <p className="text-sm text-[#A1A1AA]">Bienvenue, {username}</p>
          </div>
          <div className="flex items-center gap-3">
            {isSuperAdmin && (
              <button
                onClick={() => router.push('/admin')}
                className="btn-tactical px-4 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 text-sm font-medium flex items-center gap-2 hover:bg-amber-500/25 transition cursor-pointer"
              >
                <Shield className="w-4 h-4" />
                Panel Super-Admin
              </button>
            )}
            <button
              onClick={handleLogout}
              className="btn-tactical px-4 rounded-xl bg-[#18181B] border border-[#27272A] text-sm text-[#A1A1AA] hover:text-white flex items-center gap-2 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Déconnexion
            </button>
          </div>
        </header>

        {/* Création rapide de session */}
        <section className="bg-[#18181B] border border-[#27272A] rounded-2xl p-6">
          <h2 className="text-lg font-semibold flex items-center gap-2 mb-4">
            <Sparkles className="w-5 h-5 text-rose-500" />
            Nouvelle Session Loup-Garou / GN
          </h2>
          <form onSubmit={handleCreateGame} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-6">
              <label className="block text-xs font-medium text-[#A1A1AA] uppercase mb-1.5">
                Nom de l’événement / Partie
              </label>
              <input
                type="text"
                required
                placeholder="Ex: Grand GN Nocturne — Forêt de Brocéliande"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-12 px-3.5 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="md:col-span-3 flex items-center h-12 px-3.5 rounded-xl bg-[#09090B] border border-[#27272A]">
              <label className="flex items-center gap-2.5 text-xs text-[#FAFAFA] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={revealRoleOnDeath}
                  onChange={(e) => setRevealRoleOnDeath(e.target.checked)}
                  className="w-4 h-4 accent-rose-600"
                />
                Révéler le rôle à la mort
              </label>
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={creating}
                className="btn-tactical w-full rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 font-semibold text-sm text-white flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {creating ? 'Création...' : 'Créer la Session'}
              </button>
            </div>
          </form>
        </section>

        {/* Liste des sessions */}
        <section className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#A1A1AA]" />
            Vos Sessions ({games.length})
          </h2>

          {games.length === 0 ? (
            <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-10 text-center text-sm text-[#A1A1AA]">
              Aucune session créée pour le moment. Utilisez le formulaire ci-dessus pour lancer votre première partie.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {games.map((game) => (
                <div
                  key={game.id}
                  className="bg-[#18181B] border border-[#27272A] rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <h3 className="font-semibold text-base text-white">{game.title}</h3>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-mono uppercase bg-zinc-800 text-zinc-300 border border-zinc-700">
                        {game.status}
                      </span>
                    </div>

                    {/* Accès équipe MJ */}
                    <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs">
                      <div>
                        <span className="text-[#A1A1AA] mr-1.5">Code :</span>
                        <span className="font-mono font-bold text-rose-400 tracking-wider">{game.join_code}</span>
                      </div>
                      <span className="text-zinc-700">|</span>
                      <div className="flex items-center gap-1">
                        <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                        <span className="text-[#A1A1AA]">PIN MJ :</span>
                        <span className="font-mono font-bold text-amber-300">{game.mj_pin}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyCredentials(game)}
                        className="ml-auto px-2 py-1 rounded bg-[#18181B] hover:bg-zinc-800 text-[#A1A1AA] hover:text-white flex items-center gap-1 transition cursor-pointer"
                        title="Copier les accès MJ"
                      >
                        {copiedId === game.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId === game.id ? 'Copié' : 'Partager'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => router.push(`/game/${game.id}/setup`)}
                      className="btn-tactical rounded-xl bg-[#27272A] hover:bg-zinc-700 text-sm font-medium flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <Users className="w-4 h-4 text-amber-400" />
                      Joueurs & Rôles
                    </button>
                    <button
                      onClick={() => router.push(`/game/${game.id}`)}
                      className="btn-tactical rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold text-white flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      Ouvrir la Régie
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}