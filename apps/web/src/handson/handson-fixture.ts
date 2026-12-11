import { parseBackup } from '../../../../services/shared/backup-reader';
import type {
  HandsonLab,
  HandsonNavigator,
  HandsonShot,
} from '../../../../services/shared/types';
import rawHandson from '../../../../services/shared/fixtures/handson.json';
import { DEFAULT_MOCK_ANSWER } from '../lib/handson/navigator';

/**
 * T-055 fixture binding. The `handson` block is the old app's key shape and is
 * read through the existing read-only backup reader. The reader-unknown
 * `handsonFixture` block supplies only what the old backup format cannot hold:
 * tiny generated PNG data URLs for the synthetic captures and the deterministic
 * mock answer. No network or user data.
 */
interface HandsonFixtureSupplement {
  images?: Record<string, string>;
  mockAnswer?: HandsonNavigator;
}

const raw = rawHandson as unknown as { handsonFixture?: HandsonFixtureSupplement };
const supplement = raw.handsonFixture ?? {};
const backup = parseBackup(rawHandson);

export const handsonLabs: HandsonLab[] = backup.handson.labs;
export const handsonShots: HandsonShot[] = backup.handson.shots;
export const handsonImages: Record<string, string> = supplement.images ?? {};
export const handsonMockAnswer: HandsonNavigator = supplement.mockAnswer ?? {
  ...DEFAULT_MOCK_ANSWER,
  kind: 'next',
  question: '',
  at: 0,
};

export function shotsForLab(labId: string, shots: HandsonShot[] = handsonShots): HandsonShot[] {
  return shots
    .filter((shot) => shot.labId === labId)
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}