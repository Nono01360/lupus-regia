'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { RoleBuilderForm } from '@/components/roles/RoleBuilderForm';
import type { MaintenanceMode, RoleCatalogItem } from '@/types/database';
import {
  Shield,
  Activity,
  BookOpen,
  Wrench,
  LifeBuoy,
  FileText,
  ArrowLeft,
  Megaphone,
  Edit3,
  Archive,
  CheckCircle,
  Users,
  Gamepad2,
} from 'lucide-react';

interface PlatformConfigRecord {
  id: number;
  maintenance_mode: MaintenanceMode;
  maintenance_title: string;
  maintenance_message: string | null;
  broadcast_active: boolean;
  broadcast_level: 'info' | 'warning' | 'critical';
  broadcast_message: string | null;
  feature_flags: Record<string, boolean>;
}

interface SupportTicketRecord {
  id: string;
  ticket_number: number;
  severity: string;
  category: string;
  subject: string;
  description: string;
  status: string;
  diagnostic_context?: Record<string, unknown> | null;
  created_at: string;
}

interface AuditLogRecord {
  id: string;
  action: string;
  target_resource: string;
  target_id: string | null;
  created_at: string;
}

export default function SuperAdminPage() {
  const router = useRouter();
  const supabase = createClient();

  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [adminUserId, setAdminUserId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'telemetry' | 'users' | 'games' | 'roles' | 'system' | 'support' | 'audit'>('telemetry');
  const [allUsers, setAllUsers] = useState<{ id: string; email: string; username: string; platform_role: string; is_suspended: boolean }[]>([]);
  const [allGames, setAllGames] = useState<{ id: string; title: string; join_code: string; mj_pin: string; status: string; turn_number: number }[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ticketMessages, setTicketMessages] = useState<{ id: string; sender_name: string; is_admin_reply: boolean; content: string; created_at: string }[]>([]);
  const [adminReplyText, setAdminReplyText] = useState('');

  // Télémétrie Live
  const [stats, setStats] = useState({
    activeGames: 0,
    totalPlayers: 0,
    onlineGms: 0,
    officialRoles: 0,
  });

  // Catalogue Rôles
  const [roles, setRoles] = useState<RoleCatalogItem[]>([]);
  const [editingRole, setEditingRole] = useState<RoleCatalogItem | null>(null);
  const [showRoleForm, setShowRoleForm] = useState(false);

  // Config Système & Broadcast
  const [config, setConfig] = useState<PlatformConfigRecord | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  // Tickets & Audit Logs
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  
  const loadAdminData = useCallback(async () => {
    const [
      { count: activeGamesCount },
      { count: playersCount },
      { count: onlineGmsCount },
      { data: rolesData },
      { data: configData },
      { data: ticketsData },
      { data: logsData },
    ] = await Promise.all([
      supabase.from('games').select('*', { count: 'exact', head: true }).neq('status', 'finished'),
      supabase.from('players').select('*', { count: 'exact', head: true }),
      supabase.from('game_gms').select('*', { count: 'exact', head: true }).eq('is_online', true),
      supabase.from('roles_catalog').select('*').eq('is_archived', false).order('wake_priority', { ascending: true }),
      supabase.from('platform_config').select('*').eq('id', 1).single(),
      supabase.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(30),
      supabase.from('admin_audit_logs').select('*').order('created_at', { ascending: false }).limit(50),
    ]);

    setStats({
      activeGames: activeGamesCount ?? 0,
      totalPlayers: playersCount ?? 0,
      onlineGms: onlineGmsCount ?? 0,
      officialRoles: (rolesData ?? []).filter((r) => r.is_official).length,
    });

    if (rolesData) setRoles(rolesData as RoleCatalogItem[]);
    if (configData) setConfig(configData as PlatformConfigRecord);
    if (ticketsData) setTickets(ticketsData as SupportTicketRecord[]);
    if (logsData) setAuditLogs(logsData as AuditLogRecord[]);

    const [{ data: usersData }, { data: gamesData }] = await Promise.all([
      supabase.from('profiles').select('id, email, username, platform_role, is_suspended').order('created_at', { ascending: false }),
      supabase.from('games').select('id, title, join_code, mj_pin, status, turn_number').order('created_at', { ascending: false }),
    ]);
    if (usersData) setAllUsers(usersData);
    if (gamesData) setAllGames(gamesData);

  }, [supabase]);

  useEffect(() => {
    const channel = supabase
      .channel('admin_support_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'support_tickets' },
        () => {
          loadAdminData();
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'support_messages' },
        (payload) => {
          const newMsg = payload.new as {
            id: string;
            ticket_id: string;
            sender_name: string;
            is_admin_reply: boolean;
            content: string;
            created_at: string;
          };

          // Mettre à jour le fil ouvert si le message concerne le ticket sélectionné
          if (selectedTicketId && newMsg.ticket_id === selectedTicketId) {
            setTicketMessages((prev) =>
              prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]
            );
          }
          // Rafraîchir la liste des tickets (badge ouvert / ordre)
          loadAdminData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, selectedTicketId, loadAdminData]);

  useEffect(() => {
    async function checkAdminAccess() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push('/');
        return;
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('platform_role, is_suspended')
        .eq('id', user.id)
        .single();

      if (!profile || profile.is_suspended || !['super_admin', 'support_agent'].includes(profile.platform_role)) {
        setAuthorized(false);
        return;
      }

      setAdminUserId(user.id);
      setAuthorized(true);
      await loadAdminData();
    }

    checkAdminAccess();
  }, [loadAdminData, router, supabase]);

  async function logAdminAction(action: string, targetResource: string, targetId?: string) {
    if (!adminUserId) return;
    await supabase.from('admin_audit_logs').insert({
      admin_id: adminUserId,
      action,
      target_resource: targetResource,
      target_id: targetId ?? null,
    });
  }

  async function handleSavePlatformConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!config) return;
    setSavingConfig(true);

    try {
      const { error } = await supabase
        .from('platform_config')
        .update({
          maintenance_mode: config.maintenance_mode,
          maintenance_title: config.maintenance_title,
          maintenance_message: config.maintenance_message,
          broadcast_active: config.broadcast_active,
          broadcast_level: config.broadcast_level,
          broadcast_message: config.broadcast_message,
          feature_flags: config.feature_flags,
          updated_by: adminUserId,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);

      if (error) throw error;
      await logAdminAction(`UPDATE_PLATFORM_CONFIG (${config.maintenance_mode})`, 'platform_config', '1');
      await loadAdminData();
      alert('Configuration système enregistrée et diffusée.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleArchiveRole(role: RoleCatalogItem) {
    if (!confirm(`Archiver le rôle officiel "${role.name}" ?`)) return;
    await supabase.from('roles_catalog').update({ is_archived: true }).eq('id', role.id);
    await logAdminAction(`ARCHIVE_ROLE_${role.slug}`, 'roles_catalog', role.id);
    await loadAdminData();
  }

  async function handleUpdateUserRole(targetUserId: string, newRole: string) {
    await supabase.from('profiles').update({ platform_role: newRole }).eq('id', targetUserId);
    await logAdminAction(`SET_USER_ROLE_${newRole}`, 'profiles', targetUserId);
    await loadAdminData();
  }

  async function handleToggleSuspendUser(targetUserId: string, currentSuspended: boolean) {
    await supabase.from('profiles').update({ is_suspended: !currentSuspended }).eq('id', targetUserId);
    await logAdminAction(!currentSuspended ? 'SUSPEND_USER' : 'UNSUSPEND_USER', 'profiles', targetUserId);
    await loadAdminData();
  }

  async function handleDeleteGameAdmin(targetGameId: string) {
    if (!confirm('Supprimer définitivement cette partie et tous ses joueurs ?')) return;
    await supabase.from('games').delete().eq('id', targetGameId);
    await logAdminAction('DELETE_GAME_FORCE', 'games', targetGameId);
    await loadAdminData();
  }

  async function handleResolveTicket(ticketId: string) {
    await supabase.from('support_tickets').update({ status: 'resolved' }).eq('id', ticketId);
    await logAdminAction('RESOLVE_TICKET', 'support_tickets', ticketId);
    await loadAdminData();
  }

  async function handleOpenTicketThread(ticketId: string) {
    setSelectedTicketId(ticketId);
    const { data } = await supabase
      .from('support_messages')
      .select('*')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true });
    if (data) setTicketMessages(data);
  }

  async function handleSendAdminReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTicketId || !adminReplyText.trim()) return;

    const content = adminReplyText.trim();
    setAdminReplyText('');

    await supabase.from('support_messages').insert({
      ticket_id: selectedTicketId,
      sender_id: adminUserId,
      sender_name: 'Nolann Admin',
      is_admin_reply: true,
      content,
    });

    await logAdminAction('REPLY_SUPPORT_TICKET', 'support_tickets', selectedTicketId);
    await handleOpenTicketThread(selectedTicketId);
  }

  if (authorized === null) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-sm text-[#A1A1AA]">
        Vérification des privilèges Super-Admin...
      </div>
    );
  }

  if (authorized === false) {
    return (
      <div className="min-h-screen bg-[#09090B] text-white flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Shield className="w-12 h-12 text-rose-500" />
        <h1 className="text-xl font-bold">Accès Refusé — Zone Super-Admin</h1>
        <p className="text-sm text-[#A1A1AA] max-w-md">
          Votre compte ne possède pas le rôle <code>super_admin</code> dans la table <code>profiles</code>.
        </p>
        <button
          onClick={() => router.push('/dashboard')}
          className="btn-tactical px-5 rounded-xl bg-[#27272A] text-sm cursor-pointer"
        >
          Retour au Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header Super-Admin */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#27272A]">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push('/dashboard')}
              className="p-2.5 rounded-xl bg-[#18181B] border border-[#27272A] hover:bg-zinc-800 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-xl font-bold flex items-center gap-2 text-amber-300">
                <Shield className="w-5 h-5" />
                LUPUS REGIA — Cockpit Super-Admin
              </h1>
              <p className="text-xs text-[#A1A1AA]">Administration globale, Catalogue Maître & Télémétrie</p>
            </div>
          </div>
        </header>

        {/* Navigation Super-Admin (7 onglets) */}
        <nav className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 bg-[#18181B] p-1.5 rounded-2xl border border-[#27272A]">
          <button
            type="button"
            onClick={() => setActiveTab('telemetry')}
            className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'telemetry' ? 'bg-amber-500 text-black' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <Activity className="w-4 h-4" /> Télémétrie
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'users' ? 'bg-amber-500 text-black' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <Users className="w-4 h-4" /> Utilisateurs ({allUsers.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('games')}
            className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'games' ? 'bg-amber-500 text-black' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <Gamepad2 className="w-4 h-4" /> Parties ({allGames.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('roles')}
            className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'roles' ? 'bg-amber-500 text-black' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <BookOpen className="w-4 h-4" /> Catalogue ({roles.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('system')}
            className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'system' ? 'bg-amber-500 text-black' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <Wrench className="w-4 h-4" /> Système
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('support')}
            className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'support' ? 'bg-amber-500 text-black' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <LifeBuoy className="w-4 h-4" /> Tickets ({tickets.filter((t) => t.status === 'open').length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`btn-tactical rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'audit' ? 'bg-amber-500 text-black' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <FileText className="w-4 h-4" /> Audit Logs
          </button>
        </nav>

        {/* ONGLET 1 : TÉLÉMÉTRIE LIVE */}
        {activeTab === 'telemetry' && (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-5">
              <p className="text-xs uppercase text-[#A1A1AA]">Sessions Actives</p>
              <p className="text-3xl font-bold font-mono text-rose-400 mt-1">{stats.activeGames}</p>
            </div>
            <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-5">
              <p className="text-xs uppercase text-[#A1A1AA]">Joueurs Enregistrés</p>
              <p className="text-3xl font-bold font-mono text-white mt-1">{stats.totalPlayers}</p>
            </div>
            <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-5">
              <p className="text-xs uppercase text-[#A1A1AA]">MJ Connectés Live</p>
              <p className="text-3xl font-bold font-mono text-emerald-400 mt-1">{stats.onlineGms}</p>
            </div>
            <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-5">
              <p className="text-xs uppercase text-[#A1A1AA]">Rôles Officiels Actifs</p>
              <p className="text-3xl font-bold font-mono text-amber-300 mt-1">{stats.officialRoles}</p>
            </div>
          </section>
        )}

        {/* ONGLET 2 : CATALOGUE MAÎTRE DES RÔLES & RULE BUILDER */}
        {activeTab === 'roles' && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Catalogue Maître des Rôles Officiels</h2>
              <button
                onClick={() => {
                  setEditingRole(null);
                  setShowRoleForm(!showRoleForm);
                }}
                className="btn-tactical px-4 rounded-xl bg-amber-500 text-black font-semibold text-xs cursor-pointer"
              >
                {showRoleForm ? 'Masquer l’éditeur' : '+ Créer un Rôle Officiel'}
              </button>
            </div>

            {showRoleForm && (
              <RoleBuilderForm
                isSuperAdminMode={true}
                editingRole={editingRole}
                onSaved={async (saved) => {
                  await logAdminAction(`UPSERT_OFFICIAL_ROLE_${saved.slug}_v${saved.version}`, 'roles_catalog', saved.id);
                  setShowRoleForm(false);
                  setEditingRole(null);
                  await loadAdminData();
                }}
                onCancel={() => {
                  setShowRoleForm(false);
                  setEditingRole(null);
                }}
              />
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {roles.map((r) => (
                <div
                  key={r.id}
                  className="bg-[#18181B] border border-[#27272A] rounded-2xl p-4 flex items-start justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-[#A1A1AA]">#{r.wake_priority}</span>
                      <h3 className="font-semibold text-sm">{r.name}</h3>
                      <span className="px-2 py-0.5 rounded bg-zinc-800 text-[11px] font-mono text-amber-300">
                        v{r.version}
                      </span>
                    </div>
                    <p className="text-xs text-[#A1A1AA] mt-0.5">
                      Pack : {r.pack_name} • Camp : {r.camp} • Réveil : {r.wake_frequency}
                    </p>
                    <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2">{r.public_description}</p>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <button
                      onClick={() => {
                        setEditingRole(r);
                        setShowRoleForm(true);
                      }}
                      className="p-2 rounded-lg bg-[#27272A] hover:bg-zinc-700 text-amber-300 cursor-pointer"
                      title="Éditer (Nouvelle version)"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleArchiveRole(r)}
                      className="p-2 rounded-lg bg-[#27272A] hover:bg-rose-950 text-rose-400 cursor-pointer"
                      title="Archiver"
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ONGLET 3 : MAINTENANCE, BROADCAST & FEATURE FLAGS */}
        {activeTab === 'system' && config && (
          <form onSubmit={handleSavePlatformConfig} className="bg-[#18181B] border border-[#27272A] rounded-2xl p-6 space-y-5">
            <h2 className="text-base font-bold flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-rose-500" />
              Contrôle Plateforme, Maintenance & Broadcast Temps Réel
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Mode Maintenance</label>
                <select
                  value={config.maintenance_mode}
                  onChange={(e) => setConfig({ ...config, maintenance_mode: e.target.value as MaintenanceMode })}
                  className="w-full h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
                >
                  <option value="normal">Normal (Tout actif)</option>
                  <option value="soft">Soft (Bloque création de nouvelles parties)</option>
                  <option value="hard">Hard (Verrouillage total plateforme)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Niveau Alerte Broadcast</label>
                <select
                  value={config.broadcast_level}
                  onChange={(e) =>
                    setConfig({ ...config, broadcast_level: e.target.value as 'info' | 'warning' | 'critical' })
                  }
                  className="w-full h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
                >
                  <option value="info">Info (Bleu/Émeraude)</option>
                  <option value="warning">Warning (Ambre)</option>
                  <option value="critical">Critical (Rouge)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="broadcastActive"
                checked={config.broadcast_active}
                onChange={(e) => setConfig({ ...config, broadcast_active: e.target.checked })}
                className="w-4 h-4 accent-rose-600"
              />
              <label htmlFor="broadcastActive" className="text-sm font-medium cursor-pointer">
                Activer la bannière Broadcast en direct sur tous les terminaux
              </label>
            </div>

            <div>
              <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Message Broadcast</label>
              <input
                type="text"
                placeholder="Ex: Mise à jour serveur prévue à 03h00..."
                value={config.broadcast_message ?? ''}
                onChange={(e) => setConfig({ ...config, broadcast_message: e.target.value })}
                className="w-full h-12 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
              />
            </div>

            {/* Feature Flags */}
            <div className="pt-3 border-t border-[#27272A] space-y-2">
              <span className="text-xs font-semibold uppercase text-[#A1A1AA]">Feature Flags Actifs</span>
              <div className="flex flex-wrap gap-4">
                {Object.entries(config.feature_flags ?? {}).map(([flagKey, enabled]) => (
                  <label key={flagKey} className="flex items-center gap-2 text-xs font-mono cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(enabled)}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          feature_flags: { ...config.feature_flags, [flagKey]: e.target.checked },
                        })
                      }
                      className="w-4 h-4 accent-amber-500"
                    />
                    {flagKey}
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingConfig}
              className="btn-tactical w-full rounded-xl bg-rose-600 hover:bg-rose-500 font-semibold text-sm text-white cursor-pointer"
            >
              {savingConfig ? 'Diffusion...' : 'Enregistrer la Configuration Globale'}
            </button>
          </form>
        )}

        {/* ONGLET 4 : TICKETS SUPPORT */}
        {activeTab === 'support' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Liste des tickets à gauche */}
            <div className="lg:col-span-5 space-y-2.5">
              {tickets.length === 0 ? (
                <div className="bg-[#18181B] border border-[#27272A] rounded-2xl p-8 text-center text-xs text-[#A1A1AA]">
                  Aucun ticket support enregistré.
                </div>
              ) : (
                tickets.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => handleOpenTicketThread(t.id)}
                    className={`bg-[#18181B] border rounded-2xl p-4 cursor-pointer transition space-y-1.5 ${
                      selectedTicketId === t.id ? 'border-amber-500' : 'border-[#27272A] hover:border-amber-400'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-amber-500">
                        #{t.ticket_number} • [{t.severity.toUpperCase()}]
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] ${
                          t.status === 'resolved'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-rose-500/15 text-rose-500'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>
                    <h3 className="font-bold text-sm">{t.subject}</h3>
                    <p className="text-xs text-[#A1A1AA] line-clamp-2">{t.description}</p>
                  </div>
                ))
              )}
            </div>

            {/* Fil de discussion temps réel à droite */}
            <div className="lg:col-span-7 bg-[#18181B] border border-[#27272A] rounded-2xl p-5 flex flex-col justify-between min-h-[380px]">
              {!selectedTicketId ? (
                <div className="flex-1 flex items-center justify-center text-xs text-[#A1A1AA]">
                  Cliquez sur un ticket à gauche pour lire l’échange et répondre à l’utilisateur.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between border-b border-[#27272A] pb-3 mb-3">
                    <h3 className="font-bold text-sm">
                      Discussion Ticket #{tickets.find((t) => t.id === selectedTicketId)?.ticket_number}
                    </h3>
                    {tickets.find((t) => t.id === selectedTicketId)?.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => handleResolveTicket(selectedTicketId)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle className="w-3.5 h-3.5" /> Marquer Résolu
                      </button>
                    )}
                  </div>

                  {/* Encart Données de Diagnostic Technique */}
                  {(() => {
                    const currentTicket = tickets.find((t) => t.id === selectedTicketId);
                    const diag = currentTicket?.diagnostic_context;
                    if (!diag || Object.keys(diag).length === 0) return null;

                    return (
                      <div className="p-3 rounded-xl bg-[#09090B] border border-[#27272A] mb-3 text-[11px] font-mono space-y-1">
                        <p className="font-bold uppercase text-amber-500">Télémétrie & Diagnostic Client :</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[#A1A1AA]">
                          {Object.entries(diag).map(([key, val]) => (
                            <p key={key} className="truncate" title={String(val)}>
                              <span className="font-semibold text-white">{key} :</span> {String(val)}
                            </p>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex-1 overflow-y-auto space-y-2.5 p-3 rounded-xl bg-[#09090B] border border-[#27272A] max-h-72 mb-3">
                    {ticketMessages.length === 0 ? (
                      <p className="text-xs text-[#A1A1AA]">
                        {tickets.find((t) => t.id === selectedTicketId)?.description}
                      </p>
                    ) : (
                      ticketMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`p-3 rounded-xl text-xs max-w-[85%] space-y-1 ${
                            msg.is_admin_reply
                              ? 'bg-amber-500/20 border border-amber-500/40 ml-auto'
                              : 'bg-[#18181B] border border-[#27272A] mr-auto'
                          }`}
                        >
                          <p className="font-bold text-[11px] opacity-80">
                            {msg.sender_name} •{' '}
                            {new Date(msg.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                          </p>
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleSendAdminReply} className="flex gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Répondre au demandeur en direct..."
                      value={adminReplyText}
                      onChange={(e) => setAdminReplyText(e.target.value)}
                      className="flex-1 h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
                    />
                    <button
                      type="submit"
                      className="h-11 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs cursor-pointer"
                    >
                      Répondre
                    </button>
                  </form>
                </>
              )}
            </div>
          </section>
        )}

        {/* ONGLET 5 : AUDIT LOGS */}
        {activeTab === 'audit' && (
          <section className="bg-[#18181B] border border-[#27272A] rounded-2xl p-4 space-y-2">
            {auditLogs.map((log) => (
              <div key={log.id} className="text-xs font-mono py-2 border-b border-[#27272A] last:border-0 flex justify-between">
                <span className="text-amber-300">{log.action}</span>
                <span className="text-[#A1A1AA]">{new Date(log.created_at).toLocaleString('fr-FR')}</span>
              </div>
            ))}
          </section>
        )}

        {/* ONGLET UTILISATEURS */}
        {activeTab === 'users' && (
          <section className="space-y-3">
            {allUsers.map((u) => (
              <div key={u.id} className="bg-[#18181B] border border-[#27272A] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-sm">{u.username} <span className="text-xs font-normal text-[#A1A1AA]">({u.email})</span></p>
                  <p className="text-xs font-mono text-amber-500">Rôle : {u.platform_role} {u.is_suspended ? '• SUSPENDU' : ''}</p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={u.platform_role}
                    onChange={(e) => handleUpdateUserRole(u.id, e.target.value)}
                    className="h-10 px-2.5 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
                  >
                    <option value="user">Organisateur (user)</option>
                    <option value="support_agent">Agent Support</option>
                    <option value="super_admin">Super-Admin</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => handleToggleSuspendUser(u.id, u.is_suspended)}
                    className={`h-10 px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                      u.is_suspended ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                    }`}
                  >
                    {u.is_suspended ? 'Réactiver' : 'Suspendre'}
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        {/* ONGLET TOUTES LES PARTIES */}
        {activeTab === 'games' && (
          <section className="space-y-3">
            {allGames.map((g) => (
              <div key={g.id} className="bg-[#18181B] border border-[#27272A] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-sm">{g.title}</p>
                  <p className="text-xs font-mono text-[#A1A1AA]">
                    Code : {g.join_code} • PIN : {g.mj_pin} • Phase : {g.status} (Tour {g.turn_number})
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => router.push(`/game/${g.id}`)}
                    className="h-10 px-3 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Entrer en Régie
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteGameAdmin(g.id)}
                    className="h-10 px-3 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Supprimer
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}