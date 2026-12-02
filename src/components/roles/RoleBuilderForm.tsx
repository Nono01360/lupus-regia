'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { PassiveTrigger, RoleAbility, RoleCatalogItem, WakeFrequency } from '@/types/database';
import { Plus, Trash2, Save, Sparkles } from 'lucide-react';

interface RoleBuilderFormProps {
  isSuperAdminMode?: boolean;
  editingRole?: RoleCatalogItem | null;
  onSaved: (role: RoleCatalogItem) => void;
  onCancel?: () => void;
}

const ABILITY_TYPES: RoleAbility['type'][] = [
  'KILL',
  'ABSOLUTE_KILL',
  'PROTECT',
  'HEAL',
  'INSPECT_ROLE',
  'INSPECT_CAMP',
  'LINK_PLAYERS',
  'CONVERT_CAMP',
  'BLOCK_ABILITY',
  'MODIFY_VOTE_WEIGHT',
  'CUSTOM_NARRATIVE',
];

export function RoleBuilderForm({
  isSuperAdminMode = false,
  editingRole = null,
  onSaved,
  onCancel,
}: RoleBuilderFormProps) {
  const supabase = createClient();

  const [name, setName] = useState(editingRole?.name ?? '');
  const [packName, setPackName] = useState(editingRole?.pack_name ?? (isSuperAdminMode ? 'Base' : 'Custom'));
  const [camp, setCamp] = useState(editingRole?.camp ?? 'Village');
  const [customCampName, setCustomCampName] = useState(editingRole?.custom_camp_name ?? '');
  const [wakeFrequency, setWakeFrequency] = useState<WakeFrequency>(editingRole?.wake_frequency ?? 'every_night');
  const [wakePriority, setWakePriority] = useState<number>(editingRole?.wake_priority ?? 50);
  const [publicDescription, setPublicDescription] = useState(editingRole?.public_description ?? '');
  const [mjGuide, setMjGuide] = useState(editingRole?.mj_guide ?? '');

  const [abilities, setAbilities] = useState<RoleAbility[]>(editingRole?.abilities ?? []);
  const [passiveTriggers, setPassiveTriggers] = useState<PassiveTrigger[]>(editingRole?.passive_triggers ?? []);
  const [saving, setSaving] = useState(false);

  function addAbility() {
    setAbilities([
      ...abilities,
      { type: 'INSPECT_ROLE', target_count: 1, allow_self: false, max_uses_per_game: null },
    ]);
  }

  function updateAbility(index: number, patch: Partial<RoleAbility>) {
    setAbilities((prev) => prev.map((ab, i) => (i === index ? { ...ab, ...patch } : ab)));
  }

  function removeAbility(index: number) {
    setAbilities((prev) => prev.filter((_, i) => i !== index));
  }

  function addTrigger() {
    setPassiveTriggers([...passiveTriggers, { event: 'ON_ANY_DEATH', action: 'CUSTOM_REACTION' }]);
  }

  function updateTrigger(index: number, patch: Partial<PassiveTrigger>) {
    setPassiveTriggers((prev) => prev.map((tr, i) => (i === index ? { ...tr, ...patch } : tr)));
  }

  function removeTrigger(index: number) {
    setPassiveTriggers((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !publicDescription.trim()) return;
    setSaving(true);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const slug = name
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-');

      const finalCamp = camp === 'Custom' && customCampName.trim() ? customCampName.trim() : camp;

      // Versioning : si on édite un rôle officiel existant en Admin, on crée la version v+1 et on archive l'ancienne
      if (editingRole && isSuperAdminMode) {
        await supabase.from('roles_catalog').update({ is_archived: true }).eq('id', editingRole.id);
      }

      const payload = {
        parent_role_id: editingRole ? editingRole.id : null,
        version: editingRole ? editingRole.version + 1 : 1,
        is_official: isSuperAdminMode,
        is_archived: false,
        creator_id: user?.id ?? null,
        pack_name: packName.trim() || 'Custom',
        name: name.trim(),
        slug,
        camp: finalCamp,
        custom_camp_name: camp === 'Custom' ? customCampName.trim() : null,
        public_description: publicDescription.trim(),
        mj_guide: mjGuide.trim() || 'Aucune consigne spécifique.',
        wake_frequency: wakeFrequency,
        wake_priority: Number(wakePriority),
        abilities,
        passive_triggers: passiveTriggers,
      };

      const { data: savedRole, error } = await supabase
        .from('roles_catalog')
        .insert(payload)
        .select('*')
        .single();

      if (error) throw error;
      onSaved(savedRole as RoleCatalogItem);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du rôle.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="bg-[#18181B] border border-[#27272A] rounded-2xl p-6 space-y-5">
      <div className="flex items-center justify-between border-b border-[#27272A] pb-3">
        <h3 className="text-base font-bold flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-amber-400" />
          {editingRole
            ? `Éditer ${editingRole.name} (Créera v${editingRole.version + 1})`
            : 'Constructeur de Rôle No-Code'}
        </h3>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            Fermer
          </button>
        )}
      </div>

      {/* Métadonnées & Alignement */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Nom du Rôle *</label>
          <input
            type="text"
            required
            placeholder="Ex: Nécromancien"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
          />
        </div>

        <div>
          <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Pack / Extension</label>
          <input
            type="text"
            placeholder="Base, Nouvelle Lune, Custom..."
            value={packName}
            onChange={(e) => setPackName(e.target.value)}
            className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
          />
        </div>

        <div>
          <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Camp Initial</label>
          <select
            value={camp}
            onChange={(e) => setCamp(e.target.value)}
            className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
          >
            <option value="Village">Village</option>
            <option value="Loups-Garous">Loups-Garous</option>
            <option value="Solitaire">Solitaire</option>
            <option value="Custom">Camp Personnalisé...</option>
          </select>
        </div>

        {camp === 'Custom' ? (
          <div>
            <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Nom du Camp Custom *</label>
            <input
              type="text"
              required
              placeholder="Ex: Secte de l'Ombre"
              value={customCampName}
              onChange={(e) => setCustomCampName(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
            />
          </div>
        ) : (
          <div>
            <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Priorité d’Appel (0-999)</label>
            <input
              type="number"
              min={0}
              max={999}
              value={wakePriority}
              onChange={(e) => setWakePriority(Number(e.target.value))}
              className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm font-mono"
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Fréquence de Réveil</label>
          <select
            value={wakeFrequency}
            onChange={(e) => setWakeFrequency(e.target.value as WakeFrequency)}
            className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
          >
            <option value="every_night">Chaque nuit (every_night)</option>
            <option value="first_night">Première nuit uniquement (first_night)</option>
            <option value="even_nights">Nuits paires (even_nights)</option>
            <option value="odd_nights">Nuits impaires (odd_nights)</option>
            <option value="passive">Passif / Aucun réveil (passive)</option>
            <option value="on_death">À sa mort uniquement (on_death)</option>
          </select>
        </div>

        {camp === 'Custom' && (
          <div>
            <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Priorité d’Appel (0-999)</label>
            <input
              type="number"
              min={0}
              max={999}
              value={wakePriority}
              onChange={(e) => setWakePriority(Number(e.target.value))}
              className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm font-mono"
            />
          </div>
        )}
      </div>

      {/* Descriptions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Description Publique (Carte Joueur) *</label>
          <textarea
            rows={3}
            required
            placeholder="Texte officiel lu aux joueurs..."
            value={publicDescription}
            onChange={(e) => setPublicDescription(e.target.value)}
            className="w-full p-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
          />
        </div>
        <div>
          <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Guide Terrain MJ (Privé)</label>
          <textarea
            rows={3}
            placeholder="Consignes d'arbitrage pour les Maîtres du Jeu..."
            value={mjGuide}
            onChange={(e) => setMjGuide(e.target.value)}
            className="w-full p-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
          />
        </div>
      </div>

      {/* Briques de Pouvoirs Actifs */}
      <div className="space-y-2 pt-2 border-t border-[#27272A]">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase text-[#A1A1AA]">
            Briques de Pouvoirs Actifs ({abilities.length})
          </span>
          <button
            type="button"
            onClick={addAbility}
            className="px-3 py-1.5 rounded-lg bg-[#27272A] hover:bg-zinc-700 text-xs flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Ajouter un Pouvoir
          </button>
        </div>

        {abilities.map((ab, idx) => (
          <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-3 rounded-xl bg-[#09090B] border border-[#27272A]">
            <select
              value={ab.type}
              onChange={(e) => updateAbility(idx, { type: e.target.value as RoleAbility['type'] })}
              className="h-10 px-2.5 rounded-lg bg-[#18181B] border border-[#27272A] text-xs font-mono"
            >
              {ABILITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <input
              type="number"
              min={0}
              max={10}
              placeholder="Nb cibles"
              value={ab.target_count}
              onChange={(e) => updateAbility(idx, { target_count: Number(e.target.value) })}
              className="h-10 px-2.5 rounded-lg bg-[#18181B] border border-[#27272A] text-xs"
            />

            <input
              type="number"
              min={1}
              placeholder="Charges / partie (vide = illimité)"
              value={ab.max_uses_per_game ?? ''}
              onChange={(e) =>
                updateAbility(idx, {
                  max_uses_per_game: e.target.value === '' ? null : Number(e.target.value),
                })
              }
              className="h-10 px-2.5 rounded-lg bg-[#18181B] border border-[#27272A] text-xs"
            />

            <button
              type="button"
              onClick={() => removeAbility(idx)}
              className="h-10 px-3 rounded-lg bg-rose-950/50 text-rose-400 hover:bg-rose-900/50 text-xs flex items-center justify-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Retirer
            </button>
          </div>
        ))}
      </div>

      {/* Déclencheurs Passifs (SI -> ALORS) */}
      <div className="space-y-2 pt-2 border-t border-[#27272A]">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase text-[#A1A1AA]">
            Réactions Automatiques SI -&gt; ALORS ({passiveTriggers.length})
          </span>
          <button
            type="button"
            onClick={addTrigger}
            className="px-3 py-1.5 rounded-lg bg-[#27272A] hover:bg-zinc-700 text-xs flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Ajouter un Trigger
          </button>
        </div>

        {passiveTriggers.map((tr, idx) => (
          <div key={idx} className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-xl bg-[#09090B] border border-[#27272A]">
            <select
              value={tr.event}
              onChange={(e) => updateTrigger(idx, { event: e.target.value })}
              className="h-10 px-2.5 rounded-lg bg-[#18181B] border border-[#27272A] text-xs font-mono"
            >
              <option value="ON_ANY_DEATH">ON_ANY_DEATH</option>
              <option value="ON_DEATH_BY_WOLVES">ON_DEATH_BY_WOLVES</option>
              <option value="ON_DEATH_BY_VOTE">ON_DEATH_BY_VOTE</option>
              <option value="ON_VOTE_TIE">ON_VOTE_TIE</option>
            </select>

            <input
              type="text"
              placeholder="Action (ex: TRIGGER_HUNTER_SHOT)"
              value={tr.action}
              onChange={(e) => updateTrigger(idx, { action: e.target.value })}
              className="h-10 px-2.5 rounded-lg bg-[#18181B] border border-[#27272A] text-xs font-mono"
            />

            <button
              type="button"
              onClick={() => removeTrigger(idx)}
              className="h-10 px-3 rounded-lg bg-rose-950/50 text-rose-400 hover:bg-rose-900/50 text-xs flex items-center justify-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Retirer
            </button>
          </div>
        ))}
      </div>

      <button
        type="submit"
        disabled={saving}
        className="btn-tactical w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
      >
        <Save className="w-4 h-4" />
        {saving ? 'Enregistrement...' : 'Enregistrer le Rôle dans le Catalogue'}
      </button>
    </form>
  );
}