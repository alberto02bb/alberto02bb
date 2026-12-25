export type PlanMethodology = 'daniels' | 'higdon' | 'pfitzinger';
export type WorkoutCategory = 'easy' | 'long' | 'tempo' | 'intervals' | 'race' | 'recovery' | 'rest';

export interface PaceZones {
  easyMin: number; // fastest (sec/km)
  easyMax: number; // slowest (sec/km)
  marathon: number;
  halfMarathon: number;
  threshold: number;
  interval: number;
  repetition: number;
}

export interface RacePredictions {
  fiveK: number;
  tenK: number;
  halfMarathon: number;
  marathon: number;
}

export interface PlannedWorkoutDraft {
  date: string;
  title: string;
  category: WorkoutCategory;
  targetDistanceKm: number;
  targetPaceMinSec: number;
  targetPaceMaxSec: number;
  intervalsSyntax: string;
  notes: string;
  weekNumber: number;
  phase: 'Base' | 'Build' | 'Peak' | 'Taper' | 'Race' | 'Custom';
}

export interface PlanConfig {
  raceName: string;
  raceDate: string; // YYYY-MM-DD
  previousHalfTimeSec: number;
  weeklyDays: number; // 3..6
  longRunDay: number; // 0=Sun..6=Sat
  currentWeeklyKm: number;
  methodology: PlanMethodology;
}

/**
 * Jack Daniels VDOT formula from a race distance (meters) and time (seconds).
 */
export function calculateVdot(distanceMeters: number, timeSec: number): number {
  if (distanceMeters <= 0 || timeSec <= 0) return 42;
  const tMin = timeSec / 60;
  const v = distanceMeters / tMin; // meters per minute
  const percentMax =
    0.8 +
    0.1894393 * Math.exp(-0.012778 * tMin) +
    0.2989558 * Math.exp(-0.1932605 * tMin);
  const vo2 = -4.6 + 0.182258 * v + 0.000104 * v * v;
  const vdot = vo2 / percentMax;
  return Math.max(28, Math.min(82, Math.round(vdot * 10) / 10));
}

