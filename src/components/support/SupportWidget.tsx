'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { LifeBuoy, X, Send, CheckCircle2 } from 'lucide-react';

export function SupportWidget() {
  const supabase = createClient();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('bug_live');
  const [severity, setSeverity] = useState('medium');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);
  const [sentSuccess, setSentSuccess] = useState(false);

  async function handleSubmitTicket(e: React.FormEvent) {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) return;
    setSending(true);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const { error } = await supabase.from('support_tickets').insert({
        reporter_id: user?.id ?? null,
        category,
        severity,
        subject: subject.trim(),
        description: description.trim(),
        diagnostic_context: {
          url: typeof window !== 'undefined' ? window.location.pathname : '',
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
          online: typeof navigator !== 'undefined' ? navigator.onLine : true,
        },
      });

      if (error) throw error;

      setSentSuccess(true);
      setSubject('');
      setDescription('');
      setTimeout(() => {
        setSentSuccess(false);
        setOpen(false);
      }, 1800);
    } catch (err: unknown) {
      const msg =
        typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Impossible d’envoyer le ticket au support.';
      alert(`Erreur Support : ${msg}`);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {/* Bouton flottant permanent en bas à droite */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-40 h-12 px-4 rounded-full bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-xs shadow-xl flex items-center gap-2 cursor-pointer hover:scale-105 transition"
      >
        <LifeBuoy className="w-4 h-4" />
        <span>Support & Aide</span>
      </button>

      {/* Modale d'envoi de ticket */}
      {open && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#18181B] border border-[#27272A] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#27272A] pb-3">
              <h3 className="font-bold text-base flex items-center gap-2">
                <LifeBuoy className="w-5 h-5 text-amber-500" />
                Contacter l’équipe Support
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#27272A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {sentSuccess ? (
              <div className="py-8 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                <p className="font-semibold text-sm">Ticket transmis à l’administration !</p>
                <p className="text-xs text-[#A1A1AA]">Un administrateur va prendre en charge votre demande.</p>
              </div>
            ) : (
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
                    placeholder="Ex: Blocage résolution Nuit 2..."
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#09090B] border border-[#27272A] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs uppercase text-[#A1A1AA] mb-1">Description détaillée *</label>
                  <textarea
                    rows={4}
                    required
                    placeholder="Décrivez le problème rencontré..."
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
                  {sending ? 'Envoi en cours...' : 'Envoyer au Support'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}