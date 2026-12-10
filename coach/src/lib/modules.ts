/**
 * The member app's features a gym can start its members with (app/src/core/features/registry.ts).
 * Members can still switch any of them on or off for themselves. modules.test.ts keeps this list in
 * step with the app's registry.
 */
export interface ModuleInfo {
  id: string;
  name: string;
  detail: string;
  group: 'Training' | 'Nutrition' | 'Body' | 'Lifestyle' | 'Motivation' | 'Coaching' | 'Devices';
}

export const MODULES: ModuleInfo[] = [
  { id: 'workouts', name: 'Workouts', detail: 'Gym logger, rest timer, records and routines', group: 'Training' },
  { id: 'cardio', name: 'Cardio', detail: 'Runs, rides and other cardio, interval timer', group: 'Training' },
  { id: 'gps', name: 'GPS tracking', detail: 'Record runs and rides (phone app)', group: 'Training' },
  { id: 'food', name: 'Food logging', detail: 'Meals in plain words, calories and macros', group: 'Nutrition' },
  { id: 'water', name: 'Water', detail: 'Daily water intake', group: 'Nutrition' },
  { id: 'recipes', name: 'Recipe ideas', detail: 'Recipes from what’s in the kitchen (AI)', group: 'Nutrition' },
  { id: 'predictions', name: 'Predictions', detail: 'Weight forecast and goal date', group: 'Body' },
  { id: 'measurements', name: 'Measurements', detail: 'Waist, arms, chest and more', group: 'Body' },
  { id: 'body_comp', name: 'Body composition', detail: 'Body fat, lean mass and FFMI', group: 'Body' },
  { id: 'photos', name: 'Progress photos', detail: 'Private photo timeline (phone app)', group: 'Body' },
  { id: 'milestones', name: 'Milestones', detail: 'Checkpoints with predicted dates', group: 'Body' },
  { id: 'recovery', name: 'Recovery', detail: 'Daily readiness check-in and muscle recovery', group: 'Lifestyle' },
  { id: 'habits', name: 'Habits', detail: 'A daily checklist', group: 'Lifestyle' },
  { id: 'health', name: 'Health and supplements', detail: 'Supplements, blood pressure, lab results', group: 'Lifestyle' },
  { id: 'rank_physique', name: 'Physique pass', detail: 'Ranks for every muscle group', group: 'Motivation' },
  { id: 'rank_run', name: 'Run pass', detail: 'Age-graded running ranks', group: 'Motivation' },
  { id: 'achievements', name: 'Achievements', detail: 'Badges for milestones', group: 'Motivation' },
  { id: 'trainer', name: 'Your coach', detail: 'Messages, plans and weekly check-ins', group: 'Coaching' },
  { id: 'gym', name: 'Gym feed', detail: 'News, events, competitions and leaderboards', group: 'Coaching' },
  { id: 'booking', name: 'Book sessions', detail: 'Book batches, join waitlists, see sessions left in a pack', group: 'Coaching' },
  { id: 'assessments', name: 'Assessments', detail: 'Members see the assessments you share and what changed', group: 'Coaching' },
  { id: 'coach', name: 'AI notes', detail: 'Short AI notes on the weekly check-in', group: 'Coaching' },
  { id: 'wearables', name: 'Watches', detail: 'Steps, sleep and heart rate from watches', group: 'Devices' },
];

/** What a new gym starts with: training-first, coaching on, the rest light. */
export const DEFAULT_MODULES = ['workouts', 'cardio', 'gps', 'food', 'water', 'predictions', 'measurements', 'recovery', 'habits', 'achievements', 'rank_physique', 'trainer', 'gym', 'coach', 'wearables', 'booking', 'assessments'];

/** Features that need another one on (the app adds the dependency itself too). */
export const REQUIRES: Record<string, string[]> = { recipes: ['food'], gps: ['cardio'], rank_physique: ['workouts'], rank_run: ['gps'], coach: ['food'] };
