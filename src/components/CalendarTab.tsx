import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActivityItem,
  AthleteProfileData,
  PlannedWorkoutItem,
} from '../lib/demoData';
import {
  METHODOLOGY_INFO,
  PlanConfig,
  PlanMethodology,
  WorkoutCategory,
  addDays,
  calculateVdot,
  daysBetween,
  formatDateEs,
  formatDuration,
  formatPace,
  getActivityMeta,
  getCategoryMeta,
  getPaceZones,
  isCrossfitActivity,
  isRunActivity,
  parseHalfMarathonTimeSec,
  todayIso,
} from '../lib/runningMath';

export interface GeneratePlanResult {
  ok: boolean;
  count: number;
  firstDate?: string;
  error?: string;
}

interface CalendarTabProps {
  profile: AthleteProfileData;
  planned: PlannedWorkoutItem[];
  activities: ActivityItem[];
  intervalsConnected: boolean;
  onGeneratePlan: (config: PlanConfig, pushNext2Weeks: boolean) => Promise<GeneratePlanResult>;
  onSaveWorkout: (workout: Partial<PlannedWorkoutItem> & { date: string; title: string }) => Promise<void>;
  onDeleteWorkout: (workoutId: string) => Promise<void>;
  onPushWorkout: (workout: PlannedWorkoutItem) => Promise<void>;
  onPushUpcoming: () => Promise<void>;
}

