import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  Brain,
  Calendar,
  Check,
  Compass,
  Dumbbell,
  Flame,
  HeartPulse,
  Home,
  LogOut,
  MapPin,
  Mountain,
  Plus,
  Sliders,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Upload,
  User,
  Utensils,
  X
} from 'lucide-react';
import {
  ActivityRecord,
  AthleteProfile,
  CoachRecommendation,
  CoachStyle,
  GoalItem,
  NavTab,
  PlannedSession,
  SportId,
  TrainingProgram,
  WellnessEntry
} from './types/altyo';
import { SPORTS_CATALOG } from './data/sportsCatalog';
import {
  DEMO_ACTIVITIES,
  DEMO_GOALS,
  DEMO_PROFILE,
  DEMO_SESSIONS,
  DEMO_USER_ID,
  DEMO_WELLNESS
} from './data/demoAccount';
import { parseActivityXml } from './lib/gpxParser';
import {
  analyzeCompletedActivity,
  applyUnavailabilityWindow,
  generateTrainingPlan,
  rescheduleSessionWithLoadCheck
} from './lib/coachingEngine';
import { AuthGate } from './components/AuthGate';
import { Map2D3DView } from './components/Map2D3DView';
import { WearableConnectionsPanel } from './components/WearableConnectionsPanel';
import { supabase } from './lib/supabase';

function useUserScopedState<T>(userId: string, key: string, fallback: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const storageKey = `altyo_v43_${userId}_${key}`;
  const [state, setState] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  });

  const setPersisted: React.Dispatch<React.SetStateAction<T>> = (val) => {
    setState((prev) => {
      const next = typeof val === 'function' ? (val as (p: T) => T)(prev) : val;
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore quota
      }
      return next;
    });
  };

  return [state, setPersisted];
}

export default function App() {
  const [profile, setProfile] = useState<AthleteProfile | null>(() => {
    try {
      const raw = localStorage.getItem('altyo_v43_active_session');
      return raw ? (JSON.parse(raw) as AthleteProfile) : null;
    } catch {
      return null;
    }
  });

  const handleLogin = (p: AthleteProfile) => {
    localStorage.setItem('altyo_v43_active_session', JSON.stringify(p));
    setProfile(p);
  };

  const handleLogout = async () => {
    if (supabase) await supabase.auth.signOut();
    localStorage.removeItem('altyo_v43_active_session');
    setProfile(null);
  };

  if (!profile) {
    return <AuthGate onAuthenticated={handleLogin} />;
  }

  return <AuthenticatedWorkspace profile={profile} onUpdateProfile={handleLogin} onLogout={handleLogout} />;
}

interface WorkspaceProps {
  profile: AthleteProfile;
  onUpdateProfile: (p: AthleteProfile) => void;
  onLogout: () => void;
}