function velocityFromVo2(vo2: number): number {
  // Solve 0.000104 v^2 + 0.182258 v - (4.6 + vo2) = 0
  const a = 0.000104;
  const b = 0.182258;
  const c = -(4.6 + vo2);
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

function secPerKmFromPct(vdot: number, pct: number): number {
  const v = velocityFromVo2(vdot * pct); // m/min
  return Math.round((1000 / v) * 60);
}

export function getPaceZones(vdot: number): PaceZones {
  const easyMin = secPerKmFromPct(vdot, 0.74);
  const easyMax = secPerKmFromPct(vdot, 0.65);
  const marathon = secPerKmFromPct(vdot, 0.805);
  const halfMarathon = secPerKmFromPct(vdot, 0.845);
  const threshold = secPerKmFromPct(vdot, 0.88);
  const interval = secPerKmFromPct(vdot, 0.975);
  const repetition = secPerKmFromPct(vdot, 1.06);
  return { easyMin, easyMax, marathon, halfMarathon, threshold, interval, repetition };
}

export function predictRaceTimeSec(vdot: number, distanceMeters: number): number {
  // Binary search for tMin such that calculateVdot(distanceMeters, tMin*60) == vdot
  let lo = 10;
  let hi = 420;
  for (let i = 0; i < 36; i++) {
    const mid = (lo + hi) / 2;
    const est = calculateVdotRaw(distanceMeters, mid * 60);
    if (est > vdot) lo = mid;
    else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 60);
}

function calculateVdotRaw(distanceMeters: number, timeSec: number): number {
  const tMin = timeSec / 60;
  const v = distanceMeters / tMin;
  const percentMax =
    0.8 +
    0.1894393 * Math.exp(-0.012778 * tMin) +
    0.2989558 * Math.exp(-0.1932605 * tMin);
  const vo2 = -4.6 + 0.182258 * v + 0.000104 * v * v;
  return vo2 / percentMax;
}

export function getRacePredictions(vdot: number): RacePredictions {
  return {
    fiveK: predictRaceTimeSec(vdot, 5000),
    tenK: predictRaceTimeSec(vdot, 10000),
    halfMarathon: predictRaceTimeSec(vdot, 21097.5),
    marathon: predictRaceTimeSec(vdot, 42195),
  };
}

export function formatPace(secPerKm: number): string {
  if (!secPerKm || !Number.isFinite(secPerKm) || secPerKm <= 0) return '—';
  const rounded = Math.round(secPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatDuration(totalSec: number): string {
  if (!totalSec || !Number.isFinite(totalSec) || totalSec <= 0) return '—';
  const s = Math.round(totalSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  }
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

export function parseHmsToSeconds(hms: string): number {
  const parts = hms.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

export function parseHalfMarathonTimeSec(raw: string): number {
  const cleaned = raw.trim().toLowerCase().replace(',', '.');
  if (!cleaned) return 0;

  // Colon formats: H:MM:SS or H:MM (where 1 <= H <= 5)
  if (cleaned.includes(':')) {
    const parts = cleaned.split(':').map((p) => p.trim());
    if (parts.some((p) => p === '' || !/^\d+$/.test(p))) return 0;
    const nums = parts.map(Number);
    if (nums.length === 3) {
      const [h, m, s] = nums;
      if (m >= 60 || s >= 60) return 0;
      return h * 3600 + m * 60 + s;
    }
    if (nums.length === 2) {
      const [h, m] = nums;
      if (h >= 1 && h <= 5 && m >= 0 && m < 60) {
        return h * 3600 + m * 60;
      }
      return 0;
    }
    return 0;
  }

  // Human formats: 1h45, 1h 45m, 1h 45m 30s, 2h
  const hmsMatch = cleaned.match(
    /^(\d+)\s*h(?:\s*(\d{1,2})\s*(?:m|min)?)?(?:\s*(\d{1,2})\s*s?)?$/
  );
  if (hmsMatch) {
    const h = Number(hmsMatch[1]);
    const m = hmsMatch[2] ? Number(hmsMatch[2]) : 0;
    const s = hmsMatch[3] ? Number(hmsMatch[3]) : 0;
    if (m >= 60 || s >= 60) return 0;
    return h * 3600 + m * 60 + s;
  }

  // Plain minutes: 60..300 (e.g. "105" -> 1:45:00)
  if (/^\d+$/.test(cleaned)) {
    const mins = Number(cleaned);
    if (mins >= 60 && mins <= 300) {
      return mins * 60;
    }
  }

  return 0;
}

export function formatDateEs(dateStr: string, opts?: Intl.DateTimeFormatOptions): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T12:00:00`);
  return d.toLocaleDateString(
    'es-ES',
    opts || { day: 'numeric', month: 'short' }
  );
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromDate: string, toDate: string): number {
  const a = new Date(`${fromDate}T12:00:00`).getTime();
  const b = new Date(`${toDate}T12:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCategoryMeta(cat: WorkoutCategory): {
  label: string;
  color: string;
  bg: string;
} {
  switch (cat) {
    case 'easy':
      return { label: 'Rodaje suave', color: '#14B8A6', bg: 'rgba(20, 184, 166, 0.14)' };
    case 'recovery':
      return { label: 'Recuperación', color: '#38BDF8', bg: 'rgba(56, 189, 248, 0.14)' };
    case 'long':
      return { label: 'Tirada larga', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.16)' };
    case 'tempo':
      return { label: 'Tempo / Umbral', color: '#FB923C', bg: 'rgba(251, 146, 60, 0.16)' };
    case 'intervals':
      return { label: 'Series VO₂', color: '#F43F5E', bg: 'rgba(244, 63, 94, 0.16)' };
    case 'race':
      return { label: 'Carrera 21K', color: '#FDE047', bg: 'rgba(253, 224, 71, 0.18)' };
    default:
      return { label: 'Descanso', color: '#64748B', bg: 'rgba(100, 116, 139, 0.12)' };
  }
}

export function isRunActivity(type?: string): boolean {
  return /run|trail|track/i.test(String(type || ''));
}

export function isCrossfitActivity(type?: string, name?: string): boolean {
  if (isRunActivity(type)) return false;
  return /crossfit|hiit|functional|strength|weight|workout|circuit|gym|fitness|wod|fuerza|funcional/i.test(
    `${type || ''} ${name || ''}`
  );
}

export function getActivityMeta(
  type?: string,
  name?: string
): {
  kind: 'run' | 'crossfit' | 'other';
  label: string;
  shortLabel: string;
  color: string;
  bg: string;
} {
  if (isRunActivity(type)) {
    return {
      kind: 'run',
      label: 'Carrera',
      shortLabel: 'Run',
      color: '#14B8A6',
      bg: 'rgba(20, 184, 166, 0.14)',
    };
  }
  if (isCrossfitActivity(type, name)) {
    return {
      kind: 'crossfit',
      label: 'CrossFit / Fuerza',
      shortLabel: 'CF',
      color: '#38BDF8',
      bg: 'rgba(56, 189, 248, 0.15)',
    };
  }
  const cleanType = String(type || 'Entreno').trim();
  return {
    kind: 'other',
    label: cleanType,
    shortLabel: cleanType.slice(0, 3),
    color: '#94A3B8',
    bg: 'rgba(148, 163, 184, 0.14)',
  };
}

export const METHODOLOGY_INFO: Record<
  PlanMethodology,
  { name: string; source: string; summary: string }
> = {
  daniels: {
    name: 'Jack Daniels VDOT',
    source: 'Inspirado en Apollo-Running y trainctl',
    summary: 'Zonas científicas a partir de tu marca previa en 21K. Combina umbral (T), series VO₂ (I) y tiradas progresivas.',
  },
  higdon: {
    name: 'Hal Higdon Intermedio',
    source: 'Estructura progresiva clásica 21K',
    summary: 'Ideal si ya corriste una media y buscas consolidar volumen con 1 día de calidad y tirada larga creciente.',
  },
  pfitzinger: {
    name: 'Sub-Umbral Progresivo',
    source: 'Inspirado en bloques noruegos / umbral',
    summary: 'Énfasis en trabajo sostenido justo por debajo del ritmo umbral para maximizar resistencia específica 21.1K.',
  },
};

function makeEasyWorkout(
  date: string,
  km: number,
  zones: PaceZones,
  weekNumber: number,
  phase: PlannedWorkoutDraft['phase'],
  isRecovery = false
): PlannedWorkoutDraft {
  const dist = Math.max(4, Math.round(km * 10) / 10);
  const pMin = isRecovery ? zones.easyMax : zones.easyMin;
  const pMax = isRecovery ? zones.easyMax + 15 : zones.easyMax;
  return {
    date,
    title: isRecovery ? `Recuperación ${dist} km` : `Rodaje suave ${dist} km`,
    category: isRecovery ? 'recovery' : 'easy',
    targetDistanceKm: dist,
    targetPaceMinSec: pMin,
    targetPaceMaxSec: pMax,
    intervalsSyntax: `Calentamiento\n- 1km ${formatPace(pMax)}/km Pace intensity=warmup\n\nBloque principal\n- ${Math.max(2, Math.round((dist - 1) * 10) / 10)}km ${formatPace(pMin)}-${formatPace(pMax)}/km Pace intensity=active`,
    notes: isRecovery
      ? 'Ritmo muy cómodo para soltar piernas. Mantén pulso en Z1-Z2 bajo.'
      : 'Esfuerzo conversacional (Z2). Termina con sensación de poder seguir 30 min más.',
    weekNumber,
    phase,
  };
}

function makeTempoWorkout(
  date: string,
  totalKm: number,
  zones: PaceZones,
  methodology: PlanMethodology,
  weekNumber: number,
  phase: PlannedWorkoutDraft['phase']
): PlannedWorkoutDraft {
  const wu = 2;
  const cd = 1.5;
  const mainKm = Math.max(3, Math.round((totalKm - wu - cd) * 10) / 10);
  const fast = methodology === 'pfitzinger' ? zones.threshold + 4 : zones.threshold - 2;
  const slow = methodology === 'pfitzinger' ? zones.halfMarathon : zones.threshold + 8;

  if (methodology === 'pfitzinger' && mainKm >= 5) {
    const reps = mainKm >= 8 ? 3 : 2;
    const blockMin = reps === 3 ? 10 : 12;
    return {
      date,
      title: `Sub-umbral ${reps}×${blockMin} min`,
      category: 'tempo',
      targetDistanceKm: Math.round(totalKm * 10) / 10,
      targetPaceMinSec: fast,
      targetPaceMaxSec: slow,
      intervalsSyntax: `Calentamiento\n- ${wu}km ${formatPace(zones.easyMin)}-${formatPace(zones.easyMax)}/km Pace intensity=warmup\n\nSub-umbral ${reps}x\n- ${blockMin}m ${formatPace(fast)}-${formatPace(slow)}/km Pace intensity=active\n- 2m Z1 Pace intensity=rest\n\nVuelta a la calma\n- ${cd}km ${formatPace(zones.easyMax)}/km Pace intensity=cooldown`,
      notes: 'Controla el esfuerzo para no pasar de umbral anaeróbico. Recuperación al trote suave Z1.',
      weekNumber,
      phase,
    };
  }

  return {
    date,
    title: `Tempo continuo ${mainKm} km`,
    category: 'tempo',
    targetDistanceKm: Math.round(totalKm * 10) / 10,
    targetPaceMinSec: fast,
    targetPaceMaxSec: slow,
    intervalsSyntax: `Calentamiento\n- ${wu}km ${formatPace(zones.easyMin)}-${formatPace(zones.easyMax)}/km Pace intensity=warmup\n\nRitmo umbral\n- ${mainKm}km ${formatPace(fast)}-${formatPace(slow)}/km Pace intensity=active\n\nVuelta a la calma\n- ${cd}km ${formatPace(zones.easyMax)}/km Pace intensity=cooldown`,
    notes: 'Bloque sostenido a ritmo "cómodamente duro". Clave para sostener el ritmo objetivo en el km 15-21.',
    weekNumber,
    phase,
  };
}

function makeIntervalsWorkout(
  date: string,
  totalKm: number,
  zones: PaceZones,
  weekNumber: number,
  phase: PlannedWorkoutDraft['phase']
): PlannedWorkoutDraft {
  const isPeak = phase === 'Peak' || phase === 'Build';
  const reps = totalKm >= 11 ? 6 : totalKm >= 9 ? 5 : 4;
  const repDist = isPeak ? '1km' : '800mtr';
  const fast = isPeak ? zones.interval : zones.interval - 4;
  const slow = isPeak ? zones.interval + 6 : zones.interval + 3;
  const restTime = isPeak ? '2m30s' : '2m';

  return {
    date,
    title: `Series ${reps}×${repDist === '1km' ? '1000m' : '800m'}`,
    category: 'intervals',
    targetDistanceKm: Math.round(totalKm * 10) / 10,
    targetPaceMinSec: fast,
    targetPaceMaxSec: slow,
    intervalsSyntax: `Calentamiento\n- 2km ${formatPace(zones.easyMin)}-${formatPace(zones.easyMax)}/km Pace intensity=warmup\n\nSeries ${reps}x\n- ${repDist} ${formatPace(fast)}-${formatPace(slow)}/km Pace intensity=active\n- ${restTime} Z1 Pace intensity=rest\n\nVuelta a la calma\n- 1500mtr ${formatPace(zones.easyMax)}/km Pace intensity=cooldown`,
    notes: 'Busca uniformidad entre repeticiones. Las recuperaciones usan Z1 Pace explícito para lectura correcta en tu Huawei Watch.',
    weekNumber,
    phase,
  };
}

function makeLongRunWorkout(
  date: string,
  km: number,
  zones: PaceZones,
  weekNumber: number,
  phase: PlannedWorkoutDraft['phase']
): PlannedWorkoutDraft {
  const dist = Math.max(8, Math.round(km * 10) / 10);
  const hasFinishBlock = (phase === 'Build' || phase === 'Peak') && dist >= 14;
  if (hasFinishBlock) {
    const easyKm = Math.round((dist - 4) * 10) / 10;
    return {
      date,
      title: `Tirada larga ${dist} km (final 21K)`,
      category: 'long',
      targetDistanceKm: dist,
      targetPaceMinSec: zones.halfMarathon,
      targetPaceMaxSec: zones.easyMax,
      intervalsSyntax: `Bloque aeróbico\n- ${easyKm}km ${formatPace(zones.easyMin)}-${formatPace(zones.easyMax)}/km Pace intensity=warmup\n\nCierre ritmo media\n- 3km ${formatPace(zones.halfMarathon - 2)}-${formatPace(zones.halfMarathon + 6)}/km Pace intensity=active\n\nSoltar\n- 1km ${formatPace(zones.easyMax)}/km Pace intensity=cooldown`,
      notes: 'Simula la fatiga final de la media maratón. Practica gel/hidratación cada 35-40 min.',
      weekNumber,
      phase,
    };
  }
  return {
    date,
    title: `Tirada larga ${dist} km`,
    category: 'long',
    targetDistanceKm: dist,
    targetPaceMinSec: zones.easyMin,
    targetPaceMaxSec: zones.easyMax,
    intervalsSyntax: `Tirada aeróbica\n- ${dist}km ${formatPace(zones.easyMin)}-${formatPace(zones.easyMax)}/km Pace intensity=active`,
    notes: 'Construye base mitocondrial y resistencia muscular. No fuerces el ritmo aunque te sientas fresco.',
    weekNumber,
    phase,
  };
}

function pickTrainingOffsets(weeklyDays: number, longRunDay: number): {
  qualityOffset: number;
  secondaryQualityOffset: number | null;
  easyOffsets: number[];
  longOffset: number;
} {
  // Offsets from Monday (0=Mon .. 6=Sun)
  const monBasedLong = (longRunDay + 6) % 7;
  const preferredByDays: Record<number, number[]> = {
    3: [1, 3, monBasedLong],
    4: [1, 3, 5, monBasedLong],
    5: [1, 2, 3, 5, monBasedLong],
    6: [0, 1, 2, 3, 5, monBasedLong],
  };
  const set = new Set<number>(preferredByDays[Math.max(3, Math.min(6, weeklyDays))] || preferredByDays[4]);
  // Ensure unique count == weeklyDays
  for (let d = 0; d < 7 && set.size < weeklyDays; d++) {
    set.add(d);
  }
  const sorted = Array.from(set).sort((a, b) => a - b);
  const nonLong = sorted.filter((d) => d !== monBasedLong);
  const qualityOffset = nonLong[0] ?? 1;
  const secondaryQualityOffset = weeklyDays >= 5 ? (nonLong[2] ?? nonLong[1] ?? null) : null;
  const easyOffsets = nonLong.filter((d) => d !== qualityOffset && d !== secondaryQualityOffset);
  return { qualityOffset, secondaryQualityOffset, easyOffsets, longOffset: monBasedLong };
}

export function generateHalfMarathonPlan(config: PlanConfig): {
  vdot: number;
  zones: PaceZones;
  workouts: PlannedWorkoutDraft[];
  totalWeeks: number;
} {
  const vdot = calculateVdot(21097.5, config.previousHalfTimeSec);
  const zones = getPaceZones(vdot);
  const today = todayIso();
  const rawDaysToRace = daysBetween(today, config.raceDate);
  const daysToRace = Math.max(7, rawDaysToRace);
  const weeksUntilRace = Math.ceil(daysToRace / 7);
  const isRaceInHorizon = weeksUntilRace <= 24;
  const totalWeeks = isRaceInHorizon ? Math.max(2, weeksUntilRace) : 24;

  // Anchor Monday of the first plan week
  const todayObj = new Date(`${today}T12:00:00`);
  const todayDiffToMon = (todayObj.getDay() + 6) % 7;
  let planMonday: string;
  if (isRaceInHorizon) {
    const startRaw = addDays(config.raceDate, -(totalWeeks * 7 - 1));
    const startDateObj = new Date(`${startRaw}T12:00:00`);
    const diffToMon = (startDateObj.getDay() + 6) % 7;
    planMonday = addDays(startRaw, -diffToMon);
  } else {
    planMonday = addDays(today, -todayDiffToMon);
  }

  const baseKm = Math.max(10, Math.min(120, config.currentWeeklyKm || 35));
  const peakTarget = Math.min(
    130,
    Math.round(baseKm * (config.methodology === 'pfitzinger' ? 1.48 : config.methodology === 'daniels' ? 1.42 : 1.32))
  );

  const workouts: PlannedWorkoutDraft[] = [];
  const slots = pickTrainingOffsets(config.weeklyDays, config.longRunDay);

  for (let w = 0; w < totalWeeks; w++) {
    const weekNumber = w + 1;
    const progress = totalWeeks <= 1 ? 1 : w / (totalWeeks - 1);
    const weeksLeft = isRaceInHorizon ? totalWeeks - weekNumber : 99;

    let phase: PlannedWorkoutDraft['phase'] = 'Base';
    if (isRaceInHorizon && weeksLeft === 0) phase = 'Race';
    else if (isRaceInHorizon && weeksLeft <= 1 && totalWeeks >= 4) phase = 'Taper';
    else if (progress >= 0.65) phase = 'Peak';
    else if (progress >= 0.3) phase = 'Build';

    // Progressive volume with 3:1 recovery weeks and taper
    const isRecoveryWeek = phase !== 'Race' && phase !== 'Taper' && weekNumber % 4 === 0;
    const isTaperWeek = phase === 'Taper';

    const weekKm =
      isRaceInHorizon && weeksLeft === 0
        ? Math.max(24, Math.round(baseKm * 0.85))
        : Math.max(
            12,
            Math.round(
              (baseKm + (peakTarget - baseKm) * Math.min(1, progress * 1.15)) *
                (isRecoveryWeek ? 0.8 : isTaperWeek ? 0.72 : 1)
            )
          );

    const weekMonday = addDays(planMonday, w * 7);

    if (isRaceInHorizon && weeksLeft === 0) {
      // Race week
      const activationDate = addDays(config.raceDate, -4);
      const shakeoutDate = addDays(config.raceDate, -2);
      if (activationDate >= today) {
        workouts.push({
          date: activationDate,
          title: 'Activación 6 km + progresivos',
          category: 'easy',
          targetDistanceKm: 6,
          targetPaceMinSec: zones.easyMin,
          targetPaceMaxSec: zones.easyMax,
          intervalsSyntax: `Rodaje suave\n- 5km ${formatPace(zones.easyMin)}-${formatPace(zones.easyMax)}/km Pace intensity=active\n\nProgresivos 4x\n- 20s ${formatPace(zones.repetition)}/km Pace intensity=active\n- 40s Z1 Pace intensity=rest`,
          notes: 'Piernas frescas y reactivas. Evita fatigarte.',
          weekNumber,
          phase: 'Race',
        });
      }
      if (shakeoutDate >= today) {
        workouts.push(makeEasyWorkout(shakeoutDate, 4, zones, weekNumber, 'Race', true));
      }
      workouts.push({
        date: config.raceDate,
        title: config.raceName || 'Media Maratón 21.1K',
        category: 'race',
        targetDistanceKm: 21.1,
        targetPaceMinSec: zones.halfMarathon - 4,
        targetPaceMaxSec: zones.halfMarathon + 6,
        intervalsSyntax: `Carrera objetivo 21.1K\n- 21100mtr ${formatPace(zones.halfMarathon - 4)}-${formatPace(zones.halfMarathon + 6)}/km Pace intensity=active`,
        notes: 'Sal 3-5 seg/km más prudente en los primeros 3 km. Disfruta y progresa a partir del km 14.',
        weekNumber,
        phase: 'Race',
      });
      continue;
    }

    const longKm = Math.min(22, Math.max(8, Math.round(weekKm * (config.weeklyDays <= 3 ? 0.44 : 0.34))));
    const qualityKm = Math.max(6, Math.round(weekKm * 0.22));
    const secondaryKm = slots.secondaryQualityOffset !== null ? Math.max(6, Math.round(weekKm * 0.18)) : 0;
    const remainingKm = Math.max(3 * Math.max(1, slots.easyOffsets.length), weekKm - longKm - qualityKm - secondaryKm);
    const easyEachKm = slots.easyOffsets.length > 0 ? remainingKm / slots.easyOffsets.length : 6;

    // Quality 1: alternate tempo & intervals (Higdon leans more on tempo)
    const qDate = addDays(weekMonday, slots.qualityOffset);
    if (qDate >= today && qDate < config.raceDate) {
      const useIntervals =
        config.methodology === 'daniels'
          ? weekNumber % 2 === 0
          : config.methodology === 'higdon'
            ? weekNumber % 3 === 0
            : false;
      workouts.push(
        useIntervals
          ? makeIntervalsWorkout(qDate, qualityKm, zones, weekNumber, phase)
          : makeTempoWorkout(qDate, qualityKm, zones, config.methodology, weekNumber, phase)
      );
    }

    // Quality 2 (when 5-6 days/week)
    if (slots.secondaryQualityOffset !== null) {
      const q2Date = addDays(weekMonday, slots.secondaryQualityOffset);
      if (q2Date >= today && q2Date < config.raceDate) {
        if (config.methodology === 'pfitzinger') {
          workouts.push(makeTempoWorkout(q2Date, secondaryKm, zones, 'pfitzinger', weekNumber, phase));
        } else {
          workouts.push(makeIntervalsWorkout(q2Date, secondaryKm, zones, weekNumber, phase));
        }
      }
    }

    // Easy / recovery runs
    slots.easyOffsets.forEach((off, idx) => {
      const eDate = addDays(weekMonday, off);
      if (eDate >= today && eDate < config.raceDate) {
        workouts.push(makeEasyWorkout(eDate, easyEachKm, zones, weekNumber, phase, idx === 0 && isRecoveryWeek));
      }
    });

    // Long run
    const lDate = addDays(weekMonday, slots.longOffset);
    if (lDate >= today && lDate < config.raceDate) {
      workouts.push(makeLongRunWorkout(lDate, longKm, zones, weekNumber, phase));
    }
  }

  // Long-horizon plans (>24 weeks): also place the target race day on the calendar
  if (!isRaceInHorizon) {
    workouts.push({
      date: config.raceDate,
      title: config.raceName || 'Media Maratón 21.1K',
      category: 'race',
      targetDistanceKm: 21.1,
      targetPaceMinSec: zones.halfMarathon - 4,
      targetPaceMaxSec: zones.halfMarathon + 6,
      intervalsSyntax: `Carrera objetivo 21.1K\n- 21100mtr ${formatPace(zones.halfMarathon - 4)}-${formatPace(zones.halfMarathon + 6)}/km Pace intensity=active`,
      notes: 'Bloque inicial de 24 semanas desde hoy. Sal 3-5 seg/km más prudente en los primeros 3 km y progresa desde el km 14.',
      weekNumber: Math.min(52, weeksUntilRace),
      phase: 'Race',
    });
  }

  // Sanitize every draft so it strictly conforms to Firestore security rules
  const sanitized = workouts
    .map((w) => {
      const minPace = Math.max(0, Math.min(1200, Math.round(w.targetPaceMinSec)));
      const maxPace = Math.max(minPace, Math.min(1200, Math.round(w.targetPaceMaxSec)));
      return {
        ...w,
        targetDistanceKm: Math.max(0, Math.min(100, Math.round(w.targetDistanceKm * 10) / 10)),
        targetPaceMinSec: minPace,
        targetPaceMaxSec: maxPace,
        weekNumber: Math.max(1, Math.min(52, Math.round(w.weekNumber))),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  return { vdot, zones, workouts: sanitized, totalWeeks };
}
