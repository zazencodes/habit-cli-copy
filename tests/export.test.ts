import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  createHabit,
  completeHabit,
  deleteHabit,
} from '../src/core/habits.js';
import {
  exportAsCsv,
  exportAsJson,
  serializeHabits,
  buildExportRow,
  buildJsonExportEntry,
  escapeCsvCell,
  prepareHabitsForExport,
  normalizeExportFormat,
  isExportFormat,
  DEFAULT_EXPORT_FORMAT,
  VALID_EXPORT_FORMATS,
  HabitExportPayload,
} from '../src/core/export.js';
import { HabitStore, HabitWithStreak } from '../src/types.js';

function makeSeedStore(): HabitStore {
  let store: HabitStore = { version: 1, habits: [] };
  const { store: s1 } = createHabit(store, {
    title: 'Morning Meditation',
    description: '10 minutes of mindfulness',
    frequency: 'daily',
    priority: 'high',
    tags: ['health', 'mind'],
  });
  store = s1;
  const { store: s2 } = createHabit(store, {
    title: 'Weekly Planning',
    frequency: 'weekly',
    priority: 'medium',
    tags: ['productivity'],
  });
  store = s2;
  const { store: s3 } = createHabit(store, {
    title: 'Read "Clean Code", chapter 3', // quotes / comma in title
    frequency: 'daily',
    priority: 'low',
    tags: ['learning', 'reading,deep'],  // comma within a tag
  });
  store = s3;
  // Add some history for streaks
  store = completeHabit(store, 'Morning Meditation', { date: '2026-08-15' }).store;
  store = completeHabit(store, 'Morning Meditation', { date: '2026-08-16' }).store;
  store = completeHabit(store, 'Morning Meditation', { date: '2026-08-17' }).store;
  store = completeHabit(store, 'Read "Clean Code", chapter 3', {
    date: '2026-08-17',
    note: 'finished chapter\nwith notes', // newline in note
  }).store;
  return store;
}

