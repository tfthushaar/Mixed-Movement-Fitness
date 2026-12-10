/**
 * The tests a coach records in an assessment, grouped into templates by programme. The dashboard has
 * the same list (coach/src/lib/assessments.ts); the dashboard's assessments.test.ts keeps them in step.
 */
export interface MetricDef {
  label: string;
  unit: string;
  /** Which way is improvement; 'none' for numbers whose direction depends on the goal (weight). */
  better: 'up' | 'down' | 'none';
  min: number;
  max: number;
  step: number;
  help?: string;
}

export const METRICS: Record<string, MetricDef> = {
  weight_kg: { label: 'Weight', unit: 'kg', better: 'none', min: 20, max: 300, step: 0.1 },
  body_fat_pct: { label: 'Body fat', unit: '%', better: 'down', min: 3, max: 70, step: 0.1 },
  muscle_kg: { label: 'Muscle mass', unit: 'kg', better: 'up', min: 5, max: 120, step: 0.1 },
  waist_cm: { label: 'Waist', unit: 'cm', better: 'down', min: 40, max: 200, step: 0.5 },
  resting_hr: { label: 'Resting heart rate', unit: 'bpm', better: 'down', min: 30, max: 140, step: 1 },
  pushups: { label: 'Push-ups', unit: 'reps', better: 'up', min: 0, max: 200, step: 1, help: 'In one set, good form' },
  plank_s: { label: 'Plank', unit: 's', better: 'up', min: 0, max: 900, step: 1 },
  sit_reach_cm: { label: 'Sit and reach', unit: 'cm', better: 'up', min: -40, max: 60, step: 0.5 },
  pain_rest: { label: 'Pain at rest', unit: '/10', better: 'down', min: 0, max: 10, step: 1 },
  pain_move: { label: 'Pain on movement', unit: '/10', better: 'down', min: 0, max: 10, step: 1 },
  rom_deg: { label: 'Range of motion', unit: '°', better: 'up', min: 0, max: 200, step: 1, help: 'Of the affected joint' },
  function_score: { label: 'Daily function', unit: '/100', better: 'up', min: 0, max: 100, step: 1, help: 'How easy daily tasks are' },
  sit_to_stand_30s: { label: 'Sit to stand, 30 s', unit: 'reps', better: 'up', min: 0, max: 60, step: 1 },
  chair_stand_30s: { label: 'Chair stands, 30 s', unit: 'reps', better: 'up', min: 0, max: 60, step: 1, help: 'Arms crossed' },
  tug_s: { label: 'Timed up and go', unit: 's', better: 'down', min: 2, max: 120, step: 0.1, help: 'Stand, walk 3 m, turn, sit' },
  balance_s: { label: 'One-leg balance', unit: 's', better: 'up', min: 0, max: 120, step: 1 },
  walk_6min_m: { label: '6-minute walk', unit: 'm', better: 'up', min: 0, max: 1500, step: 5 },
};

export interface TemplateDef {
  name: string;
  detail: string;
  metrics: string[];
}

export const TEMPLATES: Record<string, TemplateDef> = {
  fitness: { name: 'Fitness', detail: 'Body, strength and mobility', metrics: ['weight_kg', 'body_fat_pct', 'waist_cm', 'resting_hr', 'pushups', 'plank_s', 'sit_reach_cm'] },
  rehab: { name: 'Rehab', detail: 'Pain, range of motion and function', metrics: ['pain_rest', 'pain_move', 'rom_deg', 'function_score', 'sit_to_stand_30s'] },
  senior: { name: 'Seniors', detail: 'Strength, balance and walking', metrics: ['chair_stand_30s', 'tug_s', 'balance_s', 'walk_6min_m'] },
  ems: { name: 'Body composition', detail: 'For EMS and fat-loss programmes', metrics: ['weight_kg', 'body_fat_pct', 'muscle_kg', 'waist_cm'] },
};

/** The template that suits a programme kind. */
export const templateFor = (kind: string | null | undefined): string => (kind === 'rehab' ? 'rehab' : kind === 'senior' ? 'senior' : kind === 'ems' ? 'ems' : 'fitness');

/** Change from first to latest, and whether it is an improvement. */
export function change(key: string, first: number | undefined, latest: number | undefined): { delta: number; good: boolean | null } | null {
  if (first == null || latest == null) return null;
  const delta = Math.round((latest - first) * 10) / 10;
  const better = METRICS[key]?.better ?? 'none';
  const good = better === 'none' || delta === 0 ? null : better === 'up' ? delta > 0 : delta < 0;
  return { delta, good };
}

/** Assessments are due again after this many days. */
export const REASSESS_DAYS = 42;
