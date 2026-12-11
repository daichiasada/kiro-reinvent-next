/**
 * T-053 read-only memo report view model.
 *
 * Input is a `BackupReadResult` from `backup-reader.ts`; this module never
 * parses raw backup JSON itself, so the same compatibility, blob-key and
 * unknown-field rules apply to memos as to the rest of the app. It has no
 * DOM, network, storage, clock, or AWS dependency and never mutates reader
 * output.
 *
 * Privacy/visibility rules:
 * - trashed entries and owner-hidden entries (`timeline.overrides` hidden)
 *   are excluded before counts and exports are built;
 * - `photoOriginal`, `takenPos`, `hash`, and unknown internal fields are not
 *   part of the memo projection;
 * - entries are shown oldest-first with a deterministic id tie-break.
 */

import type { BackupReadResult, BlobRef, Entry, Report } from './types.js';

export interface MemoEntry {
  id: string;
  reportId: string;
  at: number;
  kind: 'text' | 'photo';
  text?: string;
  caption?: string;
  photo?: BlobRef;
  rev?: number;
  rotation?: number;
  takenAt?: number;
}

export interface MemoReportSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  entryCount: number;
  photoCount: number;
}

export interface MemoReportDetail extends MemoReportSummary {
  entries: MemoEntry[];
}

function isHiddenEntry(backup: BackupReadResult, entryId: string): boolean {
  return backup.timeline.overrides.some(
    (override) => override.id === `entry:${entryId}` && override.hidden === true,
  );
}

function projectEntry(entry: Entry): MemoEntry {
  const out: MemoEntry = {
    id: entry.id,
    reportId: entry.reportId,
    at: entry.at,
    kind: entry.kind,
  };
  if (entry.text !== undefined) out.text = entry.text;
  if (entry.caption !== undefined) out.caption = entry.caption;
  if (entry.photo !== undefined) out.photo = { $blob: entry.photo.$blob, type: entry.photo.type };
  if (entry.rev !== undefined) out.rev = entry.rev;
  if (entry.rotation !== undefined) out.rotation = entry.rotation;
  if (entry.takenAt !== undefined) out.takenAt = entry.takenAt;
  return out;
}

/**
 * Visible entries for one report, oldest first. Trash and hidden entries are
 * removed; the input array and reader output are never mutated.
 */
export function memoEntriesForReport(
  backup: BackupReadResult,
  reportId: string,
): MemoEntry[] {
  const trashed = new Set(backup.trash.map((row) => row.id));
  return backup.entries
    .map((entry, index) => ({ entry, index }))
    .filter(
      ({ entry }) =>
        entry.reportId === reportId && !trashed.has(entry.id) && !isHiddenEntry(backup, entry.id),
    )
    .sort(
      (a, b) =>
        a.entry.at - b.entry.at ||
        a.entry.id.localeCompare(b.entry.id) ||
        a.index - b.index,
    )
    .map(({ entry }) => projectEntry(entry));
}

function summarize(
  report: Report,
  entries: readonly MemoEntry[],
): MemoReportSummary {
  return {
    id: report.id,
    title: report.title,
    createdAt: report.createdAt,
    updatedAt: report.updatedAt,
    entryCount: entries.length,
    photoCount: entries.filter((entry) => entry.kind === 'photo').length,
  };
}

/** Report list, most recently updated first (id tie-break). */
export function buildMemoReportList(backup: BackupReadResult): MemoReportSummary[] {
  return backup.reports
    .map((report) => summarize(report, memoEntriesForReport(backup, report.id)))
    .sort(
      (a, b) =>
        b.updatedAt - a.updatedAt ||
        b.createdAt - a.createdAt ||
        a.id.localeCompare(b.id),
    );
}

/** One report with its visible entries, or undefined when the id is unknown. */
export function buildMemoReportDetail(
  backup: BackupReadResult,
  reportId: string,
): MemoReportDetail | undefined {
  const report = backup.reports.find((candidate) => candidate.id === reportId);
  if (!report) return undefined;
  const entries = memoEntriesForReport(backup, reportId);
  return { ...summarize(report, entries), entries };
}