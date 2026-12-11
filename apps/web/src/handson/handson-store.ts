import type {
  HandsonLab,
  HandsonNavigator,
  HandsonShot,
} from '../../../../services/shared/types';
import {
  handsonImages,
  handsonLabs,
  handsonShots,
  shotsForLab,
} from './handson-fixture';
import { safeSourceUrl, type NavigatorKind } from '../lib/handson/navigator';

/**
 * Local hands-on state (T-055).
 *
 * The fixture is the immutable base. Editable OCR text, notes, and the saved
 * Navigator answer are kept in memory and mirrored to an injected key/value
 * storage (the browser passes localStorage), keyed by the synthetic user. The
 * fixture is never mutated and no real user data is involved.
 */
export const SYNTHETIC_HANDSON_USER_ID = 'synthetic-user-001';
export const HANDSON_STORAGE_KEY = 'reinvent-next:handson:v1';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface HandsonShotView extends HandsonShot {
  /** Synthetic fixture image data URL, when available. */
  imageUrl?: string;
  /** Which saved answer was explicitly appended to the note. */
  memoAppendedAt?: number;
}

interface ShotOverride {
  ocrText?: string;
  note?: string;
  navigator?: HandsonNavigator;
  memoAppendedAt?: number;
}

interface HandsonLocalState {
  version: 1;
  userId: string;
  shots: Record<string, ShotOverride>;
}

export function handsonStorageKey(userId = SYNTHETIC_HANDSON_USER_ID): string {
  return `${HANDSON_STORAGE_KEY}:${userId}`;
}

