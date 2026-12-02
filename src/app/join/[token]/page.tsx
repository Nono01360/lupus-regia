'use client';

import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { ShieldCheck, AlertCircle, Loader2 } from 'lucide-react';

function JoinByInviteContent() {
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

        const { data: invite, error: inviteError } = await supabase
          .from('game_invites')
          .select('*, games(id, title, join_code)')
          .eq('invite_token', token)
          .single();

        if (inviteError || !invite) {
          throw new Error('Ce lien d’invitation est introuvable ou a été révoqué par le Régisseur.');
        }

        setStatusMessage(`Accréditation validée : ${invite.display_name} (${invite.role_type})...`);

        // Tenter de récupérer un compte connecté ou une session anonyme si activée
        let {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          const { data: anonData } = await supabase.auth.signInAnonymously();
          if (anonData?.user) {
            user = anonData.user;
          }
        }

        // Si un user_id est disponible, synchroniser dans game_gms
        if (user) {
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
        }

        // Marquer le lien comme activé
        await supabase
          .from('game_invites')
          .update({
            claimed_by: user?.id ?? null,
            claimed_at: new Date().toISOString(),
          })
          .eq('id', invite.id);

        // Mémoriser localement l'accréditation complète du poste
        localStorage.setItem(
          `lupus_gm_${invite.game_id}`,
          JSON.stringify({
            inviteToken: invite.invite_token,
            displayName: invite.display_name,
            roleType: invite.role_type,
            assignedZone: invite.assigned_zone,
          })
        );

        router.replace(`/game/${invite.game_id}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur lors de l’accès à la partie.');
      }
    }

    processInvite();
  }, [params?.token, router, supabase]);

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-[#18181B] border border-[#27272A] rounded-3xl p-6 text-center space-y-4 shadow-xl">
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

export default function JoinByInviteLinkPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center p-4">
          <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
        </main>
      }
    >
      <JoinByInviteContent />
    </Suspense>
  );
}