import { addDays, generateHalfMarathonPlan, todayIso } from './runningMath';

export interface ActivityItem {
  id: string;
  name: string;
  type: string;
  date: string;
  startDateLocal: string;
  distanceMeters: number;
  movingTimeSec: number;
  elapsedTimeSec?: number;
  recordingTimeSec?: number;
  pausedTimeSec?: number;
  avgPaceSecPerKm: number;
  avgHr: number;
  maxHr: number;
  elevationGain: number;
  trainingLoad: number;
  cadence: number;
  calories: number;
  vo2max: number;
}

export interface WellnessItem {
  id: string;
  date: string;
  restingHR: number;
  hrv: number;
  sleepSecs: number;
  sleepScore: number;
  steps: number;
  weight: number;
  vo2max: number;
  ctl: number;
  atl: number;
}

export interface PlannedWorkoutItem {
  id: string;
  ownerId: string;
  date: string;
  title: string;
  category: 'easy' | 'long' | 'tempo' | 'intervals' | 'race' | 'recovery' | 'rest';
  targetDistanceKm: number;
  targetPaceMinSec: number;
  targetPaceMaxSec: number;
  intervalsSyntax: string;
  notes: string;
  completed: boolean;
  syncedToIntervals: boolean;
  intervalsEventId?: string;
  weekNumber: number;
  phase: 'Base' | 'Build' | 'Peak' | 'Taper' | 'Race' | 'Custom';
  createdAt: string;
  updatedAt: string;
}

export interface AthleteProfileData {
  ownerId: string;
  displayName: string;
  raceName: string;
  raceDate: string;
  previousHalfTimeSec: number;
  vdot: number;
  weeklyDays: number;
  longRunDay: number;
  currentWeeklyKm: number;
  planMethodology: 'daniels' | 'higdon' | 'pfitzinger';
  updatedAt: string;
}