const AuthenticatedWorkspace: React.FC<WorkspaceProps> = ({ profile, onUpdateProfile, onLogout }) => {
  const isDemo = profile.id === DEMO_USER_ID;

  const [tab, setTab] = useState<NavTab>('accueil');
  const [activities, setActivities] = useUserScopedState<ActivityRecord[]>(
    profile.id,
    'activities',
    isDemo ? DEMO_ACTIVITIES : []
  );
  const [sessions, setSessions] = useUserScopedState<PlannedSession[]>(
    profile.id,
    'sessions',
    isDemo ? DEMO_SESSIONS : []
  );
  const [programs, setPrograms] = useUserScopedState<TrainingProgram[]>(profile.id, 'programs', []);
  const [goals, setGoals] = useUserScopedState<GoalItem[]>(
    profile.id,
    'goals',
    isDemo ? DEMO_GOALS : []
  );
  const [recommendations, setRecommendations] = useUserScopedState<CoachRecommendation[]>(
    profile.id,
    'recommendations',
    []
  );
  const [wellness, setWellness] = useUserScopedState<WellnessEntry>(
    profile.id,
    'wellness',
    isDemo
      ? DEMO_WELLNESS
      : {
          date: new Date().toISOString().slice(0, 10),
          fatigueScore: 3,
          sleepHours: 7.5,
          sleepQuality: 4,
          soreness: 2,
          hydrationLiters: 2.0,
          stressLevel: 2
        }
  );

  // Personnalisation des widgets Accueil
  const [visibleWidgets, setVisibleWidgets] = useUserScopedState<string[]>(profile.id, 'widgets', [
    'summary',
    'readiness',
    'next_session',
    'coach_ai',
    'goals',
    'records'
  ]);
  const [customizingWidgets, setCustomizingWidgets] = useState(false);

  // Filtres Activités
  const [sportFilter, setSportFilter] = useState<string>('all');
  const [importSport, setImportSport] = useState<SportId>(profile.primarySport);
  const [importStatus, setImportStatus] = useState<string | null>(null);

  // Formulaire Programme Multisport
  const [progTitle, setProgTitle] = useState('');
  const [progSport, setProgSport] = useState<SportId>(profile.primarySport);
  const [progGoalDate, setProgGoalDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 42);
    return d.toISOString().slice(0, 10);
  });
  const [progDays, setProgDays] = useState(4);
  const [progHours, setProgHours] = useState(6);
  const [progLimitations, setProgLimitations] = useState('');
  const [progEquipment, setProgEquipment] = useState('');
  const [librarySport, setLibrarySport] = useState<SportId>(profile.primarySport);

  // Calendrier & Indisponibilité
  const [calendarView, setCalendarView] = useState<'week' | 'month' | 'day'>('week');
  const [unavailStart, setUnavailStart] = useState('');
  const [unavailEnd, setUnavailEnd] = useState('');
  const [draggedSessionId, setDraggedSessionId] = useState<string | null>(null);

  // Objectifs
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalTarget, setNewGoalTarget] = useState(100);
  const [newGoalUnit, setNewGoalUnit] = useState('km');

  // Agrégats Accueil & Performance
  const stats = useMemo(() => {
    const now = Date.now();
    const weekAgo = now - 7 * 86400000;
    const twoWeeksAgo = now - 14 * 86400000;

    const weekActs = activities.filter((a) => Date.parse(a.date) >= weekAgo);
    const prevWeekActs = activities.filter((a) => {
      const t = Date.parse(a.date);
      return t >= twoWeeksAgo && t < weekAgo;
    });

    const weekKm = weekActs.reduce((s, a) => s + a.distanceKm, 0);
    const prevWeekKm = prevWeekActs.reduce((s, a) => s + a.distanceKm, 0);
    const weekHours = weekActs.reduce((s, a) => s + a.durationSec, 0) / 3600;
    const weekElev = weekActs.reduce((s, a) => s + a.elevationGainM, 0);
    const weekLoad = weekActs.reduce((s, a) => s + a.trainingLoad, 0);

    const totalKm = activities.reduce((s, a) => s + a.distanceKm, 0);
    const totalHours = activities.reduce((s, a) => s + a.durationSec, 0) / 3600;
    const totalElev = activities.reduce((s, a) => s + a.elevationGainM, 0);

    const longestKm = activities.reduce((m, a) => Math.max(m, a.distanceKm), 0);
    const highestElev = activities.reduce((m, a) => Math.max(m, a.elevationGainM), 0);
    const fastestSpeed = activities.reduce((m, a) => Math.max(m, a.avgSpeedKmh), 0);

    const progressionPct =
      prevWeekKm > 0 ? Math.round(((weekKm - prevWeekKm) / prevWeekKm) * 100) : weekKm > 0 ? 100 : 0;

    // Indicateur de disponibilité (Readiness) basé sur récupération + charge
    const readinessScore = Math.max(
      15,
      Math.min(
        100,
        Math.round(
          100 -
            wellness.fatigueScore * 4 -
            wellness.soreness * 3 +
            (wellness.sleepHours - 7) * 5 -
            Math.max(0, weekLoad - 350) * 0.08
        )
      )
    );

    return {
      weekCount: weekActs.length,
      weekKm: Math.round(weekKm * 10) / 10,
      weekHours: Math.round(weekHours * 10) / 10,
      weekElev,
      weekLoad,
      progressionPct,
      totalKm: Math.round(totalKm * 10) / 10,
      totalHours: Math.round(totalHours * 10) / 10,
      totalElev,
      longestKm,
      highestElev,
      fastestSpeed,
      readinessScore
    };
  }, [activities, wellness]);

  const nextPlannedSession = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return sessions
      .filter((s) => s.status === 'planned' && s.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
  }, [sessions]);

  // Import multi-fichiers GPX / TCX avec déduplication + bilan Coach IA automatique
  const handleMultiFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    let imported = 0;
    let skipped = 0;
    const newlyAdded: ActivityRecord[] = [];

    for (const file of Array.from(fileList)) {
      try {
        const text = await file.text();
        const parsed = parseActivityXml(text, file.name.replace(/\.(gpx|tcx)$/i, ''), profile.id, importSport);
        const isDuplicate =
          activities.some((a) => a.hash === parsed.hash) || newlyAdded.some((a) => a.hash === parsed.hash);
        if (isDuplicate) {
          skipped++;
        } else {
          newlyAdded.push(parsed);
          imported++;
        }
      } catch (err: any) {
        setImportStatus(`Erreur sur ${file.name} : ${err?.message || 'format non reconnu'}`);
      }
    }

    if (newlyAdded.length > 0) {
      const updatedActivities = [...newlyAdded, ...activities];
      setActivities(updatedActivities);

      // Générer bilan Coach IA pour la dernière activité importée
      const latest = newlyAdded[0];
      const rec = analyzeCompletedActivity(latest, sessions, activities, profile.coachStyle);
      setRecommendations((prev) => [rec, ...prev]);

      // Marquer la séance prévue correspondante comme réalisée si proche
      setSessions((prev) =>
        prev.map((s) =>
          s.status === 'planned' &&
          s.sport === latest.sport &&
          Math.abs(Date.parse(s.date) - Date.parse(latest.date)) <= 2 * 86400000
            ? { ...s, status: 'completed', completedActivityId: latest.id }
            : s
        )
      );
    }

    setImportStatus(`${imported} activité(s) importée(s), ${skipped} doublon(s) ignoré(s).`);
    e.target.value = '';
  };

  const handleCreateProgram = (e: React.FormEvent) => {
    e.preventDefault();
    const newProg: TrainingProgram = {
      id: `prog_${Date.now()}`,
      userId: profile.id,
      title: progTitle.trim() || `Objectif ${SPORTS_CATALOG[progSport].label}`,
      sport: progSport,
      level: profile.level,
      experienceYears: 2,
      goalDescription: progTitle.trim() || 'Progression structurée',
      goalDate: progGoalDate,
      daysPerWeek: progDays,
      weeklyHours: progHours,
      preferences: 'Progressif',
      equipment: progEquipment,
      constraints: '',
      limitations: progLimitations,
      milestones: [
        { date: progGoalDate, label: progTitle.trim() || 'Échéance principale' }
      ],
      createdAt: new Date().toISOString()
    };

    const newSessions = generateTrainingPlan(newProg, sessions);
    setPrograms((prev) => [newProg, ...prev]);
    setSessions((prev) => [...prev, ...newSessions]);
    setProgTitle('');
    setTab('calendrier');
  };

  const handleRecommendationDecision = (recId: string, decision: 'accepted' | 'rejected') => {
    const targetRec = recommendations.find((r) => r.id === recId);
    if (decision === 'accepted' && targetRec?.proposedAction.targetSessionId && targetRec.proposedAction.deltaDurationMin) {
      const delta = targetRec.proposedAction.deltaDurationMin;
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetRec.proposedAction.targetSessionId
            ? {
                ...s,
                targetDurationMin: Math.max(20, s.targetDurationMin + delta),
                intensityZone: delta < 0 ? 'Z2' : s.intensityZone,
                description: `${s.description} [Adapté par Coach IA]`
              }
            : s
        )
      );
    }
    setRecommendations((prev) => prev.map((r) => (r.id === recId ? { ...r, status: decision } : r)));
  };

  const toggleWidget = (id: string) => {
    setVisibleWidgets((prev) => (prev.includes(id) ? prev.filter((w) => w !== id) : [...prev, id]));
  };

  const handleDeleteAccount = async () => {
    Object.keys(localStorage)
      .filter((k) => k.includes(profile.id))
      .forEach((k) => localStorage.removeItem(k));
    await onLogout();
  };

  const NAV_ITEMS: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'accueil', label: 'Accueil', icon: <Home className="w-4 h-4" /> },
    { id: 'coaching', label: 'Coaching', icon: <Brain className="w-4 h-4" /> },
    { id: 'calendrier', label: 'Calendrier', icon: <Calendar className="w-4 h-4" /> },
    { id: 'activites', label: 'Activités', icon: <Activity className="w-4 h-4" /> },
    { id: 'cartographie', label: 'Cartographie', icon: <Compass className="w-4 h-4" /> },
    { id: 'performance', label: 'Performance', icon: <TrendingUp className="w-4 h-4" /> },
    { id: 'profil', label: 'Profil', icon: <User className="w-4 h-4" /> }
  ];

  const filteredActivities =
    sportFilter === 'all' ? activities : activities.filter((a) => a.sport === sportFilter);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-24">
      {/* Header premium */}
      <header className="sticky top-0 z-20 bg-slate-950/90 backdrop-blur border-b border-slate-800 px-4 py-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/20 border border-emerald-500/30">
              <Mountain className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <div className="font-bold text-base tracking-tight flex items-center gap-2">
                <span>ALTYO</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-semibold">v4.3</span>
                {isDemo && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">Mode Démo</span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">Bonjour {profile.fullName}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition">
              <Upload className="w-3.5 h-3.5" />
              <span>Import GPX/TCX</span>
              <input
                type="file"
                multiple
                accept=".gpx,.tcx,application/gpx+xml,application/xml"
                onChange={handleMultiFileImport}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-5 space-y-5">
        {importStatus && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between">
            <span>{importStatus}</span>
            <button onClick={() => setImportStatus(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ==================== 1. ACCUEIL ==================== */}
        {tab === 'accueil' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Tableau de bord intelligent</h2>
              <button
                onClick={() => setCustomizingWidgets((v) => !v)}
                className="text-xs px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 flex items-center gap-1.5"
              >
                <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                Personnaliser
              </button>
            </div>

            {customizingWidgets && (
              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 flex flex-wrap gap-2 text-xs">
                {[
                  { id: 'summary', label: 'Volume hebdo' },
                  { id: 'readiness', label: 'Disponibilité & Récupération' },
                  { id: 'next_session', label: 'Prochaine séance' },
                  { id: 'coach_ai', label: 'Conseil Coach IA' },
                  { id: 'goals', label: 'Objectifs' },
                  { id: 'records', label: 'Records personnels' }
                ].map((w) => (
                  <button
                    key={w.id}
                    onClick={() => toggleWidget(w.id)}
                    className={`px-3 py-1.5 rounded-xl border ${
                      visibleWidgets.includes(w.id)
                        ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    {visibleWidgets.includes(w.id) ? '✓ ' : '+ '}
                    {w.label}
                  </button>
                ))}
              </div>
            )}

            {visibleWidgets.includes('summary') && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Séances (7j)</div>
                  <div className="text-xl font-bold mt-1">{stats.weekCount}</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Distance (7j)</div>
                  <div className="text-xl font-bold mt-1">{stats.weekKm} km</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Temps (7j)</div>
                  <div className="text-xl font-bold mt-1">{stats.weekHours} h</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Dénivelé + (7j)</div>
                  <div className="text-xl font-bold text-emerald-400 mt-1">+{stats.weekElev} m</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Charge hebdo</div>
                  <div className="text-xl font-bold mt-1">{stats.weekLoad} pts</div>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Progression</div>
                  <div className={`text-xl font-bold mt-1 ${stats.progressionPct >= 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {stats.progressionPct >= 0 ? `+${stats.progressionPct}%` : `${stats.progressionPct}%`}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleWidgets.includes('readiness') && (
                <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase text-slate-400 flex items-center gap-1.5">
                      <HeartPulse className="w-4 h-4 text-emerald-400" /> Disponibilité à l’entraînement
                    </span>
                    <span className="text-lg font-bold text-emerald-400">{stats.readinessScore}/100</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-950 overflow-hidden">
                    <div className="h-full bg-emerald-500" style={{ width: `${stats.readinessScore}%` }} />
                  </div>
                  <p className="text-xs text-slate-400">
                    Sommeil : {wellness.sleepHours}h • Fatigue ressentie : {wellness.fatigueScore}/10 • Hydratation : {wellness.hydrationLiters}L
                  </p>
                </div>
              )}

              {visibleWidgets.includes('next_session') && (
                <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2">
                  <span className="text-xs font-semibold uppercase text-slate-400 flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-sky-400" /> Prochaine séance programmée
                  </span>
                  {nextPlannedSession ? (
                    <div>
                      <div className="font-bold text-sm">{nextPlannedSession.title}</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {nextPlannedSession.date} • {SPORTS_CATALOG[nextPlannedSession.sport]?.label} • {nextPlannedSession.targetDurationMin} min ({nextPlannedSession.intensityZone})
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">Aucune séance planifiée. Créez un programme dans l’onglet Coaching.</p>
                  )}
                </div>
              )}
            </div>

            {visibleWidgets.includes('coach_ai') && (
              <div className="rounded-2xl bg-gradient-to-r from-slate-900 to-emerald-950/30 border border-emerald-500/30 p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400 uppercase">
                  <Sparkles className="w-4 h-4" /> Conseil quotidien du Coach IA ({profile.coachStyle})
                </div>
                <p className="text-sm text-slate-200">
                  {recommendations[0]?.summary ||
                    `Avec un indice de disponibilité de ${stats.readinessScore}/100, privilégie une hydratation régulière et respecte l'intensité cible de ta prochaine séance.`}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleWidgets.includes('goals') && (
                <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
                  <h3 className="text-xs font-semibold uppercase text-slate-400 flex items-center gap-1.5">
                    <Target className="w-4 h-4 text-emerald-400" /> Objectifs en cours ({goals.length})
                  </h3>
                  {goals.length === 0 ? (
                    <p className="text-xs text-slate-500">Aucun objectif défini.</p>
                  ) : (
                    goals.slice(0, 3).map((g) => {
                      const pct = Math.min(100, Math.round((g.currentValue / Math.max(1, g.targetValue)) * 100));
                      return (
                        <div key={g.id} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-medium">{g.title}</span>
                            <span className="text-emerald-400">{g.currentValue}/{g.targetValue} {g.unit} ({pct}%)</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-950">
                            <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {visibleWidgets.includes('records') && (
                <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2">
                  <h3 className="text-xs font-semibold uppercase text-slate-400 flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-amber-400" /> Records personnels détectés
                  </h3>
                  <div className="grid grid-cols-3 gap-2 text-center pt-1">
                    <div className="p-2.5 rounded-xl bg-slate-950">
                      <div className="text-[11px] text-slate-400">Plus longue sortie</div>
                      <div className="font-bold text-sm mt-0.5">{stats.longestKm} km</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950">
                      <div className="text-[11px] text-slate-400">Max D+ séance</div>
                      <div className="font-bold text-sm mt-0.5">+{stats.highestElev} m</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950">
                      <div className="text-[11px] text-slate-400">Vitesse max moy.</div>
                      <div className="font-bold text-sm mt-0.5">{stats.fastestSpeed} km/h</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== 2. COACHING IA, PROGRAMMES, BIBLIOTHÈQUE & BIEN-ÊTRE ==================== */}
        {tab === 'coaching' && (
          <div className="space-y-6">
            {/* Propositions d'adaptation du Coach IA */}
            <section className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-base flex items-center gap-2">
                  <Brain className="w-5 h-5 text-emerald-400" /> Coach IA Adaptatif & Historique
                </h2>
                <select
                  value={profile.coachStyle}
                  onChange={(e) => onUpdateProfile({ ...profile, coachStyle: e.target.value as CoachStyle })}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                >
                  <option value="encourageant">Style : Encourageant</option>
                  <option value="exigeant">Style : Exigeant</option>
                  <option value="analytique">Style : Analytique</option>
                  <option value="bienveillant">Style : Bienveillant</option>
                  <option value="direct">Style : Direct</option>
                </select>
              </div>

              {recommendations.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Importez une trace GPX/TCX ou terminez une séance pour recevoir un bilan personnalisé et des ajustements automatiques.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {recommendations.map((rec) => (
                    <div key={rec.id} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <p className="text-sm text-slate-100">{rec.summary}</p>
                      <p className="text-xs text-slate-400">{rec.rationale}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-xs font-medium text-emerald-400">
                          Proposition : {rec.proposedAction.label}
                        </span>
                        {rec.status === 'pending' ? (
                          <div className="flex gap-2">
                            <button
                              onClick={() => handleRecommendationDecision(rec.id, 'accepted')}
                              className="px-3 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" /> Accepter
                            </button>
                            <button
                              onClick={() => handleRecommendationDecision(rec.id, 'rejected')}
                              className="px-3 py-1 rounded-lg bg-slate-800 text-slate-300 text-xs"
                            >
                              Refuser
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] uppercase text-slate-400">
                            {rec.status === 'accepted' ? '✓ Appliqué' : 'Refusé'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-slate-500">
                Avertissement : ALTYO fournit des recommandations d’entraînement sportif et non un diagnostic médical. En cas de douleur persistante, consultez un professionnel de santé.
              </p>
            </section>

            {/* Générateur de programme multisport */}
            <form onSubmit={handleCreateProgram} className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-4">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-400" /> Créer un programme multisport personnalisé
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400">Discipline</span>
                  <select
                    value={progSport}
                    onChange={(e) => setProgSport(e.target.value as SportId)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                  >
                    {Object.values(SPORTS_CATALOG).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">Intitulé de l’objectif</span>
                  <input
                    type="text"
                    value={progTitle}
                    onChange={(e) => setProgTitle(e.target.value)}
                    placeholder="Ex. Marathon, Ultra 80km, Cyclosportive..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">Date cible</span>
                  <input
                    type="date"
                    value={progGoalDate}
                    onChange={(e) => setProgGoalDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">Séances / semaine : {progDays}</span>
                  <input
                    type="number"
                    min={1}
                    max={7}
                    value={progDays}
                    onChange={(e) => setProgDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">Volume hebdo souhaité (h)</span>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={progHours}
                    onChange={(e) => setProgHours(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">Matériel / Limitations déclarées</span>
                  <input
                    type="text"
                    value={progLimitations || progEquipment}
                    onChange={(e) => {
                      setProgLimitations(e.target.value);
                      setProgEquipment(e.target.value);
                    }}
                    placeholder="Home-trainer, bâtons, genou sensible..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                  />
                </label>
              </div>

              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
              >
                Générer les cycles (développement, allégé, affûtage)
              </button>
            </form>

            {/* Bibliothèque des séances par discipline */}
            <section className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base flex items-center gap-2">
                  <Dumbbell className="w-5 h-5 text-emerald-400" /> Bibliothèque des séances
                </h3>
                <select
                  value={librarySport}
                  onChange={(e) => setLibrarySport(e.target.value as SportId)}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                >
                  {Object.values(SPORTS_CATALOG).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {SPORTS_CATALOG[librarySport].sessionTypes.map((st, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm">{st.title}</span>
                      <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                        {st.zone} • {st.defaultMin} min
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{st.description}</p>
                    {st.exercises && (
                      <ul className="text-xs text-slate-300 list-disc list-inside pt-1">
                        {st.exercises.map((ex, i) => (
                          <li key={i}>{ex}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Récupération, Nutrition & Préparation mentale */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2.5 text-xs">
                <h4 className="font-bold text-sm flex items-center gap-1.5 text-emerald-400">
                  <HeartPulse className="w-4 h-4" /> Récupération & Sommeil
                </h4>
                <label className="block space-y-1">
                  <span className="text-slate-400">Fatigue ressentie ({wellness.fatigueScore}/10)</span>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={wellness.fatigueScore}
                    onChange={(e) => setWellness({ ...wellness, fatigueScore: Number(e.target.value) })}
                    className="w-full accent-emerald-500"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-400">Sommeil dernière nuit ({wellness.sleepHours} h)</span>
                  <input
                    type="range"
                    min={4}
                    max={11}
                    step={0.5}
                    value={wellness.sleepHours}
                    onChange={(e) => setWellness({ ...wellness, sleepHours: Number(e.target.value) })}
                    className="w-full accent-emerald-500"
                  />
                </label>
              </div>

              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2 text-xs">
                <h4 className="font-bold text-sm flex items-center gap-1.5 text-amber-400">
                  <Utensils className="w-4 h-4" /> Stratégie Nutritionnelle
                </h4>
                <p className="text-slate-300">
                  <strong>Avant effort :</strong> collation digeste 2h30 avant (index glycémique modéré, 500 ml eau).
                </p>
                <p className="text-slate-300">
                  <strong>Pendant (&gt;1h15) :</strong> 45 à 65 g glucides/h + 500-700 ml/h avec électrolytes.
                </p>
                <p className="text-slate-300">
                  <strong>Après :</strong> fenêtre 30 min associant glucides + 20 g protéines pour la synthèse musculaire.
                </p>
              </div>

              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-2 text-xs">
                <h4 className="font-bold text-sm flex items-center gap-1.5 text-sky-400">
                  <Flame className="w-4 h-4" /> Préparation Mentale
                </h4>
                <p className="text-slate-300">
                  <strong>Découpage d’objectif :</strong> segmente les épreuves longues par ravitaillements de 45-60 min.
                </p>
                <p className="text-slate-300">
                  <strong>Respiration cohérence :</strong> 5s inspiration / 5s expiration avant le départ pour réguler le stress.
                </p>
                <p className="text-slate-300">
                  <strong>Visualisation :</strong> anticipe les passages clés et la gestion des moments creux.
                </p>
              </div>
            </section>
          </div>
        )}

        {/* ==================== 3. CALENDRIER INTELLIGENT ==================== */}
        {tab === 'calendrier' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-base">Calendrier sportif adaptatif</h2>
                <div className="flex gap-1.5 text-xs">
                  {(['day', 'week', 'month'] as const).map((v) => (
                    <button
                      key={v}
                      onClick={() => setCalendarView(v)}
                      className={`px-3 py-1.5 rounded-xl ${
                        calendarView === v ? 'bg-emerald-500 text-slate-950 font-semibold' : 'bg-slate-950 text-slate-400'
                      }`}
                    >
                      {v === 'day' ? 'Jour' : v === 'week' ? 'Semaine' : 'Mois'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Déclaration indisponibilité / vacances */}
              <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-slate-800 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400">Indisponibilité du</span>
                  <input
                    type="date"
                    value={unavailStart}
                    onChange={(e) => setUnavailStart(e.target.value)}
                    className="block px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">au</span>
                  <input
                    type="date"
                    value={unavailEnd}
                    onChange={(e) => setUnavailEnd(e.target.value)}
                    className="block px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800"
                  />
                </label>
                <button
                  onClick={() => {
                    if (unavailStart && unavailEnd) {
                      setSessions((prev) => applyUnavailabilityWindow(prev, unavailStart, unavailEnd));
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-300 font-medium"
                >
                  Replanifier sans perdre l’objectif
                </button>
              </div>
            </div>

            {/* Grille des jours avec glisser-déposer + déplacement manuel */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {Array.from({ length: calendarView === 'day' ? 1 : calendarView === 'week' ? 7 : 28 }).map((_, offset) => {
                const d = new Date();
                d.setDate(d.getDate() + offset);
                const iso = d.toISOString().slice(0, 10);
                const daySessions = sessions.filter((s) => s.date === iso);

                return (
                  <div
                    key={iso}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedSessionId) {
                        setSessions((prev) => rescheduleSessionWithLoadCheck(prev, draggedSessionId, iso));
                        setDraggedSessionId(null);
                      }
                    }}
                    className="rounded-2xl bg-slate-900 border border-slate-800 p-3 min-h-[120px] space-y-2"
                  >
                    <div className="flex justify-between items-center text-xs border-b border-slate-800 pb-1">
                      <span className="font-semibold text-slate-300">{iso}</span>
                      <span className="text-[11px] text-slate-500">
                        {daySessions.reduce((acc, s) => acc + s.targetLoad, 0)} pts
                      </span>
                    </div>

                    {daySessions.length === 0 ? (
                      <div className="text-[11px] text-slate-600 pt-2">Repos / Disponible</div>
                    ) : (
                      daySessions.map((s) => (
                        <div
                          key={s.id}
                          draggable
                          onDragStart={() => setDraggedSessionId(s.id)}
                          className={`p-2.5 rounded-xl border text-xs space-y-1 cursor-grab ${
                            s.status === 'completed'
                              ? 'bg-emerald-500/10 border-emerald-500/40'
                              : 'bg-slate-950 border-slate-800'
                          }`}
                        >
                          <div className="font-semibold">{s.title}</div>
                          <div className="text-[11px] text-slate-400">
                            {SPORTS_CATALOG[s.sport]?.label} • {s.targetDurationMin} min ({s.intensityZone}) • {s.phase}
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <input
                              type="date"
                              value={s.date}
                              onChange={(e) =>
                                setSessions((prev) => rescheduleSessionWithLoadCheck(prev, s.id, e.target.value))
                              }
                              className="bg-slate-900 border border-slate-800 rounded px-1.5 py-0.5 text-[10px]"
                            />
                            <button
                              onClick={() =>
                                setSessions((prev) =>
                                  prev.map((item) =>
                                    item.id === s.id
                                      ? { ...item, status: item.status === 'completed' ? 'planned' : 'completed' }
                                      : item
                                  )
                                )
                              }
                              className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300"
                            >
                              {s.status === 'completed' ? '✓ Fait' : 'Valider'}
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ==================== 4. ACTIVITÉS & GPS ==================== */}
        {tab === 'activites' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400">Discipline à l’import :</span>
                <select
                  value={importSport}
                  onChange={(e) => setImportSport(e.target.value as SportId)}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800"
                >
                  {Object.values(SPORTS_CATALOG).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400">Filtrer :</span>
                <select
                  value={sportFilter}
                  onChange={(e) => setSportFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800"
                >
                  <option value="all">Tous les sports ({activities.length})</option>
                  {Object.values(SPORTS_CATALOG).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredActivities.length === 0 ? (
              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6 text-center text-xs text-slate-400">
                Aucune activité enregistrée. Importez un ou plusieurs fichiers GPX / TCX depuis le bouton en haut à droite.
              </div>
            ) : (
              filteredActivities.map((act) => (
                <div key={act.id} className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                          {SPORTS_CATALOG[act.sport]?.label || act.sport}
                        </span>
                        <span className="text-xs text-slate-400">{act.date} • Source: {act.source.toUpperCase()}</span>
                      </div>
                      <h3 className="font-bold text-base mt-1">{act.title}</h3>
                    </div>
                    <button
                      onClick={() => setActivities((prev) => prev.filter((a) => a.id !== act.id))}
                      className="p-1.5 text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-950">
                      <span className="text-slate-400 block">Distance</span>
                      <strong>{act.distanceKm} km</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950">
                      <span className="text-slate-400 block">D+ / D-</span>
                      <strong className="text-emerald-400">+{act.elevationGainM} / -{act.elevationLossM} m</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950">
                      <span className="text-slate-400 block">Vitesse / Allure</span>
                      <strong>{act.avgSpeedKmh} km/h</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950">
                      <span className="text-slate-400 block">Alt. Min / Max</span>
                      <strong>{act.minEleM} / {act.maxEleM} m</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-950">
                      <span className="text-slate-400 block">Charge</span>
                      <strong>{act.trainingLoad} pts</strong>
                    </div>
                  </div>

                  {act.splits.length > 0 && (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-slate-400 hover:text-slate-200">
                        Voir les temps par kilomètre & km-effort ({act.splits.length} splits)
                      </summary>
                      <div className="mt-2 max-h-40 overflow-y-auto rounded-xl bg-slate-950 p-2.5 space-y-1 font-mono text-[11px]">
                        {act.splits.map((sp) => (
                          <div key={sp.km} className="flex justify-between border-b border-slate-900 pb-0.5">
                            <span>Km {sp.km}</span>
                            <span>Allure: {sp.paceMinPerKm.toFixed(2)} min/km</span>
                            <span>Km-effort: {sp.effortPaceMinPerKm.toFixed(2)} min/km</span>
                            <span>{sp.elevDiffM >= 0 ? `+${sp.elevDiffM}m` : `${sp.elevDiffM}m`}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* ==================== 5. CARTOGRAPHIE 2D & 3D ==================== */}
        {tab === 'cartographie' && <Map2D3DView activities={activities} />}

        {/* ==================== 6. PERFORMANCE & OBJECTIFS ==================== */}
        {tab === 'performance' && (
          <div className="space-y-5">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
              <h2 className="font-bold text-base">Centre de performance & Indicateurs physiologiques</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-950">
                  <span className="text-slate-400 block">Distance cumulée</span>
                  <strong className="text-base">{stats.totalKm} km</strong>
                </div>
                <div className="p-3 rounded-xl bg-slate-950">
                  <span className="text-slate-400 block">Temps total</span>
                  <strong className="text-base">{stats.totalHours} h</strong>
                </div>
                <div className="p-3 rounded-xl bg-slate-950">
                  <span className="text-slate-400 block">Dénivelé cumulé</span>
                  <strong className="text-base text-emerald-400">+{stats.totalElev} m</strong>
                </div>
                <div className="p-3 rounded-xl bg-slate-950">
                  <span className="text-slate-400 block">VO2max estimée (VMA)</span>
                  <strong className="text-base">
                    {profile.vmaKmh ? `${(profile.vmaKmh * 3.5).toFixed(1)} ml/kg/min` : 'Renseigner VMA'}
                  </strong>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Note méthodologique : la distance, le temps et le dénivelé proviennent directement des fichiers GPS/montres ; la VO2max est une estimation calculée à partir de la VMA déclarée (VMA × 3,5).
              </p>
            </div>

            {/* Objectifs & Motivation */}
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Target className="w-5 h-5 text-emerald-400" /> Mes objectifs sportifs
              </h3>
              <div className="flex flex-wrap gap-2 text-xs">
                <input
                  type="text"
                  value={newGoalTitle}
                  onChange={(e) => setNewGoalTitle(e.target.value)}
                  placeholder="Ex. 100 km ce mois-ci"
                  className="flex-1 min-w-[160px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                />
                <input
                  type="number"
                  value={newGoalTarget}
                  onChange={(e) => setNewGoalTarget(Number(e.target.value))}
                  className="w-24 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                />
                <input
                  type="text"
                  value={newGoalUnit}
                  onChange={(e) => setNewGoalUnit(e.target.value)}
                  className="w-20 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                />
                <button
                  onClick={() => {
                    if (!newGoalTitle.trim()) return;
                    setGoals((prev) => [
                      {
                        id: `goal_${Date.now()}`,
                        userId: profile.id,
                        category: 'volume',
                        sport: profile.primarySport,
                        title: newGoalTitle.trim(),
                        targetValue: newGoalTarget,
                        currentValue: 0,
                        unit: newGoalUnit,
                        deadline: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
                        completed: false
                      },
                      ...prev
                    ]);
                    setNewGoalTitle('');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold"
                >
                  Ajouter
                </button>
              </div>

              <div className="space-y-2">
                {goals.map((g) => (
                  <div key={g.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold">{g.title}</div>
                      <div className="text-slate-400">
                        Progression : {g.currentValue} / {g.targetValue} {g.unit}
                      </div>
                    </div>
                    <button
                      onClick={() => setGoals((prev) => prev.filter((item) => item.id !== g.id))}
                      className="text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ==================== 7. PROFIL, MONTRES & PARAMÈTRES ==================== */}
        {tab === 'profil' && (
          <div className="space-y-5">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-base">Profil physiologique & Paramètres du compte</h2>
                <button
                  onClick={onLogout}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" /> Déconnexion
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400">Sport principal</span>
                  <select
                    value={profile.primarySport}
                    onChange={(e) => onUpdateProfile({ ...profile, primarySport: e.target.value as SportId })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                  >
                    {Object.values(SPORTS_CATALOG).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">VMA (km/h)</span>
                  <input
                    type="number"
                    step="0.1"
                    value={profile.vmaKmh || ''}
                    onChange={(e) => onUpdateProfile({ ...profile, vmaKmh: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">FC Max (bpm)</span>
                  <input
                    type="number"
                    value={profile.maxHr || ''}
                    onChange={(e) => onUpdateProfile({ ...profile, maxHr: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                  />
                </label>
              </div>

              <div className="pt-2 border-t border-slate-800 flex justify-between items-center text-xs">
                <span className="text-slate-500">Compte : {profile.email}</span>
                <button
                  onClick={handleDeleteAccount}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                >
                  Supprimer mes données et ce compte
                </button>
              </div>
            </div>

            <WearableConnectionsPanel />
          </div>
        )}
      </main>

      {/* Barre de navigation inférieure mobile-first à 7 espaces */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 backdrop-blur border-t border-slate-800 px-1 py-1.5">
        <div className="max-w-5xl mx-auto grid grid-cols-7 gap-1">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-[10px] font-medium transition ${
                tab === item.id ? 'bg-emerald-500/20 text-emerald-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.icon}
              <span className="mt-0.5 truncate max-w-full">{item.label}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
};
