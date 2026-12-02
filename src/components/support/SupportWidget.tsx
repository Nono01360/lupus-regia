'use client';

import { useEffect, useState, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { LifeBuoy, X, Send, MessageSquare, PlusCircle, ArrowLeft } from 'lucide-react';

interface TicketItem {
  id: string;
  ticket_number: number;
  subject: string;
  description: string;
  status: string;
  created_at: string;
}

interface TicketMessage {
  id: string;
  ticket_id: string;
  sender_name: string;
  is_admin_reply: boolean;
  content: string;
  created_at: string;
}

export function SupportWidget() {
  const supabase = createClient();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'list' | 'new' | 'chat'>('new');

  // Liste des tickets de l'utilisateur
  const [myTickets, setMyTickets] = useState<TicketItem[]>([]);
  const [activeTicket, setActiveTicket] = useState<TicketItem | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [replyText, setReplyText] = useState('');

  // Formulaire nouveau ticket
  const [category, setCategory] = useState('bug_live');
  const [severity, setSeverity] = useState('medium');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);

  const loadUserTickets = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const localIds: string[] = JSON.parse(localStorage.getItem('lupus_my_ticket_ids') || '[]');

    let query = supabase.from('support_tickets').select('*').order('created_at', { ascending: false });

    if (user && localIds.length > 0) {
      query = query.or(`reporter_id.eq.${user.id},id.in.(${localIds.join(',')})`);
    } else if (user) {
      query = query.eq('reporter_id', user.id);
    } else if (localIds.length > 0) {
      query = query.in('id', localIds);
    } else {
      setMyTickets([]);
      return;
    }

    const { data } = await query;
    if (data) {
      setMyTickets(data as TicketItem[]);
      if (data.length > 0 && view === 'new' && !subject) {
        setView('list');
      }
    }
  }, [supabase, view, subject]);

  const loadMessages = useCallback(
    async (ticketId: string) => {
      const { data } = await supabase
        .from('support_messages')
        .select('*')
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true });

      if (data) setMessages(data as TicketMessage[]);
    },
    [supabase]
  );

  useEffect(() => {
    if (open) {
      loadUserTickets();
    }
  }, [open, loadUserTickets]);

  // Abonnement temps réel aux réponses de l'administrateur sur le ticket ouvert
  useEffect(() => {
    if (!open || !activeTicket) return;
    loadMessages(activeTicket.id);

    const channel = supabase
      .channel(`ticket_chat_${activeTicket.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'support_messages', filter: `ticket_id=eq.${activeTicket.id}` },
        (payload) => {
          if (payload.new) {
            setMessages((prev) => [...prev, payload.new as TicketMessage]);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeTicket, loadMessages, open, supabase]);

  async function handleSubmitTicket(e: React.FormEvent) {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) return;
    setSending(true);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const { data: created, error } = await supabase
        .from('support_tickets')
        .insert({
          reporter_id: user?.id ?? null,
          category,
          severity,
          subject: subject.trim(),
          description: description.trim(),
          diagnostic_context: {
            route: typeof window !== 'undefined' ? window.location.pathname : 'inconnue',
            online: typeof navigator !== 'undefined' ? navigator.onLine : true,
            viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'inconnu',
            language: typeof navigator !== 'undefined' ? navigator.language : 'fr',
            userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'inconnu',
            timestamp: new Date().toISOString(),
          },
        })
        .select('*')
        .single();

      if (error) throw error;

      // Insérer le message initial dans le fil de discussion
      await supabase.from('support_messages').insert({
        ticket_id: created.id,
        sender_id: user?.id ?? null,
        sender_name: user?.email?.split('@')[0] ?? 'MJ Terrain',
        is_admin_reply: false,
        content: description.trim(),
      });

      const localIds: string[] = JSON.parse(localStorage.getItem('lupus_my_ticket_ids') || '[]');
      localStorage.setItem('lupus_my_ticket_ids', JSON.stringify([created.id, ...localIds]));

      setSubject('');
      setDescription('');
      setActiveTicket(created as TicketItem);
      setView('chat');
      await loadUserTickets();
    } catch (err: unknown) {
      const msg =
        typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Impossible d’envoyer le ticket.';
      alert(`Erreur Support : ${msg}`);
    } finally {
      setSending(false);
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const text = replyText.trim();
    setReplyText('');

    await supabase.from('support_messages').insert({
      ticket_id: activeTicket.id,
      sender_id: user?.id ?? null,
      sender_name: user?.email?.split('@')[0] ?? 'MJ Terrain',
      is_admin_reply: false,
      content: text,
    });

    // Réouvrir le ticket si le demandeur relance la conversation
    if (activeTicket.status === 'resolved') {
      await supabase.from('support_tickets').update({ status: 'open' }).eq('id', activeTicket.id);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-40 h-12 px-4 rounded-full bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-xs shadow-xl flex items-center gap-2 cursor-pointer hover:scale-105 transition"
      >
        <LifeBuoy className="w-4 h-4" />
        <span>Support & Chat</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#18181B] border border-[#27272A] rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl flex flex-col max-h-[85vh]">
            {/* En-tête */}
            <div className="flex items-center justify-between border-b border-[#27272A] pb-3 shrink-0">
              <div className="flex items-center gap-2">
                {view === 'chat' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTicket(null);
                      setView('list');
                    }}
                    className="p-1.5 rounded-lg hover:bg-[#27272A] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <LifeBuoy className="w-5 h-5 text-amber-500" />
                <h3 className="font-bold text-sm">
                  {view === 'chat' && activeTicket
                    ? `Ticket #${activeTicket.ticket_number} — ${activeTicket.subject}`
                    : 'Assistance & Messagerie Support'}
                </h3>
              </div>

              <div className="flex items-center gap-1.5">
                {view !== 'new' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTicket(null);
                      setView('new');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <PlusCircle className="w-3.5 h-3.5" /> Nouveau
                  </button>
                )}
                {view === 'new' && myTickets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setView('list')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#27272A] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Mes tickets ({myTickets.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-[#27272A] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* VUE 1 : LISTE DES TICKETS DU DEMANDEUR */}
            {view === 'list' && (
              <div className="space-y-2 overflow-y-auto pr-1">
                {myTickets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setActiveTicket(t);
                      setView('chat');
                    }}
                    className="w-full text-left p-3.5 rounded-xl bg-[#09090B] border border-[#27272A] hover:border-amber-500 transition flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-mono text-amber-500">
                        #{t.ticket_number} • {t.status === 'resolved' ? 'Résolu' : 'En cours'}
                      </p>
                      <p className="font-semibold text-sm truncate">{t.subject}</p>
                    </div>
                    <MessageSquare className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                  </button>
                ))}
              </div>
            )}

            {/* VUE 2 : CONVERSATION TEMPS RÉEL SUR UN TICKET */}
            {view === 'chat' && activeTicket && (
              <>
                <div className="flex-1 overflow-y-auto space-y-2.5 p-2 rounded-xl bg-[#09090B] border border-[#27272A] min-h-[220px]">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-xl text-xs max-w-[85%] space-y-1 ${
                        m.is_admin_reply
                          ? 'bg-amber-500/15 border border-amber-500/40 mr-auto'
                          : 'bg-rose-600/20 border border-rose-500/40 ml-auto'
                      }`}
                    >
                      <p className="font-bold text-[11px] opacity-80">
                        {m.is_admin_reply ? `🛡️ Support (${m.sender_name})` : m.sender_name} •{' '}
                        {new Date(m.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                      </p>
                      <p className="leading-relaxed whitespace-pre-wrap">{m.content}</p>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleSendReply} className="flex gap-2 shrink-0">
                  <input
                    type="text"
                    required
                    placeholder="Écrire une précision au support..."
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    className="flex-1 h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
                  />
                  <button
                    type="submit"
                    className="h-11 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" /> Envoyer
                  </button>
                </form>
              </>
            )}

            {/* VUE 3 : CRÉATION NOUVEAU TICKET */}
            {view === 'new' && (
              <form onSubmit={handleSubmitTicket} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Catégorie</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
                    >
                      <option value="bug_live">Incident en partie</option>
                      <option value="sync_offline">Synchronisation</option>
                      <option value="role_rule">Règle / Rôle</option>
                      <option value="account">Compte / Accès</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Urgence</label>
                    <select
                      value={severity}
                      onChange={(e) => setSeverity(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
                    >
                      <option value="low">Faible</option>
                      <option value="medium">Normale</option>
                      <option value="high">Haute</option>
                      <option value="critical">Critique (GN en cours)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Sujet *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Besoin d'aide sur la configuration..."
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Votre message *</label>
                  <textarea
                    rows={4}
                    required
                    placeholder="Expliquez votre besoin..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full p-3 rounded-xl bg-[#09090B] border border-[#27272A] text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={sending}
                  className="btn-tactical w-full rounded-xl bg-rose-600 hover:bg-rose-500 font-semibold text-sm text-white flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  {sending ? 'Ouverture du ticket...' : 'Démarrer la discussion'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}