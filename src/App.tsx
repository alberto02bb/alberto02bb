import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CalendarDays,
  ExternalLink,
  LogIn,
  Settings,
  TrendingUp,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  OperationType,
  apiFetch,
  auth,
  db,
  handleFirestoreError,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import {
  buildDemoData,
  type ActivityItem,
  type AthleteProfileData,
  type PlannedWorkoutItem,
  type WellnessItem,
} from './lib/demoData';
import {
  addDays,
  generateHalfMarathonPlan,
  todayIso,
  type PlanConfig,
} from './lib/runningMath';
import { OverviewTab } from './components/OverviewTab';
import { PaceTab } from './components/PaceTab';
import { CalendarTab } from './components/CalendarTab';
import { SettingsTab, type IntervalsStatus } from './components/SettingsTab';

type TabKey = 'overview' | 'pace' | 'calendar' | 'settings';

const DEMO = buildDemoData();

export default function App() {
  const [tab, setTab] = useState<TabKey>('overview');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [showBrowserFallback, setShowBrowserFallback] = useState(false);

  const [profile, setProfile] = useState<AthleteProfileData>(DEMO.profile);
  const [activities, setActivities] = useState<ActivityItem[]>(DEMO.activities);
  const [wellness, setWellness] = useState<WellnessItem[]>(DEMO.wellness);
  const [planned, setPlanned] = useState<PlannedWorkoutItem[]>(DEMO.planned);
  const [intervals, setIntervals] = useState<IntervalsStatus>({
    connected: false,
    athleteId: '',
    keyLast4: '',
    lastSyncAt: null,
  });

  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<{ msg: string; kind: 'success' | 'error' } | null>(null);

  const notify = useCallback((msg: string, kind: 'success' | 'error' = 'success') => {
    setToast({ msg, kind });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4200);
  }, []);

  const ensureSignedIn = useCallback(async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    const res = await signInWithGoogle();
    if (res.needsExternalBrowser) {
      setShowBrowserFallback(true);
      if (res.errorMessage) notify(res.errorMessage, 'error');
    }
    return res.user;
  }, [notify]);

  const loadIntervalsStatus = useCallback(async () => {
    try {
      const status = await apiFetch<IntervalsStatus>('/api/integrations/intervals');
      setIntervals(status);
    } catch {
      // ignore if offline or just signed out
    }
  }, []);

  useEffect(() => {
    let unsubPlanned: Unsubscribe | null = null;
    let unsubActivities: Unsubscribe | null = null;
    let unsubWellness: Unsubscribe | null = null;

    const cleanup = () => {
      unsubPlanned?.();
      unsubActivities?.();
      unsubWellness?.();
      unsubPlanned = null;
      unsubActivities = null;
      unsubWellness = null;
    };

    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      cleanup();
      setUser(u);
      setAuthReady(true);

      if (!u) {
        setProfile(DEMO.profile);
        setActivities(DEMO.activities);
        setWellness(DEMO.wellness);
        setPlanned(DEMO.planned);
        setIntervals({ connected: false, athleteId: '', keyLast4: '', lastSyncAt: null });
        return;
      }

      setShowBrowserFallback(false);

      // Load athlete profile
      try {
        const pRef = doc(db, 'athleteProfiles', u.uid);
        const pSnap = await getDoc(pRef);
        if (pSnap.exists()) {
          setProfile(pSnap.data() as AthleteProfileData);
        } else {
          setProfile({
            ...DEMO.profile,
            ownerId: u.uid,
            displayName: u.displayName || 'Corredor',
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `athleteProfiles/${u.uid}`);
      }

      // Attach strictly owner-scoped realtime listeners
      const qPlan = query(
        collection(db, 'plannedWorkouts'),
        where('ownerId', '==', u.uid)
      );
      unsubPlanned = onSnapshot(
        qPlan,
        (snap) => {
          const items = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PlannedWorkoutItem, 'id'>),
          }));
          items.sort((a, b) => a.date.localeCompare(b.date));
          setPlanned(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'plannedWorkouts')
      );

      const qAct = query(
        collection(db, 'syncedActivities'),
        where('ownerId', '==', u.uid)
      );
      unsubActivities = onSnapshot(
        qAct,
        (snap) => {
          const items = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ActivityItem, 'id'>),
          }));
          items.sort((a, b) => b.date.localeCompare(a.date));
          setActivities(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'syncedActivities')
      );

      const qWell = query(
        collection(db, 'wellnessLogs'),
        where('ownerId', '==', u.uid)
      );
      unsubWellness = onSnapshot(
        qWell,
        (snap) => {
          const items = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<WellnessItem, 'id'>),
          }));
          items.sort((a, b) => b.date.localeCompare(a.date));
          setWellness(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'wellnessLogs')
      );

      loadIntervalsStatus();
    });

    return () => {
      cleanup();
      unsubAuth();
    };
  }, [loadIntervalsStatus]);

  const handleSync = useCallback(async (forceConnected = false) => {
    const u = await ensureSignedIn();
    if (!u) return;
    if (!forceConnected && !intervals.connected) {
      setTab('settings');
      notify('Conecta primero tu API Key de Intervals.icu en Ajustes.', 'error');
      return;
    }
    setSyncing(true);
    try {
      const res = await apiFetch<{
        activitiesCount: number;
        stravaStubCount?: number;
        wellnessCount: number;
        oldestDate?: string | null;
        lastSyncAt: string;
      }>('/api/intervals/sync', { method: 'POST' });

      const lastSyncSummary = {
        activitiesCount: res.activitiesCount,
        stravaStubCount: res.stravaStubCount || 0,
        wellnessCount: res.wellnessCount,
        oldestDate: res.oldestDate || null,
      };
      setIntervals((prev) => ({
        ...prev,
        connected: true,
        lastSyncAt: res.lastSyncAt,
        lastSyncSummary,
      }));

      if (res.activitiesCount > 0) {
        const since = res.oldestDate
          ? ` (desde ${res.oldestDate.split('-').reverse().join('/')})`
          : '';
        notify(
          `Sincronizado: ${res.activitiesCount} actividades${since} y ${res.wellnessCount} días de salud.`
        );
      } else if ((res.stravaStubCount || 0) > 0) {
        notify(
          `Se detectaron ${res.stravaStubCount} actividades de Strava ocultas por la API de Intervals.icu. Importa tu historial directo desde HUAWEI Health → Download Old Data.`,
          'error'
        );
      } else {
        notify(
          '0 actividades devueltas por Intervals.icu. Entra en Settings → Connections → HUAWEI Health y pulsa "Download Old Data".',
          'error'
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error sincronizando', 'error');
    } finally {
      setSyncing(false);
    }
  }, [ensureSignedIn, intervals.connected, notify]);

  const handleConnectIntervals = useCallback(
    async (athleteId: string, apiKey: string) => {
      const u = await ensureSignedIn();
      if (!u) return;
      try {
        const res = await apiFetch<IntervalsStatus>('/api/integrations/intervals', {
          method: 'POST',
          body: JSON.stringify({ athleteId, apiKey }),
        });
        setIntervals({ ...res, lastSyncAt: null });
        notify(`Conectado con Intervals.icu (${res.athleteName || res.athleteId}). Sincronizando historial…`);
        await handleSync(true);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error al conectar', 'error');
        throw err;
      }
    },
    [ensureSignedIn, handleSync, notify]
  );

  const handleDisconnectIntervals = useCallback(async () => {
    const u = await ensureSignedIn();
    if (!u) return;
    try {
      await apiFetch('/api/integrations/intervals', { method: 'DELETE' });
      setIntervals({ connected: false, athleteId: '', keyLast4: '', lastSyncAt: null });
      notify('Conexión con Intervals.icu eliminada.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error desconectando', 'error');
    }
  }, [ensureSignedIn, notify]);

  const handlePushWorkout = useCallback(
    async (workout: PlannedWorkoutItem) => {
      const u = await ensureSignedIn();
      if (!u) return;
      if (!intervals.connected) {
        setTab('settings');
        notify('Conecta Intervals.icu para enviar entrenos al reloj.', 'error');
        return;
      }
      try {
        await apiFetch('/api/intervals/push-workouts', {
          method: 'POST',
          body: JSON.stringify({ workoutIds: [workout.id] }),
        });
        notify(`"${workout.title}" enviado a tu reloj.`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Error enviando al reloj', 'error');
      }
    },
    [ensureSignedIn, intervals.connected, notify]
  );

  const handlePushUpcoming = useCallback(async () => {
    const u = await ensureSignedIn();
    if (!u) return;
    if (!intervals.connected) {
      setTab('settings');
      notify('Conecta Intervals.icu para enviar tu plan al reloj.', 'error');
      return;
    }
    try {
      const today = todayIso();
      const endDate = addDays(today, 14);
      const res = await apiFetch<{ pushedCount: number }>('/api/intervals/push-workouts', {
        method: 'POST',
        body: JSON.stringify({ startDate: today, endDate }),
      });
      notify(`Enviadas ${res.pushedCount} sesiones a tu reloj (próximos 14 días).`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error enviando sesiones', 'error');
    }
  }, [ensureSignedIn, intervals.connected, notify]);

  const handleGeneratePlan = useCallback(
    async (
      config: PlanConfig,
      pushNext2Weeks: boolean
    ): Promise<{ ok: boolean; count: number; firstDate?: string; error?: string }> => {
      const u = await ensureSignedIn();
      if (!u) {
        const msg = 'Inicia sesión con Google para generar y guardar tu plan.';
        notify(msg, 'error');
        return { ok: false, count: 0, error: msg };
      }

      const safeConfig: PlanConfig = {
        ...config,
        raceName: (config.raceName.trim() || 'Media Maratón 21.1K').slice(0, 120),
        previousHalfTimeSec: Math.max(
          3600,
          Math.min(18000, Math.round(config.previousHalfTimeSec))
        ),
        weeklyDays: Math.max(3, Math.min(6, Math.round(config.weeklyDays))),
        longRunDay: Math.max(0, Math.min(6, Math.round(config.longRunDay))),
        currentWeeklyKm: Math.max(10, Math.min(150, Math.round(config.currentWeeklyKm))),
      };

      const generated = generateHalfMarathonPlan(safeConfig);
      const nowIso = new Date().toISOString();

      try {
        const nextProfile: AthleteProfileData = {
          ownerId: u.uid,
          displayName: (u.displayName || 'Corredor').slice(0, 100),
          raceName: safeConfig.raceName,
          raceDate: safeConfig.raceDate,
          previousHalfTimeSec: safeConfig.previousHalfTimeSec,
          vdot: Math.max(25, Math.min(85, generated.vdot)),
          weeklyDays: safeConfig.weeklyDays,
          longRunDay: safeConfig.longRunDay,
          currentWeeklyKm: safeConfig.currentWeeklyKm,
          planMethodology: safeConfig.methodology,
          updatedAt: nowIso,
        };
        await setDoc(doc(db, 'athleteProfiles', u.uid), nextProfile);
        setProfile(nextProfile);

        // Replace future uncompleted workouts in chunked batches (<=350 ops per batch)
        const today = todayIso();
        const twoWeeksOut = addDays(today, 14);
        const createdIds: string[] = [];
        type BatchOp =
          | { kind: 'delete'; ref: ReturnType<typeof doc> }
          | { kind: 'set'; ref: ReturnType<typeof doc>; data: Record<string, unknown> };

        const ops: BatchOp[] = [];
        for (const existing of planned) {
          if (
            existing.ownerId === u.uid &&
            !existing.id.startsWith('demo-') &&
            existing.date >= today &&
            !existing.completed
          ) {
            ops.push({ kind: 'delete', ref: doc(db, 'plannedWorkouts', existing.id) });
          }
        }
        for (const w of generated.workouts) {
          const ref = doc(collection(db, 'plannedWorkouts'));
          ops.push({
            kind: 'set',
            ref,
            data: {
              ownerId: u.uid,
              date: w.date,
              title: w.title.slice(0, 120),
              category: w.category,
              targetDistanceKm: w.targetDistanceKm,
              targetPaceMinSec: w.targetPaceMinSec,
              targetPaceMaxSec: w.targetPaceMaxSec,
              intervalsSyntax: w.intervalsSyntax.slice(0, 2000),
              notes: w.notes.slice(0, 1000),
              completed: false,
              syncedToIntervals: false,
              intervalsEventId: '',
              weekNumber: w.weekNumber,
              phase: w.phase,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          });
          if (w.date >= today && w.date <= twoWeeksOut) {
            createdIds.push(ref.id);
          }
        }

        const CHUNK_SIZE = 350;
        for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          const slice = ops.slice(i, i + CHUNK_SIZE);
          for (const op of slice) {
            if (op.kind === 'delete') batch.delete(op.ref);
            else batch.set(op.ref, op.data);
          }
          await batch.commit();
        }

        const firstDate = generated.workouts[0]?.date;

        if (pushNext2Weeks && intervals.connected && createdIds.length > 0) {
          try {
            await apiFetch('/api/intervals/push-workouts', {
              method: 'POST',
              body: JSON.stringify({ workoutIds: createdIds }),
            });
            notify(`Plan 21K generado (${generated.workouts.length} sesiones) y enviado a tu reloj.`);
          } catch (pushErr) {
            console.error('Error pushing generated workouts:', pushErr);
            notify(
              `Plan guardado (${generated.workouts.length} sesiones), pero falló el envío automático al reloj.`,
              'error'
            );
          }
        } else {
          notify(
            `Plan 21K generado: ${generated.workouts.length} sesiones (VDOT ${generated.vdot.toFixed(1)}).`
          );
        }

        return { ok: true, count: generated.workouts.length, firstDate };
      } catch (err) {
        const curUser = auth.currentUser;
        const errInfo = {
          error: err instanceof Error ? err.message : String(err),
          operationType: OperationType.WRITE,
          path: 'plannedWorkouts',
          authInfo: {
            userId: curUser?.uid ?? null,
            email: curUser?.email ?? null,
            emailVerified: curUser?.emailVerified ?? null,
            isAnonymous: curUser?.isAnonymous ?? null,
            tenantId: curUser?.tenantId ?? null,
            providerInfo:
              curUser?.providerData?.map((p) => ({
                providerId: p.providerId,
                email: p.email,
              })) || [],
          },
        };
        console.error('Firestore Error:', JSON.stringify(errInfo));
        const msg =
          err instanceof Error && err.message
            ? `No se pudo guardar el plan: ${err.message}`
            : 'No se pudo guardar el plan en tu cuenta. Inténtalo de nuevo.';
        notify(msg, 'error');
        return { ok: false, count: 0, error: msg };
      }
    },
    [ensureSignedIn, intervals.connected, notify, planned]
  );

  const handleSaveWorkout = useCallback(
    async (input: Partial<PlannedWorkoutItem> & { date: string; title: string }) => {
      const u = await ensureSignedIn();
      if (!u) return;
      const nowIso = new Date().toISOString();
      try {
        if (input.id && !input.id.startsWith('demo-')) {
          const existing = planned.find((p) => p.id === input.id);
          const payload = {
            ownerId: u.uid,
            date: input.date,
            title: input.title.slice(0, 120),
            category: input.category || existing?.category || 'easy',
            targetDistanceKm: Number(input.targetDistanceKm ?? existing?.targetDistanceKm ?? 8),
            targetPaceMinSec: Number(input.targetPaceMinSec ?? existing?.targetPaceMinSec ?? 300),
            targetPaceMaxSec: Number(input.targetPaceMaxSec ?? existing?.targetPaceMaxSec ?? 330),
            intervalsSyntax: (input.intervalsSyntax || existing?.intervalsSyntax || '- 30m Z2 Pace').slice(0, 2000),
            notes: (input.notes ?? existing?.notes ?? '').slice(0, 1000),
            completed: Boolean(input.completed ?? existing?.completed ?? false),
            syncedToIntervals: Boolean(existing?.syncedToIntervals ?? false),
            intervalsEventId: String(existing?.intervalsEventId || '').slice(0, 64),
            weekNumber: Number(existing?.weekNumber ?? 1),
            phase: existing?.phase || 'Custom',
            createdAt: existing?.createdAt || nowIso,
            updatedAt: nowIso,
          };
          await setDoc(doc(db, 'plannedWorkouts', input.id), payload);
          notify('Sesión actualizada.');
        } else {
          const ref = doc(collection(db, 'plannedWorkouts'));
          await setDoc(ref, {
            ownerId: u.uid,
            date: input.date,
            title: input.title.slice(0, 120),
            category: input.category || 'easy',
            targetDistanceKm: Number(input.targetDistanceKm ?? 8),
            targetPaceMinSec: Number(input.targetPaceMinSec ?? 300),
            targetPaceMaxSec: Number(input.targetPaceMaxSec ?? 330),
            intervalsSyntax: (input.intervalsSyntax || '- 8km Z2 Pace').slice(0, 2000),
            notes: (input.notes || '').slice(0, 1000),
            completed: false,
            syncedToIntervals: false,
            intervalsEventId: '',
            weekNumber: 1,
            phase: 'Custom',
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          notify('Sesión añadida al calendario.');
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'plannedWorkouts');
      }
    },
    [ensureSignedIn, notify, planned]
  );

  const handleDeleteWorkout = useCallback(
    async (workoutId: string) => {
      const u = await ensureSignedIn();
      if (!u) return;
      if (workoutId.startsWith('demo-')) return;
      try {
        await apiFetch(`/api/intervals/event/${encodeURIComponent(workoutId)}`, {
          method: 'DELETE',
        }).catch(() => {});
        await deleteDoc(doc(db, 'plannedWorkouts', workoutId));
        notify('Sesión eliminada.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `plannedWorkouts/${workoutId}`);
      }
    },
    [ensureSignedIn, notify]
  );

  const navItems: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
    { key: 'overview', label: 'Hoy', icon: <Activity size={17} /> },
    { key: 'pace', label: 'Ritmo', icon: <TrendingUp size={17} /> },
    { key: 'calendar', label: 'Calendario', icon: <CalendarDays size={17} /> },
    { key: 'settings', label: 'Ajustes', icon: <Settings size={17} /> },
  ];

  const standaloneUrl = typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M3 16.5L8.2 9.8L12.6 13.4L18.4 6.2L21 9.2" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="18.4" cy="6.2" r="2" fill="#14B8A6" />
            </svg>
          </div>
          <div>
            <div className="brand-title">Ritmo 21K</div>
            <div className="brand-sub">Media Maratón · GT 6</div>
          </div>
        </div>

        <nav className="desktop-nav" aria-label="Navegación principal">
          {navItems.map((item) => (
            <button
              key={item.key}
              className={`nav-pill ${tab === item.key ? 'active' : ''}`}
              onClick={() => setTab(item.key)}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>

        <div className="topbar-actions">
          {authReady && !user && (
            <button className="btn btn-primary btn-sm" onClick={ensureSignedIn}>
              <LogIn size={14} />
              Entrar
            </button>
          )}
          {user && (
            <button type="button" className="status-chip" onClick={() => setTab('settings')}>
              <span className={`status-dot ${intervals.connected ? 'connected' : ''}`} />
              <span>{intervals.connected ? 'Reloj activo' : 'Conectar reloj'}</span>
            </button>
          )}
        </div>
      </header>

      {toast && (
        <div className={`toast ${toast.kind}`} role="status">
          {toast.msg}
        </div>
      )}

      <main className="main-content">
        {authReady && !user && (
          <div className="preview-banner">
            <span>
              <strong>Vista previa interactiva:</strong> datos de ejemplo. Inicia sesión con Google para guardar tu plan y conectar tu reloj.
            </span>
            <div className="row-actions">
              {showBrowserFallback && (
                <a className="btn btn-sm" href={standaloneUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink size={14} />
                  Abrir en el navegador
                </a>
              )}
              <button className="btn btn-primary btn-sm" onClick={ensureSignedIn}>
                <LogIn size={14} />
                Iniciar sesión con Google
              </button>
            </div>
          </div>
        )}

        <div key={tab} className="view-enter">
          {tab === 'overview' && (
            <OverviewTab
              profile={profile}
              activities={activities}
              wellness={wellness}
              planned={planned}
              intervalsConnected={intervals.connected}
              syncing={syncing}
              onSync={() => handleSync()}
              onPushWorkout={handlePushWorkout}
              onGoToCalendar={() => setTab('calendar')}
              onGoToPace={() => setTab('pace')}
              onGoToSettings={() => setTab('settings')}
            />
          )}

          {tab === 'pace' && <PaceTab profile={profile} activities={activities} />}

          {tab === 'calendar' && (
            <CalendarTab
              profile={profile}
              planned={planned}
              activities={activities}
              intervalsConnected={intervals.connected}
              onGeneratePlan={handleGeneratePlan}
              onSaveWorkout={handleSaveWorkout}
              onDeleteWorkout={handleDeleteWorkout}
              onPushWorkout={handlePushWorkout}
              onPushUpcoming={handlePushUpcoming}
            />
          )}

          {tab === 'settings' && (
            <SettingsTab
              user={user}
              intervals={intervals}
              syncing={syncing}
              onSignIn={ensureSignedIn}
              onSignOut={signOutUser}
              onConnectIntervals={handleConnectIntervals}
              onDisconnectIntervals={handleDisconnectIntervals}
              onSync={() => handleSync()}
              onPushUpcoming={handlePushUpcoming}
            />
          )}
        </div>
      </main>

      <nav className="bottom-nav" aria-label="Navegación móvil">
        {navItems.map((item) => (
          <button
            key={item.key}
            className={`bottom-nav-btn ${tab === item.key ? 'active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