export function buildDemoData(): {
  profile: AthleteProfileData;
  activities: ActivityItem[];
  wellness: WellnessItem[];
  planned: PlannedWorkoutItem[];
} {
  const today = todayIso();
  const raceDate = addDays(today, 68);
  const nowIso = new Date().toISOString();

  const generated = generateHalfMarathonPlan({
    raceName: 'Media Maratón Ciudad de Valencia',
    raceDate,
    previousHalfTimeSec: 6180, // 1:43:00
    weeklyDays: 4,
    longRunDay: 0,
    currentWeeklyKm: 40,
    methodology: 'daniels',
  });

  const sampleRuns: Array<{ offset: number; name: string; km: number; pace: number; hr: number; maxHr: number; elev: number; load: number; cad: number }> = [
    { offset: -74, name: 'Rodaje base matinal', km: 8.2, pace: 318, hr: 146, maxHr: 158, elev: 42, load: 54, cad: 171 },
    { offset: -71, name: 'Progresivo parque', km: 10.0, pace: 304, hr: 156, maxHr: 172, elev: 55, load: 74, cad: 174 },
    { offset: -67, name: 'Tirada larga aeróbica', km: 14.5, pace: 319, hr: 148, maxHr: 162, elev: 78, load: 96, cad: 170 },
    { offset: -62, name: 'Rodaje suave', km: 7.5, pace: 316, hr: 144, maxHr: 155, elev: 31, load: 48, cad: 172 },
    { offset: -59, name: 'Tempo 4 km', km: 9.0, pace: 292, hr: 163, maxHr: 177, elev: 48, load: 79, cad: 177 },
    { offset: -54, name: 'Tirada larga', km: 16.0, pace: 314, hr: 149, maxHr: 164, elev: 92, load: 110, cad: 172 },
    { offset: -49, name: 'Series 5×800m', km: 8.8, pace: 284, hr: 166, maxHr: 184, elev: 24, load: 82, cad: 180 },
    { offset: -45, name: 'Rodaje regenerativo', km: 6.8, pace: 322, hr: 139, maxHr: 151, elev: 20, load: 39, cad: 169 },
    { offset: -41, name: 'Tirada larga', km: 17.2, pace: 310, hr: 150, maxHr: 166, elev: 108, load: 121, cad: 173 },
    { offset: -36, name: 'Tempo sostenido', km: 10.5, pace: 289, hr: 164, maxHr: 178, elev: 60, load: 92, cad: 178 },
    { offset: -32, name: 'Rodaje aeróbico', km: 9.4, pace: 306, hr: 146, maxHr: 159, elev: 45, load: 63, cad: 174 },
    { offset: -27, name: 'Series 5×1000m', km: 10.2, pace: 279, hr: 167, maxHr: 185, elev: 18, load: 95, cad: 181 },
    { offset: -23, name: 'Tirada larga progresiva', km: 18.0, pace: 304, hr: 151, maxHr: 169, elev: 115, load: 132, cad: 175 },
    { offset: -18, name: 'Rodaje suave Z2', km: 8.5, pace: 305, hr: 142, maxHr: 154, elev: 36, load: 55, cad: 174 },
    { offset: -14, name: 'Tempo umbral 6 km', km: 11.0, pace: 283, hr: 163, maxHr: 176, elev: 52, load: 98, cad: 179 },
    { offset: -10, name: 'Recuperación activa', km: 6.4, pace: 314, hr: 137, maxHr: 147, elev: 22, load: 36, cad: 171 },
    { offset: -6, name: 'Series 6×1000m', km: 11.2, pace: 275, hr: 165, maxHr: 184, elev: 15, load: 104, cad: 182 },
    { offset: -3, name: 'Tirada larga ritmo 21K', km: 16.5, pace: 294, hr: 154, maxHr: 171, elev: 88, load: 128, cad: 176 },
    { offset: -1, name: 'Rodaje aeróbico matinal', km: 10.4, pace: 284, hr: 149, maxHr: 164, elev: 64, load: 78, cad: 177 },
  ];

  const activities: ActivityItem[] = sampleRuns.map((r, i) => {
    const date = addDays(today, r.offset);
    const movingTimeSec = Math.round(r.km * r.pace);
    const pausedTimeSec = i === 18 ? 145 : i === 16 ? 260 : i === 17 ? 195 : 0;
    const elapsedTimeSec = movingTimeSec + pausedTimeSec;
    return {
      id: `demo-act-${i}`,
      name: r.name,
      type: 'Run',
      date,
      startDateLocal: `${date}T07:30:00`,
      distanceMeters: Math.round(r.km * 1000),
      movingTimeSec,
      elapsedTimeSec,
      recordingTimeSec: movingTimeSec,
      pausedTimeSec,
      avgPaceSecPerKm: r.pace,
      avgHr: r.hr,
      maxHr: r.maxHr,
      elevationGain: r.elev,
      trainingLoad: r.load,
      cadence: r.cad,
      calories: Math.round(r.km * 66),
      vo2max: 51 + Math.floor(i / 6),
    };
  });

  const sampleCrossfit = [
    { offset: -2, name: 'WOD Fuerza + Metcon', minutes: 52, pausedSec: 180, hr: 146, maxHr: 178, kcal: 465, load: 62 },
    { offset: -5, name: 'CrossFit EMOM', minutes: 44, pausedSec: 90, hr: 152, maxHr: 181, kcal: 410, load: 58 },
    { offset: -9, name: 'Fuerza funcional', minutes: 48, pausedSec: 120, hr: 138, maxHr: 169, kcal: 390, load: 49 },
  ].map((c, i) => {
    const date = addDays(today, c.offset);
    const movingTimeSec = c.minutes * 60;
    return {
      id: `demo-cf-${i}`,
      name: c.name,
      type: 'Crossfit',
      date,
      startDateLocal: `${date}T19:00:00`,
      distanceMeters: 0,
      movingTimeSec,
      elapsedTimeSec: movingTimeSec + c.pausedSec,
      recordingTimeSec: movingTimeSec,
      pausedTimeSec: c.pausedSec,
      avgPaceSecPerKm: 0,
      avgHr: c.hr,
      maxHr: c.maxHr,
      elevationGain: 0,
      trainingLoad: c.load,
      cadence: 0,
      calories: c.kcal,
      vo2max: 0,
    };
  });

  activities.push(...sampleCrossfit);
  activities.sort((a, b) => b.date.localeCompare(a.date));

  const wellness: WellnessItem[] = Array.from({ length: 21 }).map((_, idx) => {
    const offset = -idx;
    const date = addDays(today, offset);
    return {
      id: `demo-well-${idx}`,
      date,
      restingHR: 49 + (idx % 3),
      hrv: 62 - (idx % 7) + (idx < 4 ? 4 : 0),
      sleepSecs: 26400 + ((idx * 1300) % 4200),
      sleepScore: 81 + ((idx * 3) % 12),
      steps: 9400 + ((idx * 1700) % 5200),
      weight: 71.2,
      vo2max: 54,
      ctl: Math.round(48 - idx * 0.2),
      atl: Math.round(52 - idx * 0.4 + (idx % 4)),
    };
  });

  const planned: PlannedWorkoutItem[] = generated.workouts.map((w, idx) => ({
    ...w,
    id: `demo-plan-${idx}`,
    ownerId: 'demo',
    completed: false,
    syncedToIntervals: idx < 3,
    intervalsEventId: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  return {
    profile: {
      ownerId: 'demo',
      displayName: 'Modo vista previa',
      raceName: 'Media Maratón Ciudad de Valencia',
      raceDate,
      previousHalfTimeSec: 6180,
      vdot: generated.vdot,
      weeklyDays: 4,
      longRunDay: 0,
      currentWeeklyKm: 40,
      planMethodology: 'daniels',
      updatedAt: nowIso,
    },
    activities,
    wellness,
    planned,
  };
}
