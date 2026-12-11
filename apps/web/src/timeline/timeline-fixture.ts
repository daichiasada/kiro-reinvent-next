import { parseBackup } from '../../../../services/shared/backup-reader';
import {
  buildTimelineViewModel,
  type TimelineSupplement,
  type TimelineViewModel,
} from '../../../../services/shared/timeline-view-model';
import rawTimeline from '../../../../services/shared/fixtures/timeline.json';

/**
 * T-050 fixture binding. The backup rows go through the shared read-only
 * reader; the unknown `timelineFixture` block supplies only reference data
 * that the old backup schema does not carry (session catalog, place names,
 * the day range, and synthetic image bytes). No network or user data.
 */
const raw = rawTimeline as unknown as { timelineFixture?: TimelineSupplement };
const fixture = raw.timelineFixture ?? {};
const { photoImages, ...supplement } = fixture;

export const timelinePhotoImages: Record<string, string> = photoImages ?? {};
export const timelineSupplement: TimelineSupplement = supplement;
export const timelineViewModel: TimelineViewModel = buildTimelineViewModel(
  parseBackup(rawTimeline),
  supplement,
);