'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Moon, ShieldAlert, Radio, Users, KeyRound, MapPin, LogIn, UserPlus } from 'lucide-react';

export default function HomePage() {
  const router = useRouter();
  const supabase = createClient();

  // État Onboarding MJ Terrain
  const [joinCode, setJoinCode] = useState('');
  const [mjPin, setMjPin] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [gmRole, setGmRole] = useState<'terrain' | 'regisseur' | 'regie_son'>('terrain');
  const [assignedZone, setAssignedZone] = useState('');
  const [gmLoading, setGmLoading] = useState(false);
  const [gmError, setGmError] = useState<string | null>(null);

  // État Auth Organisateur / Super-Admin
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  // Rejoindre une session active via Code + PIN MJ
  async function handleJoinSession(e: React.FormEvent) {
    e.preventDefault();
    setGmError(null);
    setGmLoading(true);

    try {
      const { data, error } = await supabase.rpc('verify_gm_session_pin', {
        p_join_code: joinCode.trim().toUpperCase(),
        p_mj_pin: mjPin.trim(),
      });

      if (error) throw error;
      if (!data || data.length === 0) {
        setGmError('Code Session ou PIN MJ invalide (ou partie déjà terminée).');
        setGmLoading(false);
        return;
      }

      const session = data[0];
      const { data: userData } = await supabase.auth.getUser();

      // Enregistrer le MJ dans game_gms
      const { data: gmRecord, error: gmInsertError } = await supabase
        .from('game_gms')
        .insert({
          game_id: session.game_id,
          user_id: userData.user?.id ?? null,
          display_name: displayName.trim(),
          gm_role: gmRole,
          assigned_zone: assignedZone.trim() || null,
          is_online: true,
        })
        .select('id')
        .single();

      if (gmInsertError) throw gmInsertError;

      // Sauvegarder la session locale pour la reconnexion instantanée hors-ligne
      localStorage.setItem(
        `lupus_gm_${session.game_id}`,
        JSON.stringify({
          gmId: gmRecord.id,
          displayName: displayName.trim(),
          gmRole,
          assignedZone: assignedZone.trim() || null,
        })
      );

      router.push(`/game/${session.game_id}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erreur de connexion à la régie.';
      setGmError(message);
    } finally {
      setGmLoading(false);
    }
  }

  // Connexion / Création de compte Organisateur
  async function handleOrganizerAuth(e: React.FormEvent) {
    e.preventDefault();
    setAuthMessage(null);
    setAuthLoading(true);

    try {
      if (authMode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.push('/dashboard');
      } else {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { username: username.trim() || email.split('@')[0] } },
        });
        if (error) throw error;
        setAuthMessage('Compte créé. Vérifiez vos e-mails ou connectez-vous.');
        setAuthMode('login');
      }
    } catch (err: unknown) {
      setAuthMessage(err instanceof Error ? err.message : 'Échec d’authentification.');
    } finally {
      setAuthLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex flex-col justify-between p-4 md:p-8">
      {/* En-tête */}
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between py-4 border-b border-[#27272A]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-600/20 border border-rose-500/40 flex items-center justify-center text-rose-500">
            <Moon className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-wider uppercase">LUPUS REGIA</h1>
            <p className="text-xs text-[#A1A1AA]">Régie Live-Ops Multi-MJ • GN & Physique</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
          <Radio className="w-3.5 h-3.5 animate-pulse" />
          Tactical Night Mode
        </span>
      </header>

      {/* Grille principale */}
      <section className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6 my-8">
        {/* Carte 1 : Accès Rapide Équipe MJ Terrain */}
        <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-6 shadow-2xl">
          <div className="flex items-center gap-2.5 mb-2">
            <ShieldAlert className="w-5 h-5 text-rose-500" />
            <h2 className="text-lg font-semibold">Rejoindre une Régie Terrain</h2>
          </div>
          <p className="text-sm text-[#A1A1AA] mb-6">
            Accès immédiat MJ Terrain, Régisseur ou Régie Son via le code de session.
          </p>

          <form onSubmit={handleJoinSession} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] uppercase mb-1.5">
                  Code Session
                </label>
                <input
                  type="text"
                  required
                  maxLength={8}
                  placeholder="EX: GN2026"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  className="w-full h-12 px-3.5 rounded-xl bg-[#09090B] border border-[#27272A] text-base font-mono tracking-widest uppercase focus:outline-none focus:border-rose-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] uppercase mb-1.5">
                  Code PIN MJ
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#A1A1AA] absolute left-3.5 top-4" />
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    maxLength={6}
                    placeholder="••••"
                    value={mjPin}
                    onChange={(e) => setMjPin(e.target.value)}
                    className="w-full h-12 pl-10 pr-3.5 rounded-xl bg-[#09090B] border border-[#27272A] text-base font-mono tracking-widest focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] uppercase mb-1.5">
                Nom / Pseudo MJ
              </label>
              <input
                type="text"
                required
                placeholder="Ex: MJ Nolann"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-12 px-3.5 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] uppercase mb-1.5">
                  Poste en Régie
                </label>
                <select
                  value={gmRole}
                  onChange={(e) => setGmRole(e.target.value as 'terrain' | 'regisseur' | 'regie_son')}
                  className="w-full h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-rose-500"
                >
                  <option value="terrain">MJ Terrain</option>
                  <option value="regisseur">Régisseur Principal</option>
                  <option value="regie_son">Régie Son (Zéro-Spoiler)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] uppercase mb-1.5">
                  Zone / Campement
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-[#A1A1AA] absolute left-3.5 top-4" />
                  <input
                    type="text"
                    placeholder="Ex: Forêt Nord"
                    value={assignedZone}
                    onChange={(e) => setAssignedZone(e.target.value)}
                    className="w-full h-12 pl-10 pr-3.5 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>
            </div>

            {gmError && (
              <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200">
                {gmError}
              </div>
            )}

            <button
              type="submit"
              disabled={gmLoading}
              className="btn-tactical w-full rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 font-semibold text-white transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {gmLoading ? 'Connexion au poste...' : 'Entrer en Régie Live'}
            </button>
          </form>
        </div>

        {/* Carte 2 : Espace Organisateur & Super-Admin */}
        <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2.5">
                <Users className="w-5 h-5 text-amber-400" />
                <h2 className="text-lg font-semibold">Espace Organisateur & Admin</h2>
              </div>
              <div className="flex rounded-lg bg-[#09090B] p-1 border border-[#27272A]">
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`px-2.5 py-1 text-xs rounded-md transition cursor-pointer ${
                    authMode === 'login' ? 'bg-[#27272A] text-white' : 'text-[#A1A1AA]'
                  }`}
                >
                  Connexion
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={`px-2.5 py-1 text-xs rounded-md transition cursor-pointer ${
                    authMode === 'register' ? 'bg-[#27272A] text-white' : 'text-[#A1A1AA]'
                  }`}
                >
                  Créer un compte
                </button>
              </div>
            </div>

            <p className="text-sm text-[#A1A1AA] mb-6">
              Créez vos sessions GN, configurez vos rôles personnalisés et pilotez vos équipes MJ.
            </p>

            <form onSubmit={handleOrganizerAuth} className="space-y-4">
              {authMode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] uppercase mb-1.5">
                    Nom d’Organisateur
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Association Nocturne"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full h-12 px-3.5 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-amber-400"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] uppercase mb-1.5">
                  Adresse E-mail
                </label>
                <input
                  type="email"
                  required
                  placeholder="orga@lupus-regia.fr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-12 px-3.5 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] uppercase mb-1.5">
                  Mot de passe
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-12 px-3.5 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-amber-400"
                />
              </div>

              {authMessage && (
                <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-500/40 text-xs text-amber-200">
                  {authMessage}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="btn-tactical w-full rounded-xl bg-[#27272A] hover:bg-zinc-700 disabled:opacity-50 font-semibold text-white transition flex items-center justify-center gap-2 cursor-pointer"
              >
                {authMode === 'login' ? (
                  <>
                    <LogIn className="w-4 h-4" />
                    {authLoading ? 'Connexion...' : 'Accéder au Dashboard Organisateur'}
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    {authLoading ? 'Création...' : 'Créer mon compte Organisateur'}
                  </>
                )}
              </button>
            </form>
          </div>

          <div className="mt-6 pt-4 border-t border-[#27272A] flex items-center justify-between text-xs text-[#A1A1AA]">
            <span>Synchronisation Offline-First (IndexedDB)</span>
            <span>v1.0 • Architecture Zero-Cost</span>
          </div>
        </div>
      </section>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-[#A1A1AA] py-2">
        LUPUS REGIA — Moteur déterministe & Régie Live-Ops Multi-MJ
      </footer>
    </main>
  );
}