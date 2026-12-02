'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Shield, Sparkles, Link2, Volume2, Users, ArrowRight, Lock, Mail } from 'lucide-react';

export default function HomeLandingPage() {
  const router = useRouter();
  const supabase = createClient();

  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleOrganizerAuth(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);

    try {
      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { username: username.trim() || email.split('@')[0] } },
        });
        if (error) throw error;
        if (data.user) {
          await supabase.from('profiles').upsert({
            id: data.user.id,
            email: email.trim(),
            username: username.trim() || email.split('@')[0],
            platform_role: 'user',
          });
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      }

      router.push('/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur d’authentification.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex flex-col justify-between px-4 py-8 sm:py-14">
      <div className="max-w-5xl w-full mx-auto space-y-10">
        {/* En-tête de marque */}
        <header className="text-center space-y-3 max-w-2xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-500 text-xs font-bold tracking-wide uppercase">
            <Sparkles className="w-3.5 h-3.5" />
            Régie Événementielle Loup-Garou GN
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            LUPUS <span className="text-rose-600">REGIA</span>
          </h1>
          <p className="text-sm sm:text-base text-[#A1A1AA] leading-relaxed">
            Orchestration temps réel multi-MJ, résolution nocturne automatisée et régie sonore sans spoil pour vos parties grandeur nature.
          </p>
        </header>

        {/* Grille principale : Espace Organisateur + Explication Accès par Lien */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Colonne 1 : Connexion / Inscription Organisateur (7 cols) */}
          <section className="lg:col-span-7 bg-[#18181B] border border-[#27272A] rounded-3xl p-6 sm:p-8 shadow-xl flex flex-col justify-between space-y-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold flex items-center gap-2">
                  <Shield className="w-5 h-5 text-rose-600" />
                  Espace Régisseur Principal
                </h2>
                <div className="flex rounded-xl bg-[#09090B] p-1 border border-[#27272A] text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setAuthMode('login')}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      authMode === 'login' ? 'bg-rose-600 text-white' : 'text-[#A1A1AA]'
                    }`}
                  >
                    Connexion
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode('signup')}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      authMode === 'signup' ? 'bg-rose-600 text-white' : 'text-[#A1A1AA]'
                    }`}
                  >
                    Créer un compte
                  </button>
                </div>
              </div>
              <p className="text-xs text-[#A1A1AA]">
                Créez vos sessions, configurez vos 25+ rôles et générez des liens d’accès individuels pour votre équipe.
              </p>
            </div>

            <form onSubmit={handleOrganizerAuth} className="space-y-4">
              {authMode === 'signup' && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-[#A1A1AA] mb-1.5">
                    Nom d’organisateur / Association
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Compagnie du Crépuscule"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full h-12 px-4 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:border-rose-500 outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase text-[#A1A1AA] mb-1.5">
                  Adresse e-mail
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#A1A1AA] absolute left-3.5 top-4" />
                  <input
                    type="email"
                    required
                    placeholder="organisateur@domaine.fr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-12 pl-10 pr-4 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:border-rose-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-[#A1A1AA] mb-1.5">
                  Mot de passe
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#A1A1AA] absolute left-3.5 top-4" />
                  <input
                    type="password"
                    required
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-12 pl-10 pr-4 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:border-rose-500 outline-none"
                  />
                </div>
              </div>

              {errorMsg && (
                <p className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-500 font-medium">
                  {errorMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="btn-tactical w-full rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-rose-600/20 cursor-pointer transition"
              >
                {loading
                  ? 'Ouverture de la régie...'
                  : authMode === 'login'
                  ? 'Accéder à mon Tableau de Bord'
                  : 'Créer mon Espace Régisseur'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </section>

          {/* Colonne 2 : Fonctionnement 100 % par Lien Nominatif (5 cols) */}
          <aside className="lg:col-span-5 bg-[#18181B] border border-[#27272A] rounded-3xl p-6 sm:p-8 shadow-xl flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500">
                <Link2 className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-bold">Vous êtes Assistant MJ ou Régie Son ?</h2>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                Aucun code ni création de compte n’est nécessaire. Ouvrez simplement le <strong>lien personnel</strong> généré par votre Régisseur principal pour accéder instantanément à votre poste :
              </p>

              <div className="space-y-2.5 pt-2">
                <div className="p-3 rounded-2xl bg-[#09090B] border border-[#27272A] flex items-start gap-3">
                  <Users className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <p className="font-bold">MJ Terrain & Co-Régisseur</p>
                    <p className="text-[#A1A1AA] mt-0.5">
                      Réveil des rôles de votre quartier, saisie des votes et suivi en direct.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-[#09090B] border border-[#27272A] flex items-start gap-3">
                  <Volume2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <p className="font-bold">Régie Son & Lumière (Mode Non-Spoil)</p>
                    <p className="text-[#A1A1AA] mt-0.5">
                      Suivi des phases, chronos et annonces publiques sans jamais révéler les rôles secrets des joueurs.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-500 font-medium">
              Astuce : Demandez au Régisseur de copier votre lien nominatif depuis l’onglet Équipe de la partie.
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}