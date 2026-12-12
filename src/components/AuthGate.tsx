import React, { useState } from 'react';
import { Mountain, Mail, Lock, UserPlus, LogIn, ShieldCheck, PlayCircle, KeyRound } from 'lucide-react';
import { isCloudConfigured, supabase } from '../lib/supabase';
import { AthleteProfile } from '../types/altyo';
import { DEMO_PROFILE } from '../data/demoAccount';

interface Props {
  onAuthenticated: (profile: AthleteProfile) => void;
}

export const AuthGate: React.FC<Props> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!isCloudConfigured || !supabase) {
      // Mode multi-comptes local isolé par e-mail si Supabase n'est pas encore configuré
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) return;
      const localId = `local_${btoa(cleanEmail).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}`;
      const storageKey = `altyo_profile_${localId}`;
      const existing = localStorage.getItem(storageKey);
      if (existing) {
        onAuthenticated(JSON.parse(existing));
      } else {
        const created: AthleteProfile = {
          id: localId,
          email: cleanEmail,
          fullName: fullName.trim() || cleanEmail.split('@')[0],
          isDemo: false,
          primarySport: 'running',
          level: 'intermediaire',
          weeklyHoursTarget: 5,
          coachStyle: 'analytique'
        };
        localStorage.setItem(storageKey, JSON.stringify(created));
        onAuthenticated(created);
      }
      return;
    }

    setLoading(true);
    try {
      if (mode === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(email);
        if (error) throw error;
        setFeedback('E-mail de réinitialisation envoyé.');
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName } }
        });
        if (error) throw error;
        if (data.user) {
          onAuthenticated({
            id: data.user.id,
            email: data.user.email || email,
            fullName: fullName || email.split('@')[0],
            isDemo: false,
            primarySport: 'running',
            level: 'intermediaire',
            weeklyHoursTarget: 5,
            coachStyle: 'analytique'
          });
        } else {
          setFeedback('Compte créé : vérifiez votre boîte mail pour confirmer votre inscription.');
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (data.user) {
          onAuthenticated({
            id: data.user.id,
            email: data.user.email || email,
            fullName: (data.user.user_metadata?.full_name as string) || email.split('@')[0],
            isDemo: false,
            primarySport: 'running',
            level: 'intermediaire',
            weeklyHoursTarget: 5,
            coachStyle: 'analytique'
          });
        }
      }
    } catch (err: any) {
      setFeedback(err?.message || 'Erreur d’authentification.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (!isCloudConfigured || !supabase) {
      setFeedback('Connexion Google disponible dès que VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY sont configurés.');
      return;
    }
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google' });
    if (error) setFeedback(error.message);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 p-6 space-y-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-emerald-500/20 border border-emerald-500/30">
            <Mountain className="w-7 h-7 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold">ALTYO <span className="text-emerald-400 text-sm">v4.3</span></h1>
            <p className="text-xs text-slate-400">Plateforme de coaching sportif multisport</p>
          </div>
        </div>

        <div className="flex rounded-xl bg-slate-950 p-1 border border-slate-800 text-xs font-medium">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`flex-1 py-2 rounded-lg transition ${mode === 'login' ? 'bg-emerald-500 text-slate-950 font-semibold' : 'text-slate-400'}`}
          >
            Connexion
          </button>
          <button
            type="button"
            onClick={() => setMode('signup')}
            className={`flex-1 py-2 rounded-lg transition ${mode === 'signup' ? 'bg-emerald-500 text-slate-950 font-semibold' : 'text-slate-400'}`}
          >
            Inscription
          </button>
          <button
            type="button"
            onClick={() => setMode('reset')}
            className={`flex-1 py-2 rounded-lg transition ${mode === 'reset' ? 'bg-emerald-500 text-slate-950 font-semibold' : 'text-slate-400'}`}
          >
            Mot de passe
          </button>
        </div>

        <form onSubmit={handleEmailAuth} className="space-y-3">
          {mode === 'signup' && (
            <label className="block space-y-1">
              <span className="text-xs text-slate-400">Nom / Prénom athlète</span>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex. Alex Martin"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:border-emerald-500 outline-none"
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-xs text-slate-400 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5" /> Adresse e-mail
            </span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="athlete@exemple.fr"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:border-emerald-500 outline-none"
            />
          </label>

          {mode !== 'reset' && (
            <label className="block space-y-1">
              <span className="text-xs text-slate-400 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" /> Mot de passe
              </span>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:border-emerald-500 outline-none"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition"
          >
            {mode === 'login' && <><LogIn className="w-4 h-4" /> Se connecter</>}
            {mode === 'signup' && <><UserPlus className="w-4 h-4" /> Créer mon espace sportif</>}
            {mode === 'reset' && <><KeyRound className="w-4 h-4" /> Réinitialiser le mot de passe</>}
          </button>
        </form>

        <div className="space-y-2.5 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={handleGoogleLogin}
            className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm transition"
          >
            Continuer avec Google
          </button>

          <button
            type="button"
            onClick={() => onAuthenticated(DEMO_PROFILE)}
            className="w-full py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800/70 border border-slate-800 text-emerald-400 font-medium text-xs flex items-center justify-center gap-2 transition"
          >
            <PlayCircle className="w-4 h-4" />
            Explorer avec le compte de démonstration isolé
          </button>
        </div>

        {feedback && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
            {feedback}
          </div>
        )}

        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>Données strictement isolées par utilisateur (RGPD & Row-Level Security).</span>
        </div>
      </div>
    </div>
  );
};
