import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({
      credential: applicationDefault(),
      projectId: firebaseConfig.projectId,
    });

const adminAuth = getAuth(adminApp);
const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const app = express();
app.use(express.json({ limit: '2mb' }));

const INTERVALS_BASE = 'https://intervals.icu/api/v1';

function buildBasicAuth(apiKey) {
  return 'Basic ' + Buffer.from(`API_KEY:${apiKey}`).toString('base64');
}

function isoDate(d) {
  return d.toISOString().slice(0, 10);
}

function maskKey(apiKey) {
  if (!apiKey || typeof apiKey !== 'string') return '';
  return apiKey.length <= 4 ? '••••' : `••••${apiKey.slice(-4)}`;
}

function sanitizeAthleteId(athleteId) {
  const clean = String(athleteId || '0').trim();
  if (!clean) return '0';
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(clean)) {
    throw new Error('ID de atleta inválido');
  }
  return clean;
}

function ensureSafeIntervalsSyntax(syntax) {
  const raw = String(syntax || '').trim();
  if (!raw) return '- 30m Z2 Pace';
  return raw.slice(0, 2000);
}

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Sesión requerida. Inicia sesión con Google.' });
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Token no válido.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.uid = decoded.uid;
    req.email = decoded.email || '';
    next();
  } catch (err) {
    console.error('verifyIdToken error:', err?.message || err);
    return res.status(401).json({ error: 'Sesión caducada o no válida.' });
  }
}

async function fetchIntervals(url, apiKey, options = {}) {
  const { timeoutMs = 15000, ...fetchOpts } = options;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      ...fetchOpts,
      signal: controller.signal,
      headers: {
        Authorization: buildBasicAuth(apiKey),
        Accept: 'application/json',
        ...(fetchOpts.body ? { 'Content-Type': 'application/json' } : {}),
        ...(fetchOpts.headers || {}),
      },
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      const err = new Error(`Intervals.icu HTTP ${resp.status}: ${text.slice(0, 240)}`);
      err.status = resp.status;
      throw err;
    }
    const contentType = resp.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      return await resp.json();
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function computeActiveTimeFromStreams(streamsRaw) {
  if (!Array.isArray(streamsRaw) || streamsRaw.length === 0) return null;
  const byType = new Map();
  for (const s of streamsRaw) {
    if (s && s.type && Array.isArray(s.data)) {
      byType.set(s.type, s.data);
    }
  }
  const timeArr = byType.get('time');
  const distArr = byType.get('distance');
  const velArr = byType.get('velocity_smooth');
  if (!Array.isArray(timeArr) || timeArr.length < 2) return null;

  let activeSec = 0;
  let pausedSec = 0;
  const startT = Number(timeArr[0] || 0);
  const endT = Number(timeArr[timeArr.length - 1] || 0);
  const totalSpan = endT > startT ? Math.round(endT - startT) : 0;

  for (let i = 1; i < timeArr.length; i++) {
    const t0 = Number(timeArr[i - 1]);
    const t1 = Number(timeArr[i]);
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) continue;
    const dt = t1 - t0;
    if (dt <= 0) continue;

    // 1. Recording timestamp gap (watch stopped/paused)
    if (dt > 5) {
      pausedSec += dt;
      continue;
    }

    const vRaw = velArr ? velArr[i] : undefined;
    const v = vRaw === null || vRaw === undefined ? null : Number(vRaw);
    const d0Raw = distArr ? distArr[i - 1] : undefined;
    const d1Raw = distArr ? distArr[i] : undefined;
    const hasDist =
      d0Raw !== null &&
      d0Raw !== undefined &&
      d1Raw !== null &&
      d1Raw !== undefined &&
      Number.isFinite(Number(d0Raw)) &&
      Number.isFinite(Number(d1Raw));
    const stepDist = hasDist ? Number(d1Raw) - Number(d0Raw) : null;
    const stepSpeed = stepDist !== null ? stepDist / dt : null;

    // 2. Null/missing stream values during paused intervals
    if (v === null && stepSpeed === null) {
      pausedSec += dt;
      continue;
    }

    // 3. Stationary flat-distance / near-zero speed samples
    const effSpeed = v !== null && Number.isFinite(v) ? v : stepSpeed;
    const isStationary =
      (effSpeed !== null && Number.isFinite(effSpeed) && effSpeed < 0.75) ||
      (stepDist !== null && stepDist <= 0.1 && (v === null || !Number.isFinite(v) || v < 1.0));

    if (isStationary) {
      pausedSec += dt;
    } else {
      activeSec += dt;
    }
  }

  return {
    activeSec: Math.round(activeSec),
    pausedSec: Math.round(pausedSec),
    totalSpan,
  };
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/integrations/intervals', requireAuth, async (req, res) => {
  try {
    const snap = await db.collection('privateIntegrations').doc(req.uid).get();
    if (!snap.exists) {
      return res.json({ connected: false, athleteId: '', keyLast4: '', lastSyncAt: null });
    }
    const data = snap.data() || {};
    return res.json({
      connected: Boolean(data.apiKey),
      athleteId: data.athleteId || '0',
      keyLast4: maskKey(data.apiKey),
      lastSyncAt: data.lastSyncAt || null,
      athleteName: data.athleteName || '',
      lastSyncSummary: data.lastSyncSummary || null,
    });
  } catch (err) {
    console.error('GET /api/integrations/intervals error:', err);
    return res.status(500).json({ error: 'No se pudo consultar la integración.' });
  }
});

