export type Frequency = 'daily' | 'weekly';
export type Priority = 'high' | 'medium' | 'low';

export const VALID_PRIORITIES: readonly Priority[] = ['high', 'medium', 'low'] as const;
export const DEFAULT_PRIORITY: Priority = 'medium';

export function isPriority(value: unknown): value is Priority {
  return typeof value === 'string' && (VALID_PRIORITIES as readonly string[]).includes(value);
}

export function normalizePriority(value: unknown, fallback: Priority = DEFAULT_PRIORITY): Priority {
  if (isPriority(value)) return value;
  return fallback;
}

export interface HabitLog {
  date: string; // YYYY-MM-DD
  completedAt: string; // ISO timestamp
  note?: string;
}

export interface Habit {
  id: string;
  title: string;
  description?: string;
  frequency: Frequency;
  priority: Priority;
  tags: string[];
  createdAt: string; // ISO timestamp
  archived: boolean;
  history: HabitLog[];
}

export interface HabitStore {
  version: number;
  habits: Habit[];
}

export interface StreakInfo {
  currentStreak: number;
  longestStreak: number;
  isCompletedToday: boolean;
}

export interface HabitWithStreak extends Habit {
  streak: StreakInfo;
}

export interface HabitStats {
  totalHabits: number;
  activeHabits: number;
  completedToday: number;
  completionRateToday: number;
  totalCompletions: number;
  topStreaks: {
    habitId: string;
    title: string;
    currentStreak: number;
    longestStreak: number;
  }[];
}
