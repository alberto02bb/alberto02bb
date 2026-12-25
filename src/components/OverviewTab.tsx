import React from 'react';
import {
  Activity,
  CalendarDays,
  Dumbbell,
  Flame,
  HeartPulse,
  Moon,
  Mountain,
  RefreshCw,
  Send,
  Timer,
  TrendingUp,
  Watch,
  Zap,
} from 'lucide-react';
import type {
  ActivityItem,
  AthleteProfileData,
  PlannedWorkoutItem,
  WellnessItem,
} from '../lib/demoData';
import {
  addDays,
  daysBetween,
  formatDateEs,
  formatDuration,
  formatPace,
  getActivityMeta,
  getCategoryMeta,
  getRacePredictions,
  isCrossfitActivity,
  isRunActivity,
  todayIso,
} from '../lib/runningMath';

interface OverviewTabProps {
  profile: AthleteProfileData;
  activities: ActivityItem[];
  wellness: WellnessItem[];
  planned: PlannedWorkoutItem[];
  intervalsConnected: boolean;
  syncing: boolean;
  onSync: () => void;
  onPushWorkout: (workout: PlannedWorkoutItem) => void;
  onGoToCalendar: () => void;
  onGoToPace: () => void;
  onGoToSettings: () => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  profile,
  activities,
  wellness,
  planned,
  intervalsConnected,
  syncing,
  onSync,
  onPushWorkout,
  onGoToCalendar,
  onGoToPace,
  onGoToSettings,
}) => {
  const today = todayIso();
  const runningActivities = activities.filter((a) => isRunActivity(a.type));
  const crossfitActivities = activities.filter((a) => isCrossfitActivity(a.type, a.name));
  const lastRun = runningActivities[0] || activities[0] || null;
  const lastRunIsRun = lastRun ? isRunActivity(lastRun.type) : false;
  const lastRunMeta = lastRun ? getActivityMeta(lastRun.type, lastRun.name) : null;
  const lastCrossfit = crossfitActivities[0] || null;
  const latestWellness = wellness[0] || null;

  const daysToRace = Math.max(0, daysBetween(today, profile.raceDate));
  const preds = getRacePredictions(profile.vdot || 44);

  // Current week range (Monday..Sunday)
  const nowObj = new Date(`${today}T12:00:00`);
  const monOffset = (nowObj.getDay() + 6) % 7;
  const weekStart = addDays(today, -monOffset);
  const weekEnd = addDays(weekStart, 6);

  const weekPlannedKm = planned
    .filter((w) => w.date >= weekStart && w.date <= weekEnd && w.category !== 'rest')
    .reduce((sum, w) => sum + (Number(w.targetDistanceKm) || 0), 0);

  const weekActualKm = runningActivities
    .filter((a) => a.date >= weekStart && a.date <= weekEnd)
    .reduce((sum, a) => sum + (Number(a.distanceMeters) || 0) / 1000, 0);

  const weekCrossfit = crossfitActivities.filter((a) => a.date >= weekStart && a.date <= weekEnd);
  const weekCrossfitMin = Math.round(
    weekCrossfit.reduce((sum, a) => sum + (Number(a.movingTimeSec) || 0), 0) / 60
  );

  const weekPct = weekPlannedKm > 0 ? Math.min(100, Math.round((weekActualKm / weekPlannedKm) * 100)) : 0;

  const matchedPlanForLastRun = lastRun && lastRunIsRun
    ? planned.find((w) => w.date === lastRun.date && w.category !== 'rest')
    : undefined;

  const nextWorkout = planned.find((w) => w.date >= today && !w.completed && w.category !== 'rest') || null;
  const nextMeta = nextWorkout ? getCategoryMeta(nextWorkout.category) : null;

  const formScore =
    latestWellness && latestWellness.ctl > 0
      ? Math.round(latestWellness.ctl - latestWellness.atl)
      : null;

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Resumen de hoy</h1>
          <p className="page-subtitle">
            {profile.raceName} · Faltan{' '}
            <strong style={{ color: 'var(--amber)' }} className="tabular">
              {daysToRace} días
            </strong>
          </p>
        </div>
        <div className="row-actions">
          {intervalsConnected ? (
            <button className="btn btn-sm" onClick={onSync} disabled={syncing}>
              <RefreshCw size={15} className={syncing ? 'spin' : ''} />
              {syncing ? 'Sincronizando…' : 'Sincronizar reloj'}
            </button>
          ) : (
            <button className="btn btn-sm" onClick={onGoToSettings}>
              <Watch size={15} />
              Conectar reloj
            </button>
          )}
        </div>
      </div>

      {/* HERO: Último ejercicio */}
      <section className="card card-hero hero-run">
        {lastRun ? (
          <>
            <div className="hero-top">
              <div>
                <div className="eyebrow">Último ejercicio · {formatDateEs(lastRun.date, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
                <h2 className="hero-run-title">{lastRun.name}</h2>
              </div>
              <div className="row-actions">
                <span
                  className="badge"
                  style={
                    lastRunMeta
                      ? { background: lastRunMeta.bg, color: lastRunMeta.color, borderColor: 'transparent' }
                      : undefined
                  }
                >
                  {lastRunMeta?.label || lastRun.type}
                </span>
                {matchedPlanForLastRun && (
                  <span className="badge badge-amber">
                    Plan: {matchedPlanForLastRun.targetDistanceKm.toFixed(1)} km
                  </span>
                )}
              </div>
            </div>

            {lastRunIsRun ? (
              <>
                <div className="hero-primary-metrics">
                  <div>
                    <div className="metric-big-label">Distancia</div>
                    <div className="metric-big-value">
                      {(lastRun.distanceMeters / 1000).toFixed(2)}
                      <span className="metric-big-unit">km</span>
                    </div>
                  </div>
                  <div>
                    <div className="metric-big-label">Ritmo activo</div>
                    <div className="metric-big-value" style={{ color: 'var(--amber)' }}>
                      {formatPace(lastRun.avgPaceSecPerKm)}
                      <span className="metric-big-unit">/km</span>
                    </div>
                  </div>
                  <div>
                    <div className="metric-big-label">Tiempo activo</div>
                    <div className="metric-big-value">{formatDuration(lastRun.movingTimeSec)}</div>
                    {(lastRun.pausedTimeSec || 0) >= 10 && (
                      <div className="stat-label tabular" style={{ marginTop: 4 }}>
                        Pausas: {formatDuration(lastRun.pausedTimeSec || 0)} · Total:{' '}
                        {formatDuration(
                          lastRun.elapsedTimeSec || lastRun.movingTimeSec + (lastRun.pausedTimeSec || 0)
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="hero-secondary-strip">
                  <div className="stat-item">
                    <span className="stat-label">Pulso medio / máx</span>
                    <span className="stat-value">
                      {lastRun.avgHr > 0 ? `${Math.round(lastRun.avgHr)} / ${Math.round(lastRun.maxHr || lastRun.avgHr)} bpm` : '—'}
                    </span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-label">Desnivel +</span>
                    <span className="stat-value">
                      <Mountain size={13} style={{ display: 'inline', marginRight: 4, color: 'var(--text-muted)' }} />
                      {Math.round(lastRun.elevationGain || 0)} m
                    </span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-label">Cadencia</span>
                    <span className="stat-value">
                      {lastRun.cadence > 0 ? `${Math.round(lastRun.cadence)} spm` : '—'}
                    </span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-label">Carga entreno</span>
                    <span className="stat-value">
                      <Zap size={13} style={{ display: 'inline', marginRight: 4, color: 'var(--amber)' }} />
                      {Math.round(lastRun.trainingLoad || 0)}
                    </span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-label">VO₂ max</span>
                    <span className="stat-value">
                      {lastRun.vo2max > 0 ? lastRun.vo2max : latestWellness?.vo2max || '—'}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <div className="hero-primary-metrics">
                <div>
                  <div className="metric-big-label">Tiempo activo</div>
                  <div className="metric-big-value">{formatDuration(lastRun.movingTimeSec)}</div>
                </div>
                <div>
                  <div className="metric-big-label">Pulso medio</div>
                  <div className="metric-big-value" style={{ color: 'var(--sky)' }}>
                    {lastRun.avgHr > 0 ? Math.round(lastRun.avgHr) : '—'}
                    <span className="metric-big-unit">bpm</span>
                  </div>
                </div>
                <div>
                  <div className="metric-big-label">Calorías</div>
                  <div className="metric-big-value" style={{ color: 'var(--amber)' }}>
                    {lastRun.calories > 0 ? Math.round(lastRun.calories) : '—'}
                    <span className="metric-big-unit">kcal</span>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : intervalsConnected ? (
          <div className="empty-state" style={{ textAlign: 'left', padding: '8px 4px' }}>
            <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>
              Tu reloj está conectado, pero aún no llegan entrenamientos antiguos desde Intervals.icu
            </div>
            <ul className="checklist">
              <li>
                <span className="step-num">1</span>
                <span>
                  En <strong>Intervals.icu → Settings → Connections → HUAWEI Health</strong>, pulsa{' '}
                  <strong>Download Old Data</strong> (importa hasta 1 año de historial desde Huawei Salud; puede tardar un par de minutos).
                </span>
              </li>
              <li>
                <span className="step-num">2</span>
                <span>
                  Comprueba que tus sesiones ya aparecen en el calendario de <strong>Intervals.icu</strong> y que no vengan únicamente de <strong>Strava</strong> (Strava bloquea la exportación de actividades a terceros por API).
                </span>
              </li>
            </ul>
            <div className="row-actions" style={{ marginTop: 14 }}>
              <button className="btn btn-primary btn-sm" onClick={onSync} disabled={syncing}>
                <RefreshCw size={14} className={syncing ? 'spin' : ''} />
                {syncing ? 'Sincronizando…' : 'Volver a sincronizar'}
              </button>
              <button className="btn btn-sm" onClick={onGoToSettings}>
                Ver detalles en Ajustes
              </button>
            </div>
          </div>
        ) : (
          <div className="empty-state">
            Aún no hay carreras registradas. Conecta tu reloj en Ajustes y pulsa Sincronizar.
          </div>
        )}
      </section>

      {/* Latest CrossFit / Strength card */}
      {lastCrossfit && lastRunIsRun && (
        <section className="card card-crossfit">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="icon-well sky" style={{ width: 38, height: 38, borderRadius: 11 }}>
                <Dumbbell size={18} />
              </span>
              <div>
                <div className="eyebrow" style={{ color: 'var(--sky)' }}>
                  Último CrossFit / Fuerza · {formatDateEs(lastCrossfit.date, { weekday: 'short', day: 'numeric', month: 'short' })}
                </div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.14rem', fontWeight: 700, letterSpacing: '-0.02em', marginTop: 2 }}>
                  {lastCrossfit.name}
                </div>
              </div>
            </div>

            <div className="row-actions" style={{ gap: 22 }}>
              <div className="stat-item">
                <span className="stat-label">Duración</span>
                <span className="stat-value">{formatDuration(lastCrossfit.movingTimeSec)}</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Pulso med / máx</span>
                <span className="stat-value">
                  {lastCrossfit.avgHr > 0
                    ? `${Math.round(lastCrossfit.avgHr)} / ${Math.round(lastCrossfit.maxHr || lastCrossfit.avgHr)}`
                    : '—'}
                </span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Calorías</span>
                <span className="stat-value">
                  <Flame size={13} style={{ display: 'inline', marginRight: 3, color: 'var(--amber)' }} />
                  {lastCrossfit.calories > 0 ? `${Math.round(lastCrossfit.calories)} kcal` : '—'}
                </span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Carga</span>
                <span className="stat-value">{Math.round(lastCrossfit.trainingLoad || 0) || '—'}</span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Recovery & Form strip */}
      <section className="grid-4">
        <div className="card kpi-card">
          <div className="kpi-top">
            <span className="metric-big-label" style={{ marginBottom: 0 }}>Sueño</span>
            <span className="icon-well sky"><Moon size={15} /></span>
          </div>
          <div>
            <div className="metric-big-value" style={{ fontSize: '1.55rem' }}>
              {latestWellness && latestWellness.sleepSecs > 0
                ? `${Math.floor(latestWellness.sleepSecs / 3600)}h ${Math.round((latestWellness.sleepSecs % 3600) / 60)}m`
                : '—'}
            </div>
            <div className="stat-label" style={{ marginTop: 4 }}>
              {latestWellness?.sleepScore ? `Puntuación ${latestWellness.sleepScore}/100` : 'Sincronizado del reloj'}
            </div>
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-top">
            <span className="metric-big-label" style={{ marginBottom: 0 }}>FC reposo</span>
            <span className="icon-well coral"><HeartPulse size={15} /></span>
          </div>
          <div>
            <div className="metric-big-value" style={{ fontSize: '1.55rem' }}>
              {latestWellness && latestWellness.restingHR > 0 ? latestWellness.restingHR : '—'}
              <span className="metric-big-unit">bpm</span>
            </div>
            <div className="stat-label" style={{ marginTop: 4 }}>
              {latestWellness?.hrv ? `VFC ${Math.round(latestWellness.hrv)} ms` : 'Sin VFC hoy'}
            </div>
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-top">
            <span className="metric-big-label" style={{ marginBottom: 0 }}>Forma (TSB)</span>
            <span className="icon-well teal"><Activity size={15} /></span>
          </div>
          <div>
            <div className="metric-big-value" style={{ fontSize: '1.55rem' }}>
              {formScore !== null ? (formScore > 0 ? `+${formScore}` : formScore) : '—'}
            </div>
            <div className="stat-label" style={{ marginTop: 4 }}>
              {latestWellness?.ctl
                ? `CTL ${Math.round(latestWellness.ctl)} · ATL ${Math.round(latestWellness.atl)}`
                : 'Calculado tras sincronizar'}
            </div>
          </div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-top">
            <span className="metric-big-label" style={{ marginBottom: 0 }}>Predicción 21K</span>
            <span className="icon-well amber"><Timer size={15} /></span>
          </div>
          <div>
            <div className="metric-big-value" style={{ fontSize: '1.55rem' }}>
              {formatDuration(preds.halfMarathon)}
            </div>
            <div className="stat-label" style={{ marginTop: 4 }}>
              VDOT {profile.vdot.toFixed(1)} · 10K {formatDuration(preds.tenK)}
            </div>
          </div>
        </div>
      </section>

      {/* Bottom 2 columns: Next workout & Weekly progress */}
      <section className="grid-2">
        <div className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <h3 className="card-title">
              <CalendarDays size={18} color="var(--amber)" />
              Próximo entrenamiento
            </h3>
            <button className="btn btn-sm" onClick={onGoToCalendar}>
              Ver calendario
            </button>
          </div>

          {nextWorkout && nextMeta ? (
            <>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span
                    className="badge"
                    style={{ background: nextMeta.bg, color: nextMeta.color, borderColor: 'transparent' }}
                  >
                    {nextMeta.label}
                  </span>
                  <span className="stat-label">
                    {formatDateEs(nextWorkout.date, { weekday: 'short', day: 'numeric', month: 'short' })}
                    {' · '}Sem. {nextWorkout.weekNumber}
                  </span>
                  {nextWorkout.syncedToIntervals && (
                    <span className="badge badge-teal">En reloj ✓</span>
                  )}
                </div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.25rem', fontWeight: 700 }}>
                  {nextWorkout.title}
                </div>
                <div className="stat-label" style={{ marginTop: 6 }}>
                  {nextWorkout.targetDistanceKm.toFixed(1)} km · Ritmo{' '}
                  <span className="mono" style={{ color: 'var(--text-primary)' }}>
                    {formatPace(nextWorkout.targetPaceMinSec)}–{formatPace(nextWorkout.targetPaceMaxSec)}/km
                  </span>
                </div>
                {nextWorkout.notes && (
                  <p style={{ margin: '10px 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {nextWorkout.notes}
                  </p>
                )}
              </div>

              <div className="row-actions">
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => onPushWorkout(nextWorkout)}
                >
                  <Send size={14} />
                  {nextWorkout.syncedToIntervals ? 'Actualizar en reloj' : 'Enviar al reloj'}
                </button>
              </div>
            </>
          ) : (
            <div className="empty-state">
              No tienes sesiones próximas planificadas. Genera tu plan de media maratón en el calendario.
            </div>
          )}
        </div>

        <div className="card stack-md">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <h3 className="card-title">
              <TrendingUp size={18} color="var(--teal)" />
              Progreso semanal
            </h3>
            <button className="btn btn-sm" onClick={onGoToPace}>
              Evolución del ritmo
            </button>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
              <span style={{ fontFamily: 'var(--font-display)', fontSize: '1.65rem', fontWeight: 700 }} className="tabular">
                {weekActualKm.toFixed(1)} <span style={{ fontSize: '0.95rem', color: 'var(--text-secondary)', fontWeight: 500 }}>/ {weekPlannedKm > 0 ? weekPlannedKm.toFixed(1) : profile.currentWeeklyKm} km</span>
              </span>
              <span className="badge badge-teal tabular">{weekPct}%</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${weekPct}%` }} />
            </div>
          </div>

          <div className="divider" style={{ margin: '4px 0' }} />

          <div className="grid-3" style={{ gap: 10 }}>
            <div>
              <div className="stat-label">Carreras 30 días</div>
              <div className="stat-value">
                {runningActivities.filter((a) => daysBetween(a.date, today) <= 30).length}
              </div>
            </div>
            <div>
              <div className="stat-label">Mejor ritmo medio</div>
              <div className="stat-value" style={{ color: 'var(--amber)' }}>
                {runningActivities.length > 0
                  ? `${formatPace(
                      Math.min(
                        ...runningActivities
                          .filter((a) => a.avgPaceSecPerKm > 0)
                          .map((a) => a.avgPaceSecPerKm)
                      )
                    )}/km`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="stat-label">CrossFit semana</div>
              <div className="stat-value" style={{ color: 'var(--sky)' }}>
                {weekCrossfit.length > 0
                  ? `${weekCrossfit.length} ses. · ${weekCrossfitMin}m`
                  : '0 ses.'}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