app.post('/api/integrations/intervals', requireAuth, async (req, res) => {
  try {
    const apiKey = String(req.body?.apiKey || '').trim();
    let athleteId = '0';
    try {
      athleteId = sanitizeAthleteId(req.body?.athleteId);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    if (!apiKey || apiKey.length < 6 || apiKey.length > 256) {
      return res.status(400).json({ error: 'Introduce una API Key válida de Intervals.icu.' });
    }

    const athlete = await fetchIntervals(`${INTERVALS_BASE}/athlete/${encodeURIComponent(athleteId)}`, apiKey);
    const resolvedId = String(athlete?.id || athleteId);
    const athleteName = String(athlete?.name || athlete?.firstname || '').slice(0, 100);
    const now = new Date().toISOString();

    await db.collection('privateIntegrations').doc(req.uid).set(
      {
        athleteId: resolvedId,
        apiKey,
        athleteName,
        updatedAt: now,
      },
      { merge: true }
    );

    return res.json({
      connected: true,
      athleteId: resolvedId,
      athleteName,
      keyLast4: maskKey(apiKey),
    });
  } catch (err) {
    console.error('POST /api/integrations/intervals error:', err?.message || err);
    if (err.status === 401 || err.status === 403) {
      return res.status(400).json({
        error: 'Intervals.icu rechazó las credenciales. Comprueba tu Athlete ID y tu API Key en Ajustes → Developer Settings.',
      });
    }
    return res.status(502).json({ error: 'Error conectando con Intervals.icu. Inténtalo de nuevo.' });
  }
});

app.delete('/api/integrations/intervals', requireAuth, async (req, res) => {
  try {
    await db.collection('privateIntegrations').doc(req.uid).delete();
    return res.json({ connected: false });
  } catch (err) {
    console.error('DELETE /api/integrations/intervals error:', err);
    return res.status(500).json({ error: 'No se pudo desconectar la integración.' });
  }
});

app.post('/api/intervals/sync', requireAuth, async (req, res) => {
  try {
    const snap = await db.collection('privateIntegrations').doc(req.uid).get();
    if (!snap.exists || !snap.data()?.apiKey) {
      return res.status(400).json({ error: 'Primero conecta tu cuenta de Intervals.icu en Ajustes.' });
    }
    const { athleteId, apiKey } = snap.data();
    const safeId = sanitizeAthleteId(athleteId);

    const today = new Date();
    const oldestAct = new Date(today.getTime() - 1095 * 86400000);
    const oldestWell = new Date(today.getTime() - 365 * 86400000);
    const tomorrow = new Date(today.getTime() + 86400000);
    const newest = isoDate(tomorrow);

    const [activitiesRaw, wellnessRaw] = await Promise.all([
      fetchIntervals(
        `${INTERVALS_BASE}/athlete/${encodeURIComponent(safeId)}/activities?oldest=${isoDate(oldestAct)}&newest=${newest}`,
        apiKey
      ),
      fetchIntervals(
        `${INTERVALS_BASE}/athlete/${encodeURIComponent(safeId)}/wellness?oldest=${isoDate(oldestWell)}&newest=${newest}`,
        apiKey
      ),
    ]);

    const activities = Array.isArray(activitiesRaw) ? activitiesRaw : [];
    const wellness = Array.isArray(wellnessRaw) ? wellnessRaw : [];
    const syncedAt = new Date().toISOString();

    const chunks = [];
    let currentBatch = db.batch();
    let opCount = 0;
    const commitIfNeeded = () => {
      if (opCount >= 400) {
        chunks.push(currentBatch.commit());
        currentBatch = db.batch();
        opCount = 0;
      }
    };

    const forceReanalyze = Boolean(req.body?.forceReanalyze);
    const existingSnap = await db
      .collection('syncedActivities')
      .where('ownerId', '==', req.uid)
      .get();
    const existingByDocId = new Map();
    for (const d of existingSnap.docs) {
      existingByDocId.set(d.id, d.data() || {});
    }

    const candidatesToAnalyze = [];
    for (const act of activities) {
      if (!act?.id) continue;
      const dist = Number(act.distance || 0);
      const movingTime = Number(act.moving_time || 0);
      const elapsedTime = Number(act.elapsed_time || 0);
      const time = movingTime || elapsedTime;
      const source = String(act.source || '').trim().toUpperCase().slice(0, 32);
      const isStravaStub =
        (Boolean(act._note) || source === 'STRAVA') && dist <= 0 && time <= 0;
      if (isStravaStub) continue;

      const isRun = /run|trail|track/i.test(String(act.type || 'Run'));
      if (!isRun || dist <= 200) continue;

      const docId = `${req.uid}_${String(act.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
      const existing = existingByDocId.get(docId);
      if (forceReanalyze || !existing || existing.pauseAnalyzedVersion !== 2) {
        candidatesToAnalyze.push({ actId: String(act.id), docId });
      }
    }

    const streamStatsByDocId = new Map();
    if (candidatesToAnalyze.length > 0) {
      await mapWithConcurrency(candidatesToAnalyze, 6, async ({ actId, docId }) => {
        try {
          const streamsRaw = await fetchIntervals(
            `${INTERVALS_BASE}/activity/${encodeURIComponent(actId)}/streams.json?types=time,distance,velocity_smooth`,
            apiKey,
            { timeoutMs: 6000 }
          );
          const stats = computeActiveTimeFromStreams(streamsRaw);
          if (stats) {
            streamStatsByDocId.set(docId, stats);
          }
        } catch {
          // Stream endpoint may fail for manual/unsupported activities; fall back to summary fields
        }
      });
    }

    let activitiesCount = 0;
    let stravaStubCount = 0;
    let oldestDate = null;
    let newestDate = null;
    const recentRunDiagnostics = [];

    for (const act of activities) {
      if (!act?.id) continue;
      const dist = Number(act.distance || 0);
      const movingTime = Number(act.moving_time || 0);
      const elapsedTime = Number(act.elapsed_time || 0);
      const recordingTime = Number(act.icu_recording_time || 0);
      const time = movingTime || recordingTime || elapsedTime;
      const avgSpeed = Number(act.average_speed || 0);
      const source = String(act.source || '').trim().toUpperCase().slice(0, 32);

      // Intervals.icu returns Strava-sourced activities as stubs without figures
      const isStravaStub =
        (Boolean(act._note) || source === 'STRAVA') && dist <= 0 && time <= 0;
      if (isStravaStub) {
        stravaStubCount++;
        continue;
      }

      const docId = `${req.uid}_${String(act.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
      const existing = existingByDocId.get(docId);
      const freshStream = streamStatsByDocId.get(docId);

      // Reuse previously analyzed pause values when skipping stream re-fetch
      const cachedElapsed = Number(existing?.elapsedTimeSec || 0);
      const cachedActive = Number(existing?.movingTimeSec || 0);
      const usedCache = !freshStream && !forceReanalyze && existing?.pauseAnalyzedVersion === 2;

      const elapsedTimeSec = usedCache && cachedElapsed > 0
        ? Math.round(Math.max(cachedElapsed, elapsedTime, movingTime, recordingTime))
        : Math.round(Math.max(elapsedTime, movingTime, recordingTime, freshStream?.totalSpan || 0));

      let activeTimeSec = 0;
      if (usedCache && cachedActive > 0) {
        activeTimeSec = Math.round(cachedActive);
      } else {
        activeTimeSec = Math.round(movingTime || recordingTime || elapsedTime || 0);
        if (recordingTime > 0 && (activeTimeSec <= 0 || recordingTime < activeTimeSec)) {
          activeTimeSec = Math.round(recordingTime);
        }
        if (
          freshStream &&
          freshStream.activeSec >= 60 &&
          (activeTimeSec <= 0 || freshStream.activeSec < activeTimeSec)
        ) {
          const impliedPace = dist > 100 ? (freshStream.activeSec / dist) * 1000 : 0;
          if (dist <= 100 || (impliedPace >= 150 && impliedPace <= 900)) {
            activeTimeSec = freshStream.activeSec;
          }
        } else if (!freshStream && avgSpeed > 0.5 && dist > 100) {
          const speedImpliedSec = Math.round(dist / avgSpeed);
          if (speedImpliedSec >= 60 && speedImpliedSec < activeTimeSec - 15) {
            activeTimeSec = speedImpliedSec;
          }
        }
      }

      const finalElapsedSec = Math.max(elapsedTimeSec, activeTimeSec);
      const pausedTimeSec = Math.max(0, finalElapsedSec - activeTimeSec);

      let paceSec = 0;
      if (dist > 100 && activeTimeSec > 0) {
        paceSec = Math.round((activeTimeSec / dist) * 1000);
      } else if (avgSpeed > 0.3) {
        paceSec = Math.round(1000 / avgSpeed);
      }

      const startLocal = String(act.start_date_local || act.start_date || '');
      const dateStr = startLocal.slice(0, 10) || isoDate(today);
      if (!oldestDate || dateStr < oldestDate) oldestDate = dateStr;
      if (!newestDate || dateStr > newestDate) newestDate = dateStr;

      if (/run|trail|track/i.test(String(act.type || 'Run')) && dist > 200) {
        recentRunDiagnostics.push({
          date: dateStr,
          distKm: Number((dist / 1000).toFixed(2)),
          rawMoving: Math.round(movingTime),
          rawElapsed: Math.round(elapsedTime),
          rawRec: Math.round(recordingTime),
          streamActive: freshStream ? freshStream.activeSec : null,
          finalActive: activeTimeSec,
          pausedSec: pausedTimeSec,
          paceSec,
        });
      }

      const docRef = db.collection('syncedActivities').doc(docId);
      currentBatch.set(docRef, {
        ownerId: req.uid,
        intervalsId: String(act.id).slice(0, 80),
        name: String(act.name || act.type || 'Entrenamiento').slice(0, 200),
        type: String(act.type || 'Run').slice(0, 40),
        source,
        date: dateStr.slice(0, 10),
        startDateLocal: startLocal.slice(0, 40),
        distanceMeters: Number.isFinite(dist) ? Math.round(dist) : 0,
        movingTimeSec: Number.isFinite(activeTimeSec) ? activeTimeSec : 0,
        elapsedTimeSec: Number.isFinite(finalElapsedSec) ? finalElapsedSec : 0,
        recordingTimeSec: Number.isFinite(recordingTime) ? Math.round(recordingTime) : 0,
        pausedTimeSec: Number.isFinite(pausedTimeSec) ? pausedTimeSec : 0,
        pauseAnalyzedVersion: 2,
        avgPaceSecPerKm: Number.isFinite(paceSec) ? paceSec : 0,
        avgHr: Number(act.average_heartrate || 0),
        maxHr: Number(act.max_heartrate || 0),
        elevationGain: Number(act.total_elevation_gain || 0),
        trainingLoad: Number(act.icu_training_load || act.trimp || 0),
        cadence: Number(act.average_cadence || 0),
        calories: Number(act.calories || 0),
        vo2max: Number(act.vo2max || act.icu_vo2max || 0),
        syncedAt,
      });
      opCount++;
      activitiesCount++;
      commitIfNeeded();
    }

    if (recentRunDiagnostics.length > 0) {
      recentRunDiagnostics.sort((a, b) => b.date.localeCompare(a.date));
      console.log('[intervals/sync/pauses]', recentRunDiagnostics.slice(0, 3));
    }

    let wellnessCount = 0;
    for (const w of wellness) {
      if (!w?.id || !/^\d{4}-\d{2}-\d{2}$/.test(String(w.id))) continue;
      const docRef = db.collection('wellnessLogs').doc(`${req.uid}_${String(w.id)}`);
      currentBatch.set(docRef, {
        ownerId: req.uid,
        date: String(w.id).slice(0, 10),
        restingHR: Number(w.restingHR || 0),
        hrv: Number(w.hrv || w.hrvSDNN || 0),
        sleepSecs: Number(w.sleepSecs || 0),
        sleepScore: Number(w.sleepScore || 0),
        steps: Number(w.steps || 0),
        weight: Number(w.weight || 0),
        vo2max: Number(w.vo2max || 0),
        ctl: Number(w.ctl || 0),
        atl: Number(w.atl || 0),
        syncedAt,
      });
      opCount++;
      wellnessCount++;
      commitIfNeeded();
    }

    const lastSyncSummary = {
      activitiesCount,
      stravaStubCount,
      wellnessCount,
      oldestDate,
    };

    currentBatch.set(
      db.collection('privateIntegrations').doc(req.uid),
      { lastSyncAt: syncedAt, lastSyncSummary, updatedAt: syncedAt },
      { merge: true }
    );
    opCount++;
    chunks.push(currentBatch.commit());
    await Promise.all(chunks);

    console.log('[intervals/sync]', {
      rawCount: activities.length,
      activitiesCount,
      stravaStubCount,
      wellnessCount,
      oldestDate,
      newestDate,
    });

    return res.json({
      activitiesCount,
      stravaStubCount,
      wellnessCount,
      oldestDate,
      newestDate,
      lastSyncAt: syncedAt,
    });
  } catch (err) {
    console.error('POST /api/intervals/sync error:', err?.message || err);
    return res.status(err.status === 401 ? 400 : 502).json({
      error: err.status === 401
        ? 'API Key de Intervals.icu no autorizada. Actualízala en Ajustes.'
        : 'No se pudieron sincronizar los datos de Intervals.icu.',
    });
  }
});

app.post('/api/intervals/push-workouts', requireAuth, async (req, res) => {
  try {
    const snap = await db.collection('privateIntegrations').doc(req.uid).get();
    if (!snap.exists || !snap.data()?.apiKey) {
      return res.status(400).json({ error: 'Primero conecta tu cuenta de Intervals.icu en Ajustes.' });
    }
    const { athleteId, apiKey } = snap.data();
    const safeId = sanitizeAthleteId(athleteId);

    const workoutIds = Array.isArray(req.body?.workoutIds)
      ? req.body.workoutIds.map(String).filter(Boolean).slice(0, 120)
      : [];
    const startDate = typeof req.body?.startDate === 'string' ? req.body.startDate.slice(0, 10) : '';
    const endDate = typeof req.body?.endDate === 'string' ? req.body.endDate.slice(0, 10) : '';

    const docs = [];
    if (workoutIds.length > 0) {
      for (const id of workoutIds) {
        const d = await db.collection('plannedWorkouts').doc(id).get();
        if (d.exists && d.data()?.ownerId === req.uid && d.data()?.category !== 'rest') {
          docs.push(d);
        }
      }
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      const qs = await db
        .collection('plannedWorkouts')
        .where('ownerId', '==', req.uid)
        .get();
      for (const d of qs.docs) {
        const data = d.data();
        if (data.date >= startDate && data.date <= endDate && data.category !== 'rest') {
          docs.push(d);
        }
      }
    } else {
      return res.status(400).json({ error: 'Indica sesiones o un rango de fechas para enviar.' });
    }

    if (docs.length === 0) {
      return res.json({ pushedCount: 0 });
    }

    const eventsPayload = docs.map((d) => {
      const w = d.data();
      return {
        category: 'WORKOUT',
        type: 'Run',
        start_date_local: `${w.date}T07:00:00`,
        name: String(w.title || 'Entreno 21K').slice(0, 120),
        description: ensureSafeIntervalsSyntax(w.intervalsSyntax),
        external_id: `ritmo21-${d.id}`,
      };
    });

    const result = await fetchIntervals(
      `${INTERVALS_BASE}/athlete/${encodeURIComponent(safeId)}/events/bulk?upsert=true`,
      apiKey,
      {
        method: 'POST',
        body: JSON.stringify(eventsPayload),
      }
    );

    const createdList = Array.isArray(result) ? result : [];
    const byExtId = new Map();
    for (const ev of createdList) {
      if (ev?.external_id && ev?.id) {
        byExtId.set(String(ev.external_id), String(ev.id));
      }
    }

    const batch = db.batch();
    const now = new Date().toISOString();
    for (const d of docs) {
      const extId = `ritmo21-${d.id}`;
      const evId = byExtId.get(extId) || String(d.data()?.intervalsEventId || '');
      batch.update(d.ref, {
        syncedToIntervals: true,
        intervalsEventId: evId.slice(0, 64),
        updatedAt: now,
      });
    }
    await batch.commit();

    return res.json({ pushedCount: docs.length });
  } catch (err) {
    console.error('POST /api/intervals/push-workouts error:', err?.message || err);
    return res.status(502).json({
      error: 'No se pudieron enviar las sesiones a Intervals.icu. Revisa tu conexión e inténtalo de nuevo.',
    });
  }
});

app.delete('/api/intervals/event/:workoutId', requireAuth, async (req, res) => {
  try {
    const workoutId = String(req.params.workoutId || '').trim();
    if (!workoutId) return res.status(400).json({ error: 'ID inválido.' });

    const docRef = db.collection('plannedWorkouts').doc(workoutId);
    const docSnap = await docRef.get();
    if (!docSnap.exists || docSnap.data()?.ownerId !== req.uid) {
      return res.status(404).json({ error: 'Sesión no encontrada.' });
    }

    const eventId = docSnap.data()?.intervalsEventId;
    if (eventId) {
      const intSnap = await db.collection('privateIntegrations').doc(req.uid).get();
      if (intSnap.exists && intSnap.data()?.apiKey) {
        const { athleteId, apiKey } = intSnap.data();
        const safeId = sanitizeAthleteId(athleteId);
        await fetchIntervals(
          `${INTERVALS_BASE}/athlete/${encodeURIComponent(safeId)}/events/${encodeURIComponent(String(eventId))}`,
          apiKey,
          { method: 'DELETE' }
        ).catch((e) => console.warn('DELETE remote event ignored:', e?.message));
      }
    }

    await docRef.update({
      syncedToIntervals: false,
      intervalsEventId: '',
      updatedAt: new Date().toISOString(),
    });

    return res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/intervals/event error:', err);
    return res.status(500).json({ error: 'No se pudo quitar la sesión del reloj.' });
  }
});

const distPath = path.join(__dirname, 'dist');
app.use(express.static(distPath));

app.get('/{*splat}', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Endpoint no encontrado' });
  }
  res.sendFile(path.join(distPath, 'index.html'));
});

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(PORT, HOST, () => {
  console.log(`Ritmo 21K listo en http://localhost:${PORT}`);
});