function emptyState(userId: string): HandsonLocalState {
  return { version: 1, userId, shots: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeNavigator(value: unknown): HandsonNavigator | undefined {
  if (!isRecord(value)) return undefined;
  const kind = value.kind === 'next' || value.kind === 'error' ? value.kind : undefined;
  if (!kind) return undefined;
  const sources = Array.isArray(value.sources)
    ? value.sources
        .map((entry, index) => {
          if (!isRecord(entry)) return undefined;
          const url = typeof entry.url === 'string' ? safeSourceUrl(entry.url) : undefined;
          if (!url) return undefined;
          return {
            n: finiteNumber(entry.n) ? entry.n : index + 1,
            url,
            title: typeof entry.title === 'string' ? entry.title : url,
          };
        })
        .filter((entry): entry is HandsonNavigator['sources'][number] => entry !== undefined)
    : [];
  return {
    kind,
    question: typeof value.question === 'string' ? value.question : '',
    answer: typeof value.answer === 'string' ? value.answer : '',
    sources,
    grounded: value.grounded === true && sources.length > 0,
    at: finiteNumber(value.at) ? value.at : 0,
  };
}

function normalizeOverride(value: unknown): ShotOverride | undefined {
  if (!isRecord(value)) return undefined;
  const out: ShotOverride = {};
  if (typeof value.ocrText === 'string') out.ocrText = value.ocrText;
  if (typeof value.note === 'string') out.note = value.note;
  const navigator = normalizeNavigator(value.navigator);
  if (navigator) out.navigator = navigator;
  if (finiteNumber(value.memoAppendedAt)) out.memoAppendedAt = value.memoAppendedAt;
  return out;
}

function normalizeState(value: unknown, userId: string): HandsonLocalState {
  if (!isRecord(value) || value.version !== 1 || value.userId !== userId) {
    return emptyState(userId);
  }
  const shots: Record<string, ShotOverride> = {};
  if (isRecord(value.shots)) {
    for (const [id, raw] of Object.entries(value.shots)) {
      const override = normalizeOverride(raw);
      if (override) shots[id] = override;
    }
  }
  return { version: 1, userId, shots };
}

function cloneNavigator(navigator: HandsonNavigator): HandsonNavigator {
  return {
    ...navigator,
    sources: navigator.sources.map((source) => ({ ...source })),
  };
}

/** Text appended to the capture note only when the user taps メモに追加. */
export function navigatorMemoText(navigator: HandsonNavigator): string {
  const lines = [`[Navigator] ${navigator.kind === 'next' ? '次にやること' : 'エラーの原因'}`];
  if (navigator.answer.trim()) lines.push(navigator.answer.trim());
  for (const source of navigator.sources) {
    lines.push(`出典: ${source.title} ${source.url}`);
  }
  return lines.join('\n');
}

export class HandsOnStore {
  private readonly storage: KeyValueStorage | null;
  private readonly userId: string;
  private state: HandsonLocalState;
  private readonly labs: HandsonLab[];
  private readonly shots: HandsonShot[];
  private readonly images: Record<string, string>;

  constructor(
    options: {
      storage?: KeyValueStorage | null;
      userId?: string;
      labs?: HandsonLab[];
      shots?: HandsonShot[];
      images?: Record<string, string>;
    } = {},
  ) {
    this.storage = options.storage ?? null;
    this.userId = options.userId ?? SYNTHETIC_HANDSON_USER_ID;
    this.labs = options.labs ?? handsonLabs;
    this.shots = options.shots ?? handsonShots;
    this.images = options.images ?? handsonImages;
    this.state = this.load();
  }

  get storageKey(): string {
    return handsonStorageKey(this.userId);
  }

  getLabs(): HandsonLab[] {
    return [...this.labs].sort(
      (a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  }

  getShots(labId: string): HandsonShotView[] {
    return shotsForLab(labId, this.shots).map((shot) => this.merge(shot));
  }

  getShot(shotId: string): HandsonShotView | undefined {
    const shot = this.shots.find((entry) => entry.id === shotId);
    return shot ? this.merge(shot) : undefined;
  }

  updateOcr(shotId: string, ocrText: string): void {
    const current = this.state.shots[shotId] ?? {};
    this.state = {
      ...this.state,
      shots: { ...this.state.shots, [shotId]: { ...current, ocrText } },
    };
    this.persist();
  }

  updateNote(shotId: string, note: string): void {
    const current = this.state.shots[shotId] ?? {};
    this.state = {
      ...this.state,
      shots: { ...this.state.shots, [shotId]: { ...current, note } },
    };
    this.persist();
  }

  /** Saves only the Navigator field; it never touches the capture note. */
  saveNavigator(shotId: string, navigator: HandsonNavigator): void {
    const current = this.state.shots[shotId] ?? {};
    this.state = {
      ...this.state,
      shots: {
        ...this.state.shots,
        [shotId]: { ...current, navigator: cloneNavigator(navigator) },
      },
    };
    this.persist();
  }

  /**
   * Appends the saved answer to the note exactly once per Navigator answer,
   * and only when the caller explicitly requests it.
   */
  appendNavigatorToNote(shotId: string, navigatorAt: number): HandsonShotView | undefined {
    const shot = this.getShot(shotId);
    if (!shot?.navigator || shot.navigator.at !== navigatorAt) return shot;
    if (shot.memoAppendedAt === navigatorAt) return shot;
    const appended = navigatorMemoText(shot.navigator);
    const note = shot.note?.trim() ? `${shot.note.trimEnd()}\n\n${appended}` : appended;
    const current = this.state.shots[shotId] ?? {};
    this.state = {
      ...this.state,
      shots: {
        ...this.state.shots,
        [shotId]: { ...current, note, memoAppendedAt: navigatorAt },
      },
    };
    this.persist();
    return this.getShot(shotId);
  }

  private merge(shot: HandsonShot): HandsonShotView {
    const override = this.state.shots[shot.id] ?? {};
    return {
      ...shot,
      ocrText: override.ocrText ?? shot.ocrText,
      note: override.note ?? shot.note,
      navigator: override.navigator
        ? cloneNavigator(override.navigator)
        : shot.navigator
          ? cloneNavigator(shot.navigator)
          : undefined,
      imageUrl: this.images[shot.id],
      memoAppendedAt: override.memoAppendedAt,
    };
  }

  private load(): HandsonLocalState {
    if (!this.storage) return emptyState(this.userId);
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return emptyState(this.userId);
      return normalizeState(JSON.parse(raw), this.userId);
    } catch {
      return emptyState(this.userId);
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.state));
    } catch {
      // Quota/private-mode failures stay in memory, matching T-054.
    }
  }
}

export function navigatorKindLabel(kind: NavigatorKind): string {
  return kind === 'next' ? '次にやること' : 'エラーの原因';
}