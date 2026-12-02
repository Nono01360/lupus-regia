'use client';

import { useEffect, useState, Suspense } from 'react';
import { CompositionBuilderModal } from '@/components/game/CompositionBuilderModal';
import { useRouter, useParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { compressImageToWebP } from '@/lib/utils/image-compressor';
import type { GameRecord, PlayerRecord, RoleCatalogItem } from '@/types/database';
import {
  ArrowLeft,
  Camera,
  Upload,
  UserPlus,
  Shuffle,
  Trash2,
  Play,
  FileSpreadsheet,
  MapPin,
  BadgeCheck,
} from 'lucide-react';

function GameSetupContent() {
  const params = useParams<{ gameId: string }>();
  const gameId = params.gameId;
  const router = useRouter();
  const supabase = createClient();
  const [isCompoModalOpen, setIsCompoModalOpen] = useState(false);

  const [game, setGame] = useState<GameRecord | null>(null);
  const [players, setPlayers] = useState<PlayerRecord[]>([]);
  const [roles, setRoles] = useState<RoleCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Formulaire ajout joueur terrain
  const [badgeNumber, setBadgeNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [pseudoRp, setPseudoRp] = useState('');
  const [zone, setZone] = useState('');
  const [costumeNotes, setCostumeNotes] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [savingPlayer, setSavingPlayer] = useState(false);

  // Import CSV
  const [csvText, setCsvText] = useState('');
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);

  useEffect(() => {
    async function fetchSetupData() {
      const [{ data: gameData }, { data: playersData }, { data: rolesData }] = await Promise.all([
        supabase.from('games').select('*').eq('id', gameId).single(),
        supabase.from('players').select('*').eq('game_id', gameId).order('created_at', { ascending: true }),
        supabase.from('roles_catalog').select('*').eq('is_archived', false).order('wake_priority', { ascending: true }),
      ]);

      if (gameData) setGame(gameData as GameRecord);
      if (playersData) setPlayers(playersData as PlayerRecord[]);
      if (rolesData) {
        setRoles(rolesData as RoleCatalogItem[]);
        const villager = rolesData.find((r) => r.slug === 'simple-villageois');
        if (villager) setSelectedRoleId(villager.id);
      }

      setLoading(false);
    }

    fetchSetupData();
  }, [gameId, supabase]);

  async function handleAddPlayer(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim()) return;
    setSavingPlayer(true);

    try {
      let uploadedPhotoUrl: string | null = null;

      // Compression WebP côté client (~35 Ko) et upload dans Supabase Storage
      if (photoFile) {
        const webpBlob = await compressImageToWebP(photoFile, 400, 0.78);
        const filePath = `${gameId}/${crypto.randomUUID()}.webp`;

        const { error: uploadError } = await supabase.storage
          .from('player-photos')
          .upload(filePath, webpBlob, { contentType: 'image/webp', upsert: true });

        if (!uploadError) {
          const { data: publicUrlData } = supabase.storage.from('player-photos').getPublicUrl(filePath);
          uploadedPhotoUrl = publicUrlData.publicUrl;
        }
      }

      const chosenRole = roles.find((r) => r.id === selectedRoleId);
      const initialCamp = chosenRole ? chosenRole.camp : 'Village';

      // Initialisation des charges de pouvoirs (ex: Sorcière = 1 vie, 1 mort)
      const initialCharges: Record<string, number> = {};
      if (chosenRole) {
        chosenRole.abilities.forEach((ab, idx) => {
          if (typeof ab.max_uses_per_game === 'number') {
            initialCharges[`${ab.type}_${idx}`] = ab.max_uses_per_game;
          }
        });
      }

      const { data: insertedPlayer, error } = await supabase
        .from('players')
        .insert({
          game_id: gameId,
          badge_number: badgeNumber.trim() || null,
          full_name: fullName.trim(),
          pseudo_rp: pseudoRp.trim() || null,
          zone: zone.trim() || null,
          costume_notes: costumeNotes.trim() || null,
          photo_url: uploadedPhotoUrl,
          role_id: chosenRole?.id ?? null,
          current_camp: initialCamp,
          remaining_charges: initialCharges,
        })
        .select('*')
        .single();

      if (error) throw error;

      setPlayers([...players, insertedPlayer as PlayerRecord]);
      setBadgeNumber('');
      setFullName('');
      setPseudoRp('');
      setCostumeNotes('');
      setPhotoFile(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de l’ajout du joueur.');
    } finally {
      setSavingPlayer(false);
    }
  }

  // Import CSV massif (Format : dossard;nom_complet;pseudo_rp;zone;costume)
  async function handleCsvImport() {
    if (!csvText.trim()) return;
    setImportingCsv(true);

    try {
      const defaultRole = roles.find((r) => r.slug === 'simple-villageois') ?? roles[0];
      const lines = csvText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

      const recordsToInsert = lines.map((line) => {
        const sep = line.includes(';') ? ';' : ',';
        const [badge, name, rp, playerZone, costume] = line.split(sep).map((cell) => cell?.trim() ?? '');
        return {
          game_id: gameId,
          badge_number: badge || null,
          full_name: name || 'Joueur Sans Nom',
          pseudo_rp: rp || null,
          zone: playerZone || null,
          costume_notes: costume || null,
          role_id: defaultRole?.id ?? null,
          current_camp: defaultRole?.camp ?? 'Village',
        };
      });

      const { data: inserted, error } = await supabase.from('players').insert(recordsToInsert).select('*');
      if (error) throw error;

      if (inserted) {
        setPlayers([...players, ...(inserted as PlayerRecord[])]);
      }
      setCsvText('');
      setShowCsvModal(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erreur lors de l’import CSV.');
    } finally {
      setImportingCsv(false);
    }
  }

  // Changement de rôle individuel à la volée
  async function handleRoleChange(playerId: string, newRoleId: string) {
    const role = roles.find((r) => r.id === newRoleId);
    if (!role) return;

    const initialCharges: Record<string, number> = {};
    role.abilities.forEach((ab, idx) => {
      if (typeof ab.max_uses_per_game === 'number') {
        initialCharges[`${ab.type}_${idx}`] = ab.max_uses_per_game;
      }
    });

    const { error } = await supabase
      .from('players')
      .update({
        role_id: role.id,
        current_camp: role.camp,
        remaining_charges: initialCharges,
      })
      .eq('id', playerId);

    if (!error) {
      setPlayers((prev) =>
        prev.map((p) =>
          p.id === playerId ? { ...p, role_id: role.id, current_camp: role.camp, remaining_charges: initialCharges } : p
        )
      );
    }
  }

  // Distribution aléatoire pondérée automatique (ex: ~25% Loups, rôles spéciaux clés + Villageois)
  async function handleAutoDistributeRoles() {
    if (players.length < 4) {
      alert('Il faut au moins 4 joueurs pour lancer une distribution automatique.');
      return;
    }

    const wolfRole = roles.find((r) => r.slug === 'loup-garou');
    const seerRole = roles.find((r) => r.slug === 'voyante');
    const witchRole = roles.find((r) => r.slug === 'sorciere');
    const hunterRole = roles.find((r) => r.slug === 'chasseur');
    const cupidRole = roles.find((r) => r.slug === 'cupidon');
    const villagerRole = roles.find((r) => r.slug === 'simple-villageois');

    if (!wolfRole || !villagerRole) return;

    const wolfCount = Math.max(1, Math.floor(players.length / 4));
    const deck: RoleCatalogItem[] = [];

    for (let i = 0; i < wolfCount; i++) deck.push(wolfRole);
    if (seerRole && deck.length < players.length) deck.push(seerRole);
    if (witchRole && deck.length < players.length) deck.push(witchRole);
    if (hunterRole && players.length >= 6 && deck.length < players.length) deck.push(hunterRole);
    if (cupidRole && players.length >= 8 && deck.length < players.length) deck.push(cupidRole);

    while (deck.length < players.length) {
      deck.push(villagerRole);
    }

    // Mélange Fisher-Yates
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    for (let i = 0; i < players.length; i++) {
      await handleRoleChange(players[i].id, deck[i].id);
    }
  }

  async function handleDeletePlayer(playerId: string) {
    const { error } = await supabase.from('players').delete().eq('id', playerId);
    if (!error) {
      setPlayers((prev) => prev.filter((p) => p.id !== playerId));
    }
  }

  async function handleLaunchGame() {
    await supabase.from('games').update({ status: 'night', turn_number: 1 }).eq('id', gameId);
    router.push(`/game/${gameId}`);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-sm text-[#A1A1AA]">
        Chargement de la préparation de session...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#27272A]">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push('/dashboard')}
              className="btn-tactical px-3 rounded-xl bg-[#18181B] border border-[#27272A] hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-xl font-bold">{game?.title} — Préparation (SETUP)</h1>
              <p className="text-xs text-[#A1A1AA]">
                Code : <span className="font-mono text-rose-400">{game?.join_code}</span> • PIN MJ :{' '}
                <span className="font-mono text-amber-300">{game?.mj_pin}</span> • {players.length} joueurs inscrits
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowCsvModal(!showCsvModal)}
              className="btn-tactical px-4 rounded-xl bg-[#18181B] border border-[#27272A] hover:bg-zinc-800 text-xs font-medium flex items-center gap-2 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              Import CSV
            </button>

            <button
            type="button"
            onClick={() => setIsCompoModalOpen(true)}
            className="btn-tactical px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs flex items-center gap-2 cursor-pointer"
            >
                <Shuffle className="w-4 h-4" />
                Composition & Tirage Auto
            </button>

            <button
              type="button"
              onClick={handleLaunchGame}
              className="btn-tactical px-5 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold text-white flex items-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4" />
              Lancer Nuit 1
            </button>
          </div>
        </header>

        {/* Panneau Import CSV */}
        {showCsvModal && (
          <div className="bg-[#18181B] border border-emerald-500/40 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-emerald-300">
              Import Massif CSV (1 joueur par ligne : Dossard ; Nom Complet ; Pseudo RP ; Zone ; Costume)
            </h3>
            <textarea
              rows={5}
              placeholder={`001;Jean Dupont;Aldric le Forgeron;Camp Nord;Tunique marron, cicatrice joue\n002;Claire Martin;Dame Yseult;Château;Robe velours bleu`}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full p-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs font-mono focus:outline-none focus:border-emerald-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCsvModal(false)}
                className="btn-tactical px-4 rounded-xl bg-[#27272A] text-xs cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={importingCsv}
                onClick={handleCsvImport}
                className="btn-tactical px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                {importingCsv ? 'Importation...' : 'Importer les lignes'}
              </button>
            </div>
          </div>
        )}

        {/* Formulaire Ajout Rapide Terrain + Photo WebP */}
        <section className="bg-[#18181B] border border-[#27272A] rounded-2xl p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#A1A1AA] mb-4 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-rose-500" />
            Ajouter un Joueur Terrain
          </h2>

          <form onSubmit={handleAddPlayer} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <input
              type="text"
              placeholder="N° Dossard"
              value={badgeNumber}
              onChange={(e) => setBadgeNumber(e.target.value)}
              className="h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm font-mono focus:outline-none focus:border-rose-500"
            />
            <input
              type="text"
              required
              placeholder="Nom & Prénom *"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-rose-500"
            />
            <input
              type="text"
              placeholder="Pseudo RP"
              value={pseudoRp}
              onChange={(e) => setPseudoRp(e.target.value)}
              className="h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-rose-500"
            />
            <input
              type="text"
              placeholder="Zone / Campement"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              className="h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-rose-500"
            />
            <select
              value={selectedRoleId}
              onChange={(e) => setSelectedRoleId(e.target.value)}
              className="h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-rose-500"
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.camp})
                </option>
              ))}
            </select>

            <label className="btn-tactical px-3 rounded-xl bg-[#09090B] border border-[#27272A] hover:border-rose-500 text-xs flex items-center justify-center gap-2 cursor-pointer">
              <Camera className="w-4 h-4 text-rose-400" />
              <span className="truncate">{photoFile ? photoFile.name : 'Photo Terrain'}</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>

            <input
              type="text"
              placeholder="Description costume / Signes distinctifs (ex: Cape rouge, chapeau cuir)"
              value={costumeNotes}
              onChange={(e) => setCostumeNotes(e.target.value)}
              className="sm:col-span-2 lg:col-span-4 h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm focus:outline-none focus:border-rose-500"
            />

            <button
              type="submit"
              disabled={savingPlayer}
              className="sm:col-span-2 btn-tactical rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-sm font-semibold text-white cursor-pointer"
            >
              {savingPlayer ? 'Compression & Ajout...' : 'Enregistrer le Joueur'}
            </button>
          </form>
        </section>

        {/* Liste des joueurs inscrits */}
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {players.map((player) => (
            <div
              key={player.id}
              className="bg-[#18181B] border border-[#27272A] rounded-2xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                {player.photo_url ? (
                  <img
                    src={player.photo_url}
                    alt={player.full_name}
                    className="w-14 h-14 rounded-xl object-cover border border-[#27272A] shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-[#09090B] border border-[#27272A] flex items-center justify-center text-xs font-mono text-[#A1A1AA] shrink-0">
                    #{player.badge_number || '—'}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-sm truncate">
                      {player.badge_number && <span className="text-rose-400 font-mono mr-1.5">#{player.badge_number}</span>}
                      {player.full_name}
                    </h3>
                    <button
                      onClick={() => handleDeletePlayer(player.id)}
                      className="text-zinc-500 hover:text-rose-400 p-1 cursor-pointer"
                      title="Supprimer le joueur"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {player.pseudo_rp && <p className="text-xs text-amber-300/90 truncate">« {player.pseudo_rp} »</p>}
                  {player.zone && (
                    <p className="text-xs text-[#A1A1AA] flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3" /> {player.zone}
                    </p>
                  )}
                  {player.costume_notes && (
                    <p className="text-xs text-zinc-400 mt-1 line-clamp-2">{player.costume_notes}</p>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-[#27272A] flex items-center gap-2">
                <BadgeCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <select
                  value={player.role_id ?? ''}
                  onChange={(e) => handleRoleChange(player.id, e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-[#09090B] border border-[#27272A] text-xs font-medium focus:outline-none focus:border-rose-500"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} — {r.camp}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
        </section>

        <CompositionBuilderModal
        isOpen={isCompoModalOpen}
        onClose={() => setIsCompoModalOpen(false)}
        gameId={gameId}
        players={players}
        roles={roles}
        onDistributionSuccess={async () => {
            const { data } = await supabase
            .from('players')
            .select('*')
            .eq('game_id', gameId)
            .order('created_at', { ascending: true });
            if (data) setPlayers(data as PlayerRecord[]);
        }}
        />

      </div>
    </div>
  );
}

export default function GameSetupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-sm text-[#A1A1AA]">
          Chargement de la préparation de session...
        </div>
      }
    >
      <GameSetupContent />
    </Suspense>
  );
}