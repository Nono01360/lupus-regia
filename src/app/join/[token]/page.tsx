'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { ShieldCheck, AlertCircle, Loader2 } from 'lucide-react';

export default function JoinByInviteLinkPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const supabase = createClient();

  const [statusMessage, setStatusMessage] = useState('Vérification de votre accréditation MJ...');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function processInvite() {
      try {
        const token = params?.token;
        if (!token) throw new Error('Lien d’invitation invalide.');

        // 1. Récupérer les détails du poste pré-attribué par le Régisseur
        const { data: invite, error: inviteError } = await supabase
          .from('game_invites')
          .select('*, games(id, title, join_code)')
          .eq('invite_token', token)
          .single();

        if (inviteError || !invite) {
          throw new Error('Ce lien d’invitation est introuvable ou a été révoqué par le Régisseur.');
        }

        setStatusMessage(`Accréditation validée : ${invite.display_name} (${invite.role_type})...`);

        // 2. Récupérer l'utilisateur courant ou ouvrir une session invité anonyme automatique
        let {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          const { data: anonData, error: anonError } = await supabase.auth.signInAnonymously();
          if (anonError || !anonData.user) {
            throw new Error(
              'Impossible d’ouvrir une session invité. Activez "Anonymous Sign-Ins" dans Supabase Auth ou connectez-vous.'
            );
          }
          user = anonData.user;
        }

        // 3. Associer le poste pré-attribué dans game_gms
        await supabase.from('game_gms').upsert(
          {
            game_id: invite.game_id,
            user_id: user.id,
            display_name: invite.display_name,
            role_type: invite.role_type,
            assigned_zone: invite.assigned_zone,
          },
          { onConflict: 'game_id,user_id' }
        );

        // 4. Marquer l'invitation comme activée et mémoriser localement le profil MJ
        await supabase
          .from('game_invites')
          .update({
            claimed_by: user.id,
            claimed_at: new Date().toISOString(),
          })
          .eq('id', invite.id);

        localStorage.setItem(
          `lupus_gm_${invite.game_id}`,
          JSON.stringify({
            displayName: invite.display_name,
            roleType: invite.role_type,
            assignedZone: invite.assigned_zone,
          })
        );

        // 5. Redirection directe vers la console de régie
        router.replace(`/game/${invite.game_id}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur lors de l’accès à la partie.');
      }
    }

    processInvite();
  }, [params?.token, router, supabase]);

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-[#18181B] border border-[#27272A] rounded-2xl p-6 text-center space-y-4 shadow-xl">
        {error ? (
          <>
            <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
            <h1 className="text-lg font-bold">Accès impossible</h1>
            <p className="text-xs text-[#A1A1AA]">{error}</p>
            <button
              type="button"
              onClick={() => router.push('/')}
              className="btn-tactical w-full rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
            >
              Retour à l’accueil
            </button>
          </>
        ) : (
          <>
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto text-emerald-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-bold">Connexion à la Régie</h1>
            <p className="text-xs text-[#A1A1AA] flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-rose-500" />
              {statusMessage}
            </p>
          </>
        )}
      </div>
    </main>
  );
}