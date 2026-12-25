import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Gauge, TrendingUp } from 'lucide-react';
import type { ActivityItem, AthleteProfileData } from '../lib/demoData';
import {
  daysBetween,
  formatDateEs,
  formatDuration,
  formatPace,
  getActivityMeta,
  getPaceZones,
  getRacePredictions,
  isCrossfitActivity,
  isRunActivity,
  todayIso,
} from '../lib/runningMath';

interface PaceTabProps {
  profile: AthleteProfileData;
  activities: ActivityItem[];
}

type RangeKey = '30' | '90' | '180' | 'all';
type HistoryFilter = 'run' | 'crossfit' | 'all';

export const PaceTab: React.FC<PaceTabProps> = ({ profile, activities }) => {
  const [range, setRange] = useState<RangeKey>('all');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('run');
  const today = todayIso();
  const currentYear = new Date().getFullYear();

  const runs = useMemo(() => {
    return activities
      .filter((a) => isRunActivity(a.type) && a.avgPaceSecPerKm >= 150 && a.avgPaceSecPerKm <= 900)
      .filter((a) => range === 'all' || daysBetween(a.date, today) <= Number(range))
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [activities, range, today]);

  const crossfitCount = useMemo(
    () => activities.filter((a) => isCrossfitActivity(a.type, a.name)).length,
    [activities]
  );

  const historyRows = useMemo(() => {
    return activities
      .filter((a) => {
        if (historyFilter === 'run') return isRunActivity(a.type);
        if (historyFilter === 'crossfit') return isCrossfitActivity(a.type, a.name);
        return true;
      })
      .filter((a) => range === 'all' || daysBetween(a.date, today) <= Number(range))
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 60);
  }, [activities, historyFilter, range, today]);

  const paceData = useMemo(() => {
    return runs.map((r) => ({
      dateLabel: formatDateEs(r.date),
      name: r.name,
      paceSec: r.avgPaceSecPerKm,
      km: Number((r.distanceMeters / 1000).toFixed(2)),
      hr: Math.round(r.avgHr || 0),
    }));
  }, [runs]);

  const paceDomain = useMemo<[number, number]>(() => {
    if (paceData.length === 0) return [240, 360];
    const min = Math.min(...paceData.map((d) => d.paceSec));
    const max = Math.max(...paceData.map((d) => d.paceSec));
    return [Math.max(180, min - 12), max + 12];
  }, [paceData]);

  const weeklyVolume = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of runs) {
      const d = new Date(`${r.date}T12:00:00`);
      const diff = (d.getDay() + 6) % 7;
      d.setDate(d.getDate() - diff);
      const mon = d.toISOString().slice(0, 10);
      map.set(mon, (map.get(mon) || 0) + r.distanceMeters / 1000);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-12)
      .map(([mon, km]) => ({
        week: formatDateEs(mon, { day: 'numeric', month: 'short' }),
        km: Number(km.toFixed(1)),
      }));
  }, [runs]);

  const hrScatter = useMemo(() => {
    return runs
      .filter((r) => r.avgHr > 100 && r.avgHr < 210)
      .map((r) => ({
        hr: Math.round(r.avgHr),
        paceSec: r.avgPaceSecPerKm,
        name: r.name,
        km: (r.distanceMeters / 1000).toFixed(1),
      }));
  }, [runs]);

  const zones = getPaceZones(profile.vdot || 44);
  const preds = getRacePredictions(profile.vdot || 44);

  const avgPace =
    runs.length > 0
      ? Math.round(runs.reduce((s, r) => s + r.avgPaceSecPerKm, 0) / runs.length)
      : 0;
  const bestPace = runs.length > 0 ? Math.min(...runs.map((r) => r.avgPaceSecPerKm)) : 0;
  const totalKm = runs.reduce((s, r) => s + r.distanceMeters / 1000, 0);

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Evolución del ritmo</h1>
          <p className="page-subtitle">
            Ritmo activo sin pausas — cuanto más arriba en la gráfica, más rápido corres.
          </p>
        </div>

        <div className="segment">
          {([
            ['30', '30D'],
            ['90', '90D'],
            ['180', '6M'],
            ['all', 'Todo'],
          ] as Array<[RangeKey, string]>).map(([key, label]) => (
            <button
              key={key}
              className={`segment-btn ${range === key ? 'active' : ''}`}
              onClick={() => setRange(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Summary KPIs */}
      <section className="grid-3">
        <div className="card kpi-card">
          <div className="metric-big-label" style={{ marginBottom: 0 }}>Ritmo medio</div>
          <div className="metric-big-value" style={{ fontSize: '1.75rem', color: 'var(--amber)' }}>
            {formatPace(avgPace)}
            <span className="metric-big-unit">/km</span>
          </div>
        </div>
        <div className="card kpi-card">
          <div className="metric-big-label" style={{ marginBottom: 0 }}>Mejor ritmo medio</div>
          <div className="metric-big-value" style={{ fontSize: '1.75rem', color: 'var(--teal)' }}>
            {formatPace(bestPace)}
            <span className="metric-big-unit">/km</span>
          </div>
        </div>
        <div className="card kpi-card">
          <div className="metric-big-label" style={{ marginBottom: 0 }}>Volumen acumulado</div>
          <div className="metric-big-value" style={{ fontSize: '1.75rem' }}>
            {totalKm.toFixed(1)}
            <span className="metric-big-unit">km</span>
          </div>
        </div>
      </section>

      {/* Main Pace Chart */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <span className="icon-well amber"><TrendingUp size={15} /></span>
            Progresión de ritmo medio (/km)
          </h2>
          <span className="badge">{runs.length} sesiones</span>
        </div>

        {paceData.length > 0 ? (
          <div className="chart-container">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={paceData} margin={{ top: 10, right: 12, left: -6, bottom: 0 }}>
                <defs>
                  <linearGradient id="amberGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F59E0B" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#F59E0B" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.045)" vertical={false} />
                <XAxis
                  dataKey="dateLabel"
                  stroke="#667386"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  domain={paceDomain}
                  reversed
                  stroke="#667386"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatPace(Number(v))}
                />
                <Tooltip
                  contentStyle={{
                    background: 'rgba(16, 20, 27, 0.96)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    borderRadius: 12,
                    color: '#f4f6f9',
                    fontSize: 12,
                    boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
                  }}
                  formatter={(value: number) => [`${formatPace(value)} /km`, 'Ritmo']}
                  labelFormatter={(label, payload) => {
                    const row = payload?.[0]?.payload;
                    return row ? `${label} · ${row.name} (${row.km} km)` : label;
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="paceSec"
                  stroke="#F59E0B"
                  strokeWidth={2.25}
                  fill="url(#amberGrad)"
                  dot={{ r: 3, fill: '#F59E0B', strokeWidth: 0 }}
                  activeDot={{ r: 5.5, fill: '#FBBF24', stroke: '#07090C', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="empty-state">No hay carreras en este rango de fechas.</div>
        )}
      </section>

      <section className="grid-2">
        {/* Weekly volume */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Kilómetros semanales</h3>
          </div>
          <div className="chart-container" style={{ height: 225 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyVolume} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="tealBar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2DD4BF" stopOpacity={0.95} />
                    <stop offset="100%" stopColor="#0D9488" stopOpacity={0.75} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.045)" vertical={false} />
                <XAxis dataKey="week" stroke="#667386" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#667386" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,0.035)' }}
                  contentStyle={{
                    background: 'rgba(16, 20, 27, 0.96)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    borderRadius: 12,
                    color: '#f4f6f9',
                    fontSize: 12,
                    boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
                  }}
                  formatter={(v: number) => [`${v} km`, 'Volumen']}
                />
                <Bar dataKey="km" fill="url(#tealBar)" radius={[7, 7, 2, 2]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Aerobic efficiency */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Eficiencia aeróbica (Pulso vs Ritmo)</h3>
          </div>
          <div className="chart-container" style={{ height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" />
                <XAxis
                  type="number"
                  dataKey="hr"
                  name="Pulso"
                  unit=" bpm"
                  domain={['auto', 'auto']}
                  stroke="#64748b"
                  fontSize={11}
                />
                <YAxis
                  type="number"
                  dataKey="paceSec"
                  name="Ritmo"
                  reversed
                  domain={paceDomain}
                  tickFormatter={(v) => formatPace(Number(v))}
                  stroke="#64748b"
                  fontSize={11}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: 'rgba(255,255,255,0.2)' }}
                  contentStyle={{
                    background: '#141920',
                    border: '1px solid rgba(255,255,255,0.14)',
                    borderRadius: 10,
                    color: '#f3f5f7',
                    fontSize: 12,
                  }}
                  formatter={(value: number, name: string) =>
                    name === 'Ritmo' ? [`${formatPace(value)}/km`, 'Ritmo'] : [`${value} bpm`, 'Pulso']
                  }
                />
                <Scatter data={hrScatter} fill="#38BDF8" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* VDOT Zones */}
      <section className="card">
        <div className="card-header">
          <h3 className="card-title">
            <Gauge size={18} color="var(--amber)" />
            Zonas de ritmo VDOT ({profile.vdot.toFixed(1)})
          </h3>
          <span className="badge badge-amber">21K est. {formatDuration(preds.halfMarathon)}</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Zona</th>
                <th>Ritmo objetivo</th>
                <th>Uso en tu plan 21K</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><span style={{ color: '#14B8A6', fontWeight: 600 }}>E · Suave</span></td>
                <td className="mono">{formatPace(zones.easyMin)} – {formatPace(zones.easyMax)} /km</td>
                <td style={{ color: 'var(--text-secondary)' }}>Rodajes base y tiradas largas</td>
              </tr>
              <tr>
                <td><span style={{ color: '#38BDF8', fontWeight: 600 }}>M · Maratón</span></td>
                <td className="mono">{formatPace(zones.marathon)} /km</td>
                <td style={{ color: 'var(--text-secondary)' }}>Bloques aeróbicos sostenidos</td>
              </tr>
              <tr>
                <td><span style={{ color: '#F59E0B', fontWeight: 600 }}>HM · Media Maratón</span></td>
                <td className="mono">{formatPace(zones.halfMarathon)} /km</td>
                <td style={{ color: 'var(--text-secondary)' }}>Ritmo objetivo de competición</td>
              </tr>
              <tr>
                <td><span style={{ color: '#FB923C', fontWeight: 600 }}>T · Umbral</span></td>
                <td className="mono">{formatPace(zones.threshold)} /km</td>
                <td style={{ color: 'var(--text-secondary)' }}>Tempo y bloques sub-umbral</td>
              </tr>
              <tr>
                <td><span style={{ color: '#F43F5E', fontWeight: 600 }}>I · Intervalos VO₂</span></td>
                <td className="mono">{formatPace(zones.interval)} /km</td>
                <td style={{ color: 'var(--text-secondary)' }}>Series de 800m y 1000m</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Runs & CrossFit Table */}
      <section className="card">
        <div className="card-header">
          <h3 className="card-title">Historial de entrenamientos</h3>
          <div className="segment">
            <button
              className={`segment-btn ${historyFilter === 'run' ? 'active' : ''}`}
              onClick={() => setHistoryFilter('run')}
            >
              Carreras
            </button>
            <button
              className={`segment-btn ${historyFilter === 'crossfit' ? 'active' : ''}`}
              onClick={() => setHistoryFilter('crossfit')}
            >
              CrossFit ({crossfitCount})
            </button>
            <button
              className={`segment-btn ${historyFilter === 'all' ? 'active' : ''}`}
              onClick={() => setHistoryFilter('all')}
            >
              Todas ({activities.length})
            </button>
          </div>
        </div>
        {historyRows.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Entrenamiento</th>
                  {historyFilter !== 'run' && <th>Tipo</th>}
                  {historyFilter !== 'crossfit' && <th>Dist.</th>}
                  {historyFilter !== 'crossfit' && <th>Ritmo</th>}
                  <th>Tiempo activo</th>
                  <th>Pulso</th>
                  {historyFilter === 'crossfit' && <th>Calorías / Carga</th>}
                </tr>
              </thead>
              <tbody>
                {historyRows.map((r) => {
                  const rowYear = Number((r.date || '').slice(0, 4));
                  const dateFmt = rowYear && rowYear !== currentYear
                    ? formatDateEs(r.date, { day: 'numeric', month: 'short', year: 'numeric' })
                    : formatDateEs(r.date);
                  const pausedSec = r.pausedTimeSec || 0;
                  const totalSec = r.elapsedTimeSec || r.movingTimeSec + pausedSec;
                  const meta = getActivityMeta(r.type, r.name);
                  const isRun = meta.kind === 'run';
                  return (
                    <tr key={r.id}>
                      <td style={{ color: 'var(--text-secondary)' }}>{dateFmt}</td>
                      <td style={{ fontWeight: 500 }}>{r.name}</td>
                      {historyFilter !== 'run' && (
                        <td>
                          <span
                            className="badge"
                            style={{ background: meta.bg, color: meta.color, borderColor: 'transparent' }}
                          >
                            {meta.label}
                          </span>
                        </td>
                      )}
                      {historyFilter !== 'crossfit' && (
                        <td className="tabular">
                          {isRun || r.distanceMeters >= 100
                            ? `${(r.distanceMeters / 1000).toFixed(2)} km`
                            : '—'}
                        </td>
                      )}
                      {historyFilter !== 'crossfit' && (
                        <td className="mono" style={{ color: isRun ? 'var(--amber)' : 'var(--text-muted)' }}>
                          {isRun && r.avgPaceSecPerKm > 0 ? `${formatPace(r.avgPaceSecPerKm)}/km` : '—'}
                        </td>
                      )}
                      <td className="tabular" title={pausedSec >= 10 ? `Total: ${formatDuration(totalSec)}` : undefined}>
                        <div>{formatDuration(r.movingTimeSec)}</div>
                        {pausedSec >= 10 && (
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                            Pausa {formatDuration(pausedSec)}
                          </div>
                        )}
                      </td>
                      <td className="tabular" style={{ color: 'var(--text-secondary)' }}>
                        {r.avgHr > 0 ? `${Math.round(r.avgHr)} bpm` : '—'}
                      </td>
                      {historyFilter === 'crossfit' && (
                        <td className="tabular" style={{ color: 'var(--text-secondary)' }}>
                          {r.calories > 0 ? `${Math.round(r.calories)} kcal` : '—'}
                          {r.trainingLoad > 0 ? ` · ${Math.round(r.trainingLoad)}` : ''}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            {historyFilter === 'crossfit'
              ? 'Aún no hay sesiones de CrossFit o fuerza sincronizadas en este rango.'
              : 'No hay actividades en este rango de fechas.'}
          </div>
        )}
      </section>
    </div>
  );
};
