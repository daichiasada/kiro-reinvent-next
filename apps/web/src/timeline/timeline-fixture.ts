import { parseBackup } from '../../../../services/shared/backup-reader';
import {
  buildConversationViewModel,
  type ConversationViewModel,
} from '../../../../services/shared/conversation-view';
import {
  buildCaptionsViewModel,
  type CaptionsViewModel,
} from '../../../../services/shared/captions-view-model';
import {
  buildTimelineViewModel,
  type TimelineSupplement,
  type TimelineViewModel,
} from '../../../../services/shared/timeline-view-model';
import rawTimeline from '../../../../services/shared/fixtures/timeline.json';

/**
 * T-050/T-051 fixture binding. The backup rows go through the shared
 * read-only reader; the unknown `timelineFixture` block supplies only
 * reference data that the old backup schema does not carry (session catalog,
 * place names, the day range, and synthetic image bytes). No network or user
 * data. The captions screen reads the same parsed backup so timeline caption
 * rows and the saved-captions list always point at the same run.
 */
const raw = rawTimeline as unknown as { timelineFixture?: TimelineSupplement };
const fixture = raw.timelineFixture ?? {};
const { photoImages, ...supplement } = fixture;
const backup = parseBackup(rawTimeline);

export const timelinePhotoImages: Record<string, string> = photoImages ?? {};
export const timelineSupplement: TimelineSupplement = supplement;
export const timelineBackup = backup;
export const timelineViewModel: TimelineViewModel = buildTimelineViewModel(backup, supplement);
export const captionsViewModel: CaptionsViewModel = buildCaptionsViewModel(backup, supplement);
export const conversationViewModel: ConversationViewModel = buildConversationViewModel(backup);