describe('Export Utilities', () => {
  describe('Format normalization', () => {
    it('exposes json as the default export format', () => {
      expect(DEFAULT_EXPORT_FORMAT).toBe('json');
      expect(VALID_EXPORT_FORMATS).toContain('json');
      expect(VALID_EXPORT_FORMATS).toContain('csv');
    });

    it('normalizes and validates format values', () => {
      expect(isExportFormat('json')).toBe(true);
      expect(isExportFormat('csv')).toBe(true);
      expect(isExportFormat('yaml')).toBe(false);
      expect(isExportFormat(undefined)).toBe(false);
      expect(normalizeExportFormat('json')).toBe('json');
      expect(normalizeExportFormat('csv')).toBe('csv');
      expect(normalizeExportFormat('yaml')).toBe(DEFAULT_EXPORT_FORMAT);
      expect(normalizeExportFormat(undefined)).toBe(DEFAULT_EXPORT_FORMAT);
    });
  });

  describe('escapeCsvCell', () => {
    it('returns empty string for nullish values', () => {
      expect(escapeCsvCell(null)).toBe('');
      expect(escapeCsvCell(undefined)).toBe('');
      expect(escapeCsvCell('')).toBe('');
    });

    it('returns plain text unchanged', () => {
      expect(escapeCsvCell('hello')).toBe('hello');
      expect(escapeCsvCell(42)).toBe('42');
    });

    it('quotes and escapes cells with commas', () => {
      expect(escapeCsvCell('a,b')).toBe('"a,b"');
    });

    it('doubles embedded quotes per RFC 4180', () => {
      expect(escapeCsvCell('he said "hi"')).toBe('"he said ""hi"""');
    });

    it('quotes cells with newlines', () => {
      expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
      expect(escapeCsvCell('line1\r\nline2')).toBe('"line1\r\nline2"');
    });
  });

  describe('prepareHabitsForExport', () => {
    let store: HabitStore;

    beforeEach(() => {
      store = makeSeedStore();
    });

    it('excludes archived habits by default', () => {
      const archived = deleteHabit(store, 'Weekly Planning', false);
      const result = prepareHabitsForExport(archived.store);
      expect(result.map(h => h.title)).not.toContain('Weekly Planning');
    });

    it('includes archived habits when showArchived is true', () => {
      const archived = deleteHabit(store, 'Weekly Planning', false);
      const result = prepareHabitsForExport(archived.store, { showArchived: true });
      expect(result.map(h => h.title)).toContain('Weekly Planning');
    });

    it('attaches a streak object to each habit', () => {
      const result = prepareHabitsForExport(store);
      for (const habit of result) {
        expect(habit.streak).toBeTruthy();
        expect(typeof habit.streak.currentStreak).toBe('number');
        expect(typeof habit.streak.longestStreak).toBe('number');
      }
    });
  });

  describe('buildExportRow / buildJsonExportEntry', () => {
    it('produces a row with the CSV column set', () => {
      const store = makeSeedStore();
      const habits = prepareHabitsForExport(store);
      const row = buildExportRow(habits[0]);
      expect(Object.keys(row).sort()).toEqual(
        [
          'created_at',
          'current_streak',
          'frequency',
          'id',
          'longest_streak',
          'tags',
          'title',
          'total_completions',
        ].sort()
      );
      expect(row.tags).toBe('health,mind');
      expect(row.frequency).toBe('daily');
      expect(row.total_completions).toBe(3);
      expect(row.id).toMatch(/^h-\d+$/);
      expect(typeof row.created_at).toBe('string');
    });

    it('embeds full history and metadata in the JSON entry', () => {
      const store = makeSeedStore();
      // Use a deterministic reference date so streak/recency assertions are stable.
      const referenceDate = new Date('2026-09-01T12:00:00Z');
      const habits = prepareHabitsForExport(store, undefined, referenceDate);
      const entry = buildJsonExportEntry(habits[0]);
      expect(entry.history.length).toBe(3);
      expect(entry.history.every(h => typeof h.date === 'string')).toBe(true);
      expect(entry.priority).toBe('high');
      expect(entry.archived).toBe(false);
      expect(entry.is_completed_today).toBe(false);
      expect(entry.current_streak).toBe(0); // streak breaks since 2026-08-17
      expect(entry.longest_streak).toBe(3);
    });
  });

  describe('exportAsCsv', () => {
    it('produces the required header row', () => {
      const store = makeSeedStore();
      const habits = prepareHabitsForExport(store);
      const csv = exportAsCsv(habits);
      const [header] = csv.trimEnd().split('\n');
      expect(header).toBe(
        'id,title,frequency,tags,current_streak,longest_streak,total_completions,created_at'
      );
    });

    it('emits one data row per habit', () => {
      const store = makeSeedStore();
      const habits = prepareHabitsForExport(store);
      const lines = exportAsCsv(habits).trimEnd().split('\n');
      expect(lines.length).toBe(habits.length + 1);
    });

    it('escapes commas, quotes, and newlines in fields', () => {
      const store = makeSeedStore();
      const habits = prepareHabitsForExport(store);
      const csv = exportAsCsv(habits);
      // The third habit has a quoted/comma title and a comma-bearing tag
      expect(csv).toContain('"Read ""Clean Code"", chapter 3"');
      expect(csv).toContain('"learning,reading,deep"'); // tags join + escape
      // Newlines in notes should not break the row count
      const lines = csv.trimEnd().split('\n');
      expect(lines.length).toBe(habits.length + 1);
    });

    it('emits just the header when there are no habits', () => {
      const empty: HabitStore = { version: 1, habits: [] };
      const habits = prepareHabitsForExport(empty);
      const csv = exportAsCsv(habits);
      expect(csv).toBe(
        'id,title,frequency,tags,current_streak,longest_streak,total_completions,created_at\n'
      );
    });

    it('contains a trailing newline', () => {
      const store = makeSeedStore();
      const habits = prepareHabitsForExport(store);
      const csv = exportAsCsv(habits);
      expect(csv.endsWith('\n')).toBe(true);
    });
  });

  describe('exportAsJson', () => {
    it('round-trips through JSON.parse with the expected top-level shape', () => {
      const store = makeSeedStore();
      const habits = prepareHabitsForExport(store);
      const json = exportAsJson(habits, new Date('2026-08-17T12:00:00Z'));

      const parsed = JSON.parse(json) as HabitExportPayload;
      expect(parsed.version).toBe(1);
      expect(parsed.format).toBe('json');
      expect(parsed.exportedAt).toBe('2026-08-17T12:00:00.000Z');
      expect(parsed.count).toBe(habits.length);
      expect(parsed.habits.length).toBe(habits.length);
      expect(parsed.habits.every(h => Array.isArray(h.history))).toBe(true);
    });

    it('pretty-prints the document for human readability', () => {
      const store = makeSeedStore();
      const habits = prepareHabitsForExport(store);
      const json = exportAsJson(habits);
      expect(json.includes('\n  ')).toBe(true);
      expect(json.endsWith('\n')).toBe(true);
    });

    it('returns a valid JSON document for an empty store', () => {
      const empty: HabitStore = { version: 1, habits: [] };
      const habits = prepareHabitsForExport(empty);
      const json = exportAsJson(habits, new Date('2026-08-17T12:00:00Z'));
      const parsed = JSON.parse(json);
      expect(parsed.count).toBe(0);
      expect(parsed.habits).toEqual([]);
    });
  });

  describe('serializeHabits (dispatcher)', () => {
    let store: HabitStore;

    beforeEach(() => {
      store = makeSeedStore();
    });

    it('returns JSON when format is json', () => {
      const habits = prepareHabitsForExport(store);
      const out = serializeHabits(habits, 'json');
      expect(() => JSON.parse(out)).not.toThrow();
    });

    it('returns CSV when format is csv', () => {
      const habits = prepareHabitsForExport(store);
      const out = serializeHabits(habits, 'csv');
      expect(out.split('\n')[0]).toBe(
        'id,title,frequency,tags,current_streak,longest_streak,total_completions,created_at'
      );
    });
  });

  describe('File writing behavior', () => {
    const tmpDir = path.join(os.tmpdir(), `habit-cli-export-${Date.now()}`);

    beforeEach(() => {
      fs.mkdirSync(tmpDir, { recursive: true });
    });

    afterEach(() => {
      if (fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('writes JSON to disk when a destination path is provided', () => {
      const store = makeSeedStore();
      const habits: HabitWithStreak[] = prepareHabitsForExport(store);
      const outPath = path.join(tmpDir, 'export.json');
      const serialized = serializeHabits(habits, 'json');
      fs.writeFileSync(outPath, serialized, 'utf-8');

      expect(fs.existsSync(outPath)).toBe(true);
      const onDisk = JSON.parse(fs.readFileSync(outPath, 'utf-8'));
      expect(onDisk.count).toBe(habits.length);
      expect(Array.isArray(onDisk.habits)).toBe(true);
    });

    it('writes CSV to disk when a destination path is provided', () => {
      const store = makeSeedStore();
      const habits: HabitWithStreak[] = prepareHabitsForExport(store);
      const outPath = path.join(tmpDir, 'nested', 'export.csv');
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, serializeHabits(habits, 'csv'), 'utf-8');

      expect(fs.existsSync(outPath)).toBe(true);
      const onDisk = fs.readFileSync(outPath, 'utf-8');
      const [header] = onDisk.trimEnd().split('\n');
      expect(header).toBe(
        'id,title,frequency,tags,current_streak,longest_streak,total_completions,created_at'
      );
    });
  });
});
