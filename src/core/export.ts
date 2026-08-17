import { HabitWithStreak } from '../types.js';
import { getHabitsWithStreaks, calculateStreak } from './habits.js';

export type ExportFormat = 'json' | 'csv';

export const VALID_EXPORT_FORMATS: readonly ExportFormat[] = ['json', 'csv'] as const;
export const DEFAULT_EXPORT_FORMAT: ExportFormat = 'json';

export function isExportFormat(value: unknown): value is ExportFormat {
  return typeof value === 'string' && (VALID_EXPORT_FORMATS as readonly string[]).includes(value);
}

export function normalizeExportFormat(value: unknown, fallback: ExportFormat = DEFAULT_EXPORT_FORMAT): ExportFormat {
  if (isExportFormat(value)) return value;
  return fallback;
}

/**
 * Row shape used for CSV export and as the per-habit payload in JSON export.
 * Headers follow the columns required by the habit export spec.
 */
export interface HabitExportRow {
  id: string;
  title: string;
  frequency: string;
  tags: string;
  current_streak: number;
  longest_streak: number;
  total_completions: number;
  created_at: string;
}

export interface HabitJsonExportEntry extends HabitExportRow {
  description?: string;
  priority: string;
  archived: boolean;
  is_completed_today: boolean;
  history: { date: string; completedAt: string; note?: string }[];
}

export interface HabitExportPayload {
  exportedAt: string;
  version: 1;
  format: ExportFormat;
  count: number;
  habits: HabitJsonExportEntry[];
}

/**
 * Filter and prepare the list of habits for export, applying the
 * same archive handling as `list`.
 */
export function prepareHabitsForExport(
  store: Parameters<typeof getHabitsWithStreaks>[0],
  options?: { showArchived?: boolean },
  referenceDate: Date = new Date()
): HabitWithStreak[] {
  return getHabitsWithStreaks(store, { showArchived: options?.showArchived ?? false }, referenceDate);
}

/**
 * Build a CSV-friendly row for a single habit, normalizing tags to a
 * comma-separated list and surfacing streak stats alongside metadata.
 */
export function buildExportRow(habit: HabitWithStreak): HabitExportRow {
  const streak = habit.streak ?? calculateStreak(habit);
  return {
    id: habit.id,
    title: habit.title,
    frequency: habit.frequency,
    tags: habit.tags.join(','),
    current_streak: streak.currentStreak,
    longest_streak: streak.longestStreak,
    total_completions: habit.history.length,
    created_at: habit.createdAt,
  };
}

/**
 * Build the richer JSON entry for a single habit, including the full
 * completion history so downstream tooling can reconstruct streaks.
 */
export function buildJsonExportEntry(habit: HabitWithStreak): HabitJsonExportEntry {
  const row = buildExportRow(habit);
  return {
    ...row,
    description: habit.description,
    priority: habit.priority,
    archived: habit.archived,
    is_completed_today: habit.streak?.isCompletedToday ?? false,
    history: habit.history.map(log => ({
      date: log.date,
      completedAt: log.completedAt,
      note: log.note,
    })),
  };
}

/**
 * Properly escape a single CSV cell per RFC 4180: wrap in double-quotes
 * when the value contains a comma, quote, or newline; double any
 * embedded quotes.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.length === 0) return '';
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serialize the given habits to a CSV string using the export schema.
 */
export function exportAsCsv(habits: HabitWithStreak[]): string {
  const headers: (keyof HabitExportRow)[] = [
    'id',
    'title',
    'frequency',
    'tags',
    'current_streak',
    'longest_streak',
    'total_completions',
    'created_at',
  ];

  const lines: string[] = [];
  lines.push(headers.join(','));
  for (const habit of habits) {
    const row = buildExportRow(habit);
    lines.push(headers.map(h => escapeCsvCell(row[h])).join(','));
  }
  // Trailing newline keeps the file POSIX-friendly and matches
  // the convention used by `git`/`npm` tooling.
  return lines.join('\n') + '\n';
}

/**
 * Serialize the given habits to a pretty-printed JSON document including
 * the full completion history and aggregate metadata at the top level.
 */
export function exportAsJson(habits: HabitWithStreak[], exportedAt: Date = new Date()): string {
  const payload: HabitExportPayload = {
    exportedAt: exportedAt.toISOString(),
    version: 1,
    format: 'json',
    count: habits.length,
    habits: habits.map(buildJsonExportEntry),
  };
  return JSON.stringify(payload, null, 2) + '\n';
}

/**
 * Convenience dispatch used by the CLI: returns the textual serialization
 * for either format.
 */
export function serializeHabits(habits: HabitWithStreak[], format: ExportFormat): string {
  switch (format) {
    case 'csv':
      return exportAsCsv(habits);
    case 'json':
    default:
      return exportAsJson(habits);
  }
}
