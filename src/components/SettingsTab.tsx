import React, { useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  Send,
  Trash2,
  Watch,
} from 'lucide-react';
import type { User } from 'firebase/auth';

export interface SyncSummary {
  activitiesCount: number;
  stravaStubCount?: number;
  wellnessCount: number;
  oldestDate?: string | null;
}

export interface IntervalsStatus {
  connected: boolean;
  athleteId: string;
  keyLast4: string;
  lastSyncAt: string | null;
  athleteName?: string;
  lastSyncSummary?: SyncSummary | null;
}

interface SettingsTabProps {
  user: User | null;
  intervals: IntervalsStatus;
  syncing: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onConnectIntervals: (athleteId: string, apiKey: string) => Promise<void>;
  onDisconnectIntervals: () => Promise<void>;
  onSync: () => Promise<void>;
  onPushUpcoming: () => Promise<void>;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  user,
  intervals,
  syncing,
  onSignIn,
  onSignOut,
  onConnectIntervals,
  onDisconnectIntervals,
  onSync,
  onPushUpcoming,
}) => {
  const [athleteId, setAthleteId] = useState(intervals.athleteId || '');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) return;
    setSaving(true);
    try {
      await onConnectIntervals(athleteId.trim(), apiKey.trim());
      setApiKey('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">Ajustes y conexión</h1>
          <p className="page-subtitle">
            Conecta tu cuenta de Intervals.icu para sincronizar automáticamente tu Huawei Watch GT 6.
          </p>
        </div>
      </div>

      {/* Account Card */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">Tu cuenta</h2>
          {user ? (
            <span className="badge badge-teal">Sesión iniciada</span>
          ) : (
            <span className="badge">Vista previa</span>
          )}
        </div>

        {user ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <div style={{ fontWeight: 600 }}>{user.displayName || 'Corredor'}</div>
              <div className="stat-label">{user.email}</div>
            </div>
            <button className="btn btn-sm" onClick={onSignOut}>
              <LogOut size={14} />
              Cerrar sesión
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              Inicia sesión con Google para guardar tus planes y vincular tu reloj de forma privada.
            </p>
            <button className="btn btn-primary btn-sm" onClick={onSignIn}>
              <LogIn size={15} />
              Iniciar sesión con Google
            </button>
          </div>
        )}
      </section>

      {/* Intervals.icu Connection */}
      <section className="card stack-md">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h2 className="card-title">
            <KeyRound size={18} color="var(--amber)" />
            Intervals.icu (Puente Huawei Salud)
          </h2>
          {intervals.connected ? (
            <span className="badge badge-teal">
              <CheckCircle2 size={13} /> Conectado
            </span>
          ) : (
            <span className="badge">Sin conectar</span>
          )}
        </div>

        {intervals.connected && (
          <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 600 }}>
                  {intervals.athleteName || `Atleta ${intervals.athleteId}`}
                </div>
                <div className="stat-label mono" style={{ marginTop: 2 }}>
                  ID: {intervals.athleteId} · Key: {intervals.keyLast4}
                </div>
                <div className="stat-label" style={{ marginTop: 4 }}>
                  Última sincronización:{' '}
                  {intervals.lastSyncAt
                    ? new Date(intervals.lastSyncAt).toLocaleString('es-ES')
                    : 'Pendiente'}
                </div>
                {intervals.lastSyncSummary && (
                  <div className="stat-label" style={{ marginTop: 4, color: 'var(--text-primary)' }}>
                    {intervals.lastSyncSummary.activitiesCount} actividades · {intervals.lastSyncSummary.wellnessCount} días de salud
                    {intervals.lastSyncSummary.oldestDate ? ` (desde ${intervals.lastSyncSummary.oldestDate})` : ''}
                  </div>
                )}
                {intervals.lastSyncSummary && intervals.lastSyncSummary.activitiesCount === 0 && (
                  <div className="stat-label" style={{ marginTop: 6, color: 'var(--amber)' }}>
                    {(intervals.lastSyncSummary.stravaStubCount || 0) > 0
                      ? `Se detectaron ${intervals.lastSyncSummary.stravaStubCount} actividades de Strava que Intervals.icu no comparte por API. Impórtalas directamente desde HUAWEI Health → Download Old Data.`
                      : 'Intervals.icu aún no devolvió entrenamientos. Abre Settings → Connections → HUAWEI Health en Intervals.icu y pulsa "Download Old Data".'}
                  </div>
                )}
              </div>
              <div className="row-actions">
                <button className="btn btn-primary btn-sm" onClick={onSync} disabled={syncing}>
                  <RefreshCw size={14} className={syncing ? 'spin' : ''} />
                  {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
                </button>
                <button className="btn btn-teal btn-sm" onClick={onPushUpcoming}>
                  <Send size={14} />
                  Enviar 2 semanas
                </button>
                <button className="btn btn-danger btn-sm" onClick={onDisconnectIntervals}>
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          </div>
        )}

        <form className="stack-md" onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="field">
              <label>Athlete ID (opcional, ej. i123456)</label>
              <input
                className="input mono"
                value={athleteId}
                onChange={(e) => setAthleteId(e.target.value)}
                placeholder="Déjalo vacío para autodetección"
                maxLength={64}
              />
            </div>
            <div className="field">
              <label>API Key personal de Intervals.icu</label>
              <input
                className="input mono"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={intervals.connected ? 'Introduce una nueva clave para reemplazar' : 'Pega aquí tu API Key'}
                autoComplete="off"
                required
              />
            </div>
          </div>

          <div className="row-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !apiKey.trim()}>
              {saving ? 'Validando…' : intervals.connected ? 'Actualizar clave' : 'Guardar y conectar'}
            </button>
          </div>
        </form>
      </section>

      {/* Setup guide */}
      <section className="card stack-md">
        <h2 className="card-title">
          <Watch size={18} color="var(--teal)" />
          Dónde encontrar tus datos y activar el reloj
        </h2>
        <ul className="checklist">
          <li>
            <span className="step-num">1</span>
            <span>
              En <strong>Intervals.icu</strong> abre <strong>Settings → Developer Settings</strong> y copia tu{' '}
              <span className="mono">API Key</span> (y opcionalmente tu <span className="mono">Athlete ID</span>).
              Tu clave se guarda de forma privada y nunca se muestra en el navegador.
            </span>
          </li>
          <li>
            <span className="step-num">2</span>
            <span>
              En el recuadro de <strong>HUAWEI Health</strong> dentro de Intervals.icu, confirma que está marcada la opción{' '}
              <strong>Upload planned workouts</strong>.
            </span>
          </li>
          <li>
            <span className="step-num">3</span>
            <span>
              Tras enviar tu plan desde el calendario, encontrarás cada sesión en tu{' '}
              <strong>Huawei Watch GT 6</strong> en: <em>Entrenamiento → Carrera al aire libre → Cursos → Cursos personalizados</em>.
            </span>
          </li>
          <li>
            <span className="step-num">4</span>
            <span>
              Para instalar <strong>Ritmo 21K</strong> como app en tu iPhone: abre esta web en <strong>Safari</strong>, pulsa{' '}
              <strong>Compartir → Añadir a pantalla de inicio</strong>.
            </span>
          </li>
        </ul>
      </section>
    </div>
  );
};