const DOW_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function secondsToHms(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const CalendarTab: React.FC<CalendarTabProps> = ({
  profile,
  planned,
  activities,
  intervalsConnected,
  onGeneratePlan,
  onSaveWorkout,
  onDeleteWorkout,
  onPushWorkout,
  onPushUpcoming,
}) => {
  const today = todayIso();
  const [cursor, setCursor] = useState(() => {
    const d = new Date(`${today}T12:00:00`);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [showGenerator, setShowGenerator] = useState(false);
  const [saving, setSaving] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  // Generator state
  const [genRaceName, setGenRaceName] = useState(profile.raceName);
  const [genRaceDate, setGenRaceDate] = useState(profile.raceDate);
  const [genPrevTime, setGenPrevTime] = useState(secondsToHms(profile.previousHalfTimeSec || 6180));
  const [genDays, setGenDays] = useState(profile.weeklyDays || 4);
  const [genLongDay, setGenLongDay] = useState(profile.longRunDay ?? 0);
  const [genKm, setGenKm] = useState(String(profile.currentWeeklyKm || 40));
  const [genMethod, setGenMethod] = useState<PlanMethodology>(profile.planMethodology || 'daniels');
  const [genAutoPush, setGenAutoPush] = useState(intervalsConnected);

  const openGenerator = () => {
    setGenRaceName(profile.raceName || 'Media Maratón 21.1K');
    const safeDate =
      profile.raceDate && /^\d{4}-\d{2}-\d{2}$/.test(profile.raceDate) && daysBetween(today, profile.raceDate) >= 7
        ? profile.raceDate
        : addDays(today, 84);
    setGenRaceDate(safeDate);
    setGenPrevTime(secondsToHms(profile.previousHalfTimeSec || 6180));
    setGenDays(profile.weeklyDays || 4);
    setGenLongDay(profile.longRunDay ?? 0);
    setGenKm(String(profile.currentWeeklyKm || 40));
    setGenMethod(profile.planMethodology || 'daniels');
    setGenAutoPush(intervalsConnected);
    setGenError(null);
    setShowGenerator(true);
  };

  // Editor state for selected day modal
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<WorkoutCategory>('easy');
  const [editKm, setEditKm] = useState('8');
  const [editNotes, setEditNotes] = useState('');
  const [editSyntax, setEditSyntax] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);

  const monthTitle = cursor.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

  const plannedByDate = useMemo(() => {
    const map = new Map<string, PlannedWorkoutItem[]>();
    for (const w of planned) {
      const list = map.get(w.date) || [];
      list.push(w);
      map.set(w.date, list);
    }
    return map;
  }, [planned]);

  const actualByDate = useMemo(() => {
    const map = new Map<string, ActivityItem[]>();
    for (const a of activities) {
      const list = map.get(a.date) || [];
      list.push(a);
      map.set(a.date, list);
    }
    return map;
  }, [activities]);

  const weeks = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const gridStart = new Date(year, month, 1 - startOffset);

    const rows: Array<Array<{ date: string; day: number; inMonth: boolean }>> = [];
    for (let w = 0; w < 6; w++) {
      const row: Array<{ date: string; day: number; inMonth: boolean }> = [];
      for (let d = 0; d < 7; d++) {
        const cur = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + w * 7 + d);
        const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
        row.push({ date: iso, day: cur.getDate(), inMonth: cur.getMonth() === month });
      }
      if (row.some((c) => c.inMonth) || w < 5) {
        rows.push(row);
      }
    }
    return rows;
  }, [cursor]);

  const openDay = (date: string) => {
    setSelectedDate(date);
    setIsEditing(false);
    setEditingId(null);
  };

  const startEdit = (w: PlannedWorkoutItem) => {
    setEditingId(w.id);
    setEditDate(w.date);
    setEditTitle(w.title);
    setEditCategory(w.category);
    setEditKm(String(w.targetDistanceKm));
    setEditNotes(w.notes);
    setEditSyntax(w.intervalsSyntax);
    setIsEditing(true);
  };

  const startNew = (date: string) => {
    const z = getPaceZones(profile.vdot || 44);
    setEditingId(null);
    setEditDate(date);
    setEditTitle('Rodaje suave 8 km');
    setEditCategory('easy');
    setEditKm('8');
    setEditNotes('Ritmo cómodo y controlado en Z2.');
    setEditSyntax(`Bloque aeróbico\n- 8km ${formatPace(z.easyMin)}-${formatPace(z.easyMax)}/km Pace intensity=active`);
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!editTitle.trim() || !editDate) return;
    setSaving(true);
    try {
      const z = getPaceZones(profile.vdot || 44);
      await onSaveWorkout({
        id: editingId || undefined,
        date: editDate,
        title: editTitle.trim(),
        category: editCategory,
        targetDistanceKm: Math.max(0, Number(editKm) || 0),
        targetPaceMinSec: editCategory === 'tempo' ? z.threshold : editCategory === 'intervals' ? z.interval : z.easyMin,
        targetPaceMaxSec: editCategory === 'tempo' ? z.halfMarathon : editCategory === 'intervals' ? z.interval + 8 : z.easyMax,
        intervalsSyntax: editSyntax.trim() || `- ${Math.max(1, Number(editKm) || 6)}km Z2 Pace`,
        notes: editNotes.trim(),
      });
      setIsEditing(false);
      setSelectedDate(editDate);
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenError(null);

    if (!genRaceDate || !/^\d{4}-\d{2}-\d{2}$/.test(genRaceDate) || daysBetween(today, genRaceDate) < 7) {
      setGenError('La fecha objetivo debe ser al menos dentro de 7 días.');
      return;
    }

    const prevSec = parseHalfMarathonTimeSec(genPrevTime);
    if (!prevSec || prevSec < 3600 || prevSec > 18000) {
      setGenError('Introduce una marca de 21K entre 1:00:00 y 5:00:00 (por ejemplo, 1:45:00 o 1:45).');
      return;
    }

    const kmVal = Number(genKm);
    if (!Number.isFinite(kmVal) || kmVal < 10 || kmVal > 150) {
      setGenError('Los kilómetros semanales actuales deben estar entre 10 y 150 km.');
      return;
    }

    setSaving(true);
    try {
      const res = await onGeneratePlan(
        {
          raceName: genRaceName.trim() || 'Media Maratón 21.1K',
          raceDate: genRaceDate,
          previousHalfTimeSec: prevSec,
          weeklyDays: genDays,
          longRunDay: genLongDay,
          currentWeeklyKm: Math.round(kmVal),
          methodology: genMethod,
        },
        genAutoPush
      );
      if (res && res.ok) {
        setShowGenerator(false);
        if (res.firstDate && /^\d{4}-\d{2}-\d{2}$/.test(res.firstDate)) {
          const d = new Date(`${res.firstDate}T12:00:00`);
          setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
        }
      } else {
        setGenError(res?.error || 'No se pudo generar el plan. Revisa tu conexión e inténtalo de nuevo.');
      }
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Error inesperado al generar el plan.');
    } finally {
      setSaving(false);
    }
  };

  const previewVdot = calculateVdot(
    21097.5,
    parseHalfMarathonTimeSec(genPrevTime) || profile.previousHalfTimeSec || 6180
  );
  const previewZones = getPaceZones(previewVdot);

  const selectedPlanned = selectedDate ? plannedByDate.get(selectedDate) || [] : [];
  const selectedActual = selectedDate ? actualByDate.get(selectedDate) || [] : [];

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Calendario interactivo</h1>
          <p className="page-subtitle">
            Planifica tus sesiones, edita días y envíalas estructuradas a tu reloj.
          </p>
        </div>
        <div className="row-actions">
          <button className="btn btn-sm" onClick={onPushUpcoming}>
            <Send size={14} />
            Enviar próximas 2 sem.
          </button>
          <button className="btn btn-primary btn-sm" onClick={openGenerator}>
            <Sparkles size={14} />
            Generar plan 21K
          </button>
        </div>
      </div>

      <section className="card">
        <div className="calendar-controls">
          <div className="calendar-month-nav">
            <button
              className="btn btn-icon btn-sm"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
              aria-label="Mes anterior"
            >
              <ChevronLeft size={16} />
            </button>
            <div className="calendar-month-title">{monthTitle}</div>
            <button
              className="btn btn-icon btn-sm"
              onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
              aria-label="Mes siguiente"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="row-actions">
            <button
              className="btn btn-sm"
              onClick={() => {
                const d = new Date(`${today}T12:00:00`);
                setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
              }}
            >
              Hoy
            </button>
          </div>
        </div>

        <div className="calendar-scroll">
          <div className="calendar-grid">
            {DOW_LABELS.map((d) => (
              <div key={d} className="cal-dow">{d}</div>
            ))}
            <div className="cal-dow cal-week-col">Total</div>

            {weeks.map((row, wIdx) => {
              const weekPlanKm = row.reduce((sum, cell) => {
                const ws = plannedByDate.get(cell.date) || [];
                return sum + ws.reduce((s, w) => s + (w.category === 'rest' ? 0 : w.targetDistanceKm), 0);
              }, 0);
              const weekActKm = row.reduce((sum, cell) => {
                const as = actualByDate.get(cell.date) || [];
                return sum + as.reduce((s, a) => s + (isRunActivity(a.type) ? a.distanceMeters / 1000 : 0), 0);
              }, 0);
              const weekCrossfitCount = row.reduce((sum, cell) => {
                const as = actualByDate.get(cell.date) || [];
                return sum + as.filter((a) => isCrossfitActivity(a.type, a.name)).length;
              }, 0);

              return (
                <React.Fragment key={wIdx}>
                  {row.map((cell) => {
                    const cellPlans = plannedByDate.get(cell.date) || [];
                    const cellActs = actualByDate.get(cell.date) || [];
                    const cellRuns = cellActs.filter((a) => isRunActivity(a.type));
                    const cellOthers = cellActs.filter((a) => !isRunActivity(a.type));
                    const primaryPlan = cellPlans[0];
                    const primaryMeta = primaryPlan ? getCategoryMeta(primaryPlan.category) : null;
                    const actKm = cellRuns.reduce((s, a) => s + a.distanceMeters / 1000, 0);
                    const otherMeta = cellOthers[0] ? getActivityMeta(cellOthers[0].type, cellOthers[0].name) : null;
                    const isToday = cell.date === today;

                    return (
                      <button
                        key={cell.date}
                        type="button"
                        className={`cal-cell ${cell.inMonth ? '' : 'outside'} ${isToday ? 'today' : ''}`}
                        onClick={() => openDay(cell.date)}
                      >
                        <div className="cal-day-row">
                          <span className="cal-day-num">{cell.day}</span>
                          {actKm > 0 && <span className="cal-actual-pill">{actKm.toFixed(1)}</span>}
                          {actKm <= 0 && otherMeta && (
                            <span className="cal-actual-pill" style={{ color: otherMeta.color }}>
                              {otherMeta.shortLabel}
                            </span>
                          )}
                        </div>

                        {cellPlans.slice(0, 2).map((w) => {
                          const meta = getCategoryMeta(w.category);
                          return (
                            <div
                              key={w.id}
                              className="cal-workout-chip"
                              style={{ background: meta.bg, borderLeft: `3px solid ${meta.color}` }}
                            >
                              <span className="cal-workout-title">{w.title}</span>
                              <span className="cal-workout-meta">
                                {w.targetDistanceKm.toFixed(1)} km
                                {w.completed ? ' · ✓' : w.syncedToIntervals ? ' · Reloj' : ''}
                              </span>
                            </div>
                          );
                        })}

                        {cellOthers.slice(0, 1).map((a) => {
                          const meta = getActivityMeta(a.type, a.name);
                          return (
                            <div
                              key={a.id}
                              className="cal-workout-chip"
                              style={{ background: meta.bg, borderLeft: `3px solid ${meta.color}` }}
                            >
                              <span className="cal-workout-title">{a.name}</span>
                              <span className="cal-workout-meta">
                                {formatDuration(a.movingTimeSec)}
                                {a.calories > 0 ? ` · ${Math.round(a.calories)} kcal` : ''}
                              </span>
                            </div>
                          );
                        })}

                        {(primaryMeta || actKm > 0 || otherMeta) && (
                          <div className="cal-mobile-dot">
                            <span
                              className="dot"
                              style={{
                                background:
                                  actKm > 0
                                    ? 'var(--teal)'
                                    : otherMeta
                                      ? otherMeta.color
                                      : primaryMeta?.color,
                              }}
                            />
                            <span className="cal-mobile-km">
                              {actKm > 0
                                ? `${actKm.toFixed(0)}k`
                                : otherMeta
                                  ? otherMeta.shortLabel
                                  : primaryPlan
                                    ? `${primaryPlan.targetDistanceKm.toFixed(0)}k`
                                    : ''}
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}

                  <div className="cal-week-col">
                    <strong>{weekPlanKm > 0 ? `${Math.round(weekPlanKm)} km` : '—'}</strong>
                    {weekActKm > 0 && (
                      <span style={{ color: 'var(--teal)', fontSize: '0.68rem' }}>
                        {weekActKm.toFixed(1)} reales
                      </span>
                    )}
                    {weekCrossfitCount > 0 && (
                      <span style={{ color: 'var(--sky)', fontSize: '0.67rem' }}>
                        {weekCrossfitCount} CF
                      </span>
                    )}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </section>

      {/* Legend */}
      <div className="row-actions" style={{ gap: 10 }}>
        {(['easy', 'long', 'tempo', 'intervals', 'race'] as WorkoutCategory[]).map((cat) => {
          const meta = getCategoryMeta(cat);
          return (
            <span key={cat} className="badge" style={{ background: meta.bg, color: meta.color, borderColor: 'transparent' }}>
              {meta.label}
            </span>
          );
        })}
        <span className="badge" style={{ background: 'rgba(56, 189, 248, 0.15)', color: '#38BDF8', borderColor: 'transparent' }}>
          CrossFit / Fuerza
        </span>
      </div>

      {/* Day Detail / Editor Modal */}
      {selectedDate && (
        <div className="modal-backdrop" onClick={() => setSelectedDate(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div className="eyebrow">Detalle del día</div>
                <h2 className="modal-title" style={{ textTransform: 'capitalize' }}>
                  {formatDateEs(selectedDate, { weekday: 'long', day: 'numeric', month: 'long' })}
                </h2>
              </div>
              <button className="btn btn-icon btn-sm" onClick={() => setSelectedDate(null)} aria-label="Cerrar">
                <X size={16} />
              </button>
            </div>

            {isEditing ? (
              <div className="stack-md">
                <div className="field">
                  <label>Título de la sesión</label>
                  <input className="input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} maxLength={120} />
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label>Tipo</label>
                    <select className="select" value={editCategory} onChange={(e) => setEditCategory(e.target.value as WorkoutCategory)}>
                      <option value="easy">Rodaje suave</option>
                      <option value="recovery">Recuperación</option>
                      <option value="long">Tirada larga</option>
                      <option value="tempo">Tempo / Umbral</option>
                      <option value="intervals">Series VO₂</option>
                      <option value="race">Carrera 21K</option>
                      <option value="rest">Descanso</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Distancia (km)</label>
                    <input className="input" type="number" step="0.5" min="0" max="50" value={editKm} onChange={(e) => setEditKm(e.target.value)} />
                  </div>
                </div>
                <div className="field">
                  <label>Mover a fecha</label>
                  <input className="input" type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
                </div>
                <div className="field">
                  <label>Estructura Intervals.icu (para tu reloj)</label>
                  <textarea className="textarea" value={editSyntax} onChange={(e) => setEditSyntax(e.target.value)} maxLength={2000} />
                </div>
                <div className="field">
                  <label>Notas</label>
                  <input className="input" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} maxLength={1000} />
                </div>
                <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn btn-sm" onClick={() => setIsEditing(false)}>Cancelar</button>
                  <button className="btn btn-primary btn-sm" disabled={saving} onClick={handleSaveEdit}>
                    {saving ? 'Guardando…' : 'Guardar sesión'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="stack-md">
                {selectedActual.length > 0 && (
                  <div className="stack-md">
                    <div className="eyebrow">Actividad registrada</div>
                    {selectedActual.map((a) => {
                      const meta = getActivityMeta(a.type, a.name);
                      const isRun = meta.kind === 'run';
                      const pausedSec = a.pausedTimeSec || 0;
                      return (
                        <div key={a.id} className="card" style={{ padding: 14, background: 'var(--bg)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <strong>{a.name}</strong>
                            <span
                              className="badge"
                              style={{ background: meta.bg, color: meta.color, borderColor: 'transparent' }}
                            >
                              {meta.label}
                            </span>
                          </div>
                          {isRun ? (
                            <div className="stat-label tabular" style={{ marginTop: 6 }}>
                              {(a.distanceMeters / 1000).toFixed(2)} km · {formatPace(a.avgPaceSecPerKm)}/km · {formatDuration(a.movingTimeSec)}
                              {pausedSec >= 10 ? ` (pausa ${formatDuration(pausedSec)})` : ''}
                              {a.avgHr > 0 ? ` · ${Math.round(a.avgHr)} bpm` : ''}
                            </div>
                          ) : (
                            <div className="stat-label tabular" style={{ marginTop: 6 }}>
                              {formatDuration(a.movingTimeSec)}
                              {pausedSec >= 10 ? ` (pausa ${formatDuration(pausedSec)})` : ''}
                              {a.avgHr > 0 ? ` · ${Math.round(a.avgHr)}${a.maxHr > 0 ? `/${Math.round(a.maxHr)}` : ''} bpm` : ''}
                              {a.calories > 0 ? ` · ${Math.round(a.calories)} kcal` : ''}
                              {a.trainingLoad > 0 ? ` · Carga ${Math.round(a.trainingLoad)}` : ''}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {selectedPlanned.length > 0 ? (
                  selectedPlanned.map((w) => {
                    const meta = getCategoryMeta(w.category);
                    return (
                      <div key={w.id} className="stack-md" style={{ padding: 14, background: 'var(--bg)', borderRadius: 14, border: '1px solid var(--border)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span className="badge" style={{ background: meta.bg, color: meta.color, borderColor: 'transparent' }}>
                            {meta.label} · {w.phase}
                          </span>
                          {w.syncedToIntervals && <span className="badge badge-teal">En reloj ✓</span>}
                        </div>

                        <div>
                          <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.15rem', fontWeight: 700 }}>{w.title}</div>
                          <div className="stat-label" style={{ marginTop: 4 }}>
                            {w.targetDistanceKm.toFixed(1)} km · Objetivo{' '}
                            <span className="mono" style={{ color: 'var(--text-primary)' }}>
                              {formatPace(w.targetPaceMinSec)}–{formatPace(w.targetPaceMaxSec)}/km
                            </span>
                          </div>
                        </div>

                        {w.notes && (
                          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                            {w.notes}
                          </p>
                        )}

                        <div className="syntax-box">{w.intervalsSyntax}</div>

                        <div className="row-actions">
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => onPushWorkout(w)}
                          >
                            <Send size={14} />
                            {w.syncedToIntervals ? 'Reenviar al reloj' : 'Enviar al reloj'}
                          </button>
                          <button
                            className="btn btn-teal btn-sm"
                            onClick={() => onSaveWorkout({ ...w, completed: !w.completed })}
                          >
                            <CheckCircle2 size={14} />
                            {w.completed ? 'Completada' : 'Marcar hecha'}
                          </button>
                          <button className="btn btn-sm" onClick={() => startEdit(w)}>
                            Editar
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={async () => {
                              await onDeleteWorkout(w.id);
                              setSelectedDate(null);
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="empty-state" style={{ padding: '16px 8px' }}>
                    Día sin sesión planificada.
                  </div>
                )}

                <button className="btn" onClick={() => startNew(selectedDate)}>
                  <Plus size={15} />
                  Añadir sesión este día
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Plan Generator Modal */}
      {showGenerator && (
        <div className="modal-backdrop" onClick={() => setShowGenerator(false)}>
          <form className="modal-panel stack-md" onClick={(e) => e.stopPropagation()} onSubmit={handleGenerateSubmit} noValidate>
            <div className="modal-header" style={{ marginBottom: 4 }}>
              <div>
                <div className="eyebrow">Motor VDOT & Periodización</div>
                <h2 className="modal-title">Generar plan Media Maratón</h2>
              </div>
              <button type="button" className="btn btn-icon btn-sm" onClick={() => setShowGenerator(false)} aria-label="Cerrar">
                <X size={16} />
              </button>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Nombre de la carrera</label>
                <input className="input" value={genRaceName} onChange={(e) => setGenRaceName(e.target.value)} maxLength={120} />
              </div>
              <div className="field">
                <label>Fecha objetivo (21.1K)</label>
                <input className="input" type="date" min={addDays(today, 7)} value={genRaceDate} onChange={(e) => setGenRaceDate(e.target.value)} />
              </div>
            </div>

            <div className="grid-3">
              <div className="field">
                <label>Marca previa 21K (ej. 1:45:00 o 1:45)</label>
                <input className="input mono" value={genPrevTime} onChange={(e) => setGenPrevTime(e.target.value)} placeholder="1:45:00" />
              </div>
              <div className="field">
                <label>Km semanales actuales</label>
                <input className="input" type="number" min="10" max="150" value={genKm} onChange={(e) => setGenKm(e.target.value)} />
              </div>
              <div className="field">
                <label>Días / semana</label>
                <select className="select" value={genDays} onChange={(e) => setGenDays(Number(e.target.value))}>
                  <option value={3}>3 días</option>
                  <option value={4}>4 días</option>
                  <option value={5}>5 días</option>
                  <option value={6}>6 días</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label>Día de tirada larga</label>
              <select className="select" value={genLongDay} onChange={(e) => setGenLongDay(Number(e.target.value))}>
                <option value={0}>Domingo</option>
                <option value={6}>Sábado</option>
              </select>
            </div>

            <div className="field">
              <label>Metodología</label>
              <div className="stack-md" style={{ gap: 8 }}>
                {(Object.keys(METHODOLOGY_INFO) as PlanMethodology[]).map((key) => {
                  const info = METHODOLOGY_INFO[key];
                  return (
                    <button
                      type="button"
                      key={key}
                      className={`method-option ${genMethod === key ? 'selected' : ''}`}
                      onClick={() => setGenMethod(key)}
                    >
                      <span className="method-name">{info.name}</span>
                      <span className="method-src">{info.source}</span>
                      <span className="method-desc">{info.summary}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--border)', fontSize: '0.8rem' }}>
              <strong>Vista previa VDOT {previewVdot.toFixed(1)}:</strong>{' '}
              <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                Suave {formatPace(previewZones.easyMin)}–{formatPace(previewZones.easyMax)} · 21K {formatPace(previewZones.halfMarathon)} · Umbral {formatPace(previewZones.threshold)} · Series {formatPace(previewZones.interval)}
              </span>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.84rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={genAutoPush}
                onChange={(e) => setGenAutoPush(e.target.checked)}
              />
              Enviar automáticamente las próximas 2 semanas a mi reloj (Intervals.icu)
            </label>

            {genError && (
              <div
                role="alert"
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: '1px solid rgba(244, 63, 94, 0.45)',
                  background: 'rgba(244, 63, 94, 0.12)',
                  color: '#fecdd3',
                  fontSize: '0.82rem',
                  lineHeight: 1.4,
                }}
              >
                {genError}
              </div>
            )}

            <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setShowGenerator(false)}>Cancelar</button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Sparkles size={15} />
                {saving ? 'Generando…' : 'Crear y guardar plan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
