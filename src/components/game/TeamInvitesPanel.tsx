'use client';

import { useEffect, useState, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { UserPlus, Copy, Check, Trash2, Link2, Shield, MapPin } from 'lucide-react';

interface GameInviteRecord {
  id: string;
  invite_token: string;
  display_name: string;
  role_type: 'regisseur' | 'mj_terrain' | 'regie_son';
  assigned_zone: string | null;
  claimed_at: string | null;
}

interface TeamInvitesPanelProps {
  gameId: string;
  isRegisseur: boolean;
}

export function TeamInvitesPanel({ gameId, isRegisseur }: TeamInvitesPanelProps) {
  const supabase = createClient();
  const [invites, setInvites] = useState<GameInviteRecord[]>([]);
  const [displayName, setDisplayName] = useState('');
  const [roleType, setRoleType] = useState<'mj_terrain' | 'regisseur' | 'regie_son'>('mj_terrain');
  const [assignedZone, setAssignedZone] = useState('');
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadInvites = useCallback(async () => {
    const { data } = await supabase
      .from('game_invites')
      .select('*')
      .eq('game_id', gameId)
      .order('created_at', { ascending: true });

    if (data) setInvites(data as GameInviteRecord[]);
  }, [gameId, supabase]);

  useEffect(() => {
    loadInvites();
  }, [loadInvites]);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim()) return;
    setCreating(true);

    try {
      const { error } = await supabase.from('game_invites').insert({
        game_id: gameId,
        display_name: displayName.trim(),
        role_type: roleType,
        assigned_zone: assignedZone.trim() || null,
      });

      if (error) throw error;

      setDisplayName('');
      setAssignedZone('');
      await loadInvites();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de la création du lien.');
    } finally {
      setCreating(false);
    }
  }

  async function handleCopyInviteLink(invite: GameInviteRecord) {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const fullUrl = `${origin}/join/${invite.invite_token}`;
    await navigator.clipboard.writeText(fullUrl);
    setCopiedId(invite.id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function handleDeleteInvite(id: string) {
    await supabase.from('game_invites').delete().eq('id', id);
    await loadInvites();
  }

  if (!isRegisseur) return null;

  return (
    <section className="bg-[#18181B] border border-[#27272A] rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wider text-amber-500 flex items-center gap-2">
            <Link2 className="w-4 h-4" />
            Équipe MJ & Liens d’Accès Direct (Sans e-mail)
          </h2>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Pré-attribuez les postes et zones : chaque assistant rejoint instantanément en ouvrant son lien.
          </p>
        </div>
      </div>

      {/* Formulaire de création d'un accès assistant */}
      <form onSubmit={handleCreateInvite} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
        <input
          type="text"
          required
          placeholder="Prénom / Pseudo MJ *"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          className="h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
        />

        <select
        value={roleType}
        onChange={(e) => setRoleType(e.target.value as 'mj_terrain' | 'regisseur' | 'regie_son')}
        className="h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs font-medium"
        >
        <option value="mj_terrain">MJ Terrain (Réveil & Votes)</option>
        <option value="regisseur">Co-Régisseur (Contrôle Total)</option>
        <option value="regie_son">Régie Son / Lumière (Non-Spoil)</option>
        </select>

        <input
          type="text"
          placeholder="Zone attribuée (ex: Forêt, Place...)"
          value={assignedZone}
          onChange={(e) => setAssignedZone(e.target.value)}
          className="h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
        />

        <button
          type="submit"
          disabled={creating}
          className="btn-tactical rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          {creating ? 'Création...' : 'Générer le lien'}
        </button>
      </form>

      {/* Liste des liens pré-attribués */}
      {invites.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-[#27272A]">
          {invites.map((inv) => (
            <div
              key={inv.id}
              className="p-3 rounded-xl bg-[#09090B] border border-[#27272A] flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm">{inv.display_name}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold flex items-center gap-1 ${
                        inv.role_type === 'regisseur'
                        ? 'bg-amber-500/20 text-amber-500'
                        : inv.role_type === 'regie_son'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-indigo-500/20 text-indigo-400'
                    }`}
                    >
                    <Shield className="w-3 h-3" />
                    {inv.role_type === 'regisseur'
                        ? 'Co-Régisseur'
                        : inv.role_type === 'regie_son'
                        ? 'Régie Son (Non-Spoil)'
                        : 'MJ Terrain'}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] ${
                      inv.claimed_at ? 'bg-emerald-500/20 text-emerald-400' : 'bg-[#27272A] text-[#A1A1AA]'
                    }`}
                  >
                    {inv.claimed_at ? 'Lien activé ✓' : 'En attente'}
                  </span>
                </div>
                {inv.assigned_zone && (
                  <p className="text-[11px] text-[#A1A1AA] flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-rose-500" /> Zone : {inv.assigned_zone}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyInviteLink(inv)}
                  className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedId === inv.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === inv.id ? 'Lien copié !' : 'Copier le lien'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteInvite(inv.id)}
                  className="p-2 rounded-xl bg-[#27272A] hover:text-rose-500 cursor-pointer"
                  title="Révoquer ce lien"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}