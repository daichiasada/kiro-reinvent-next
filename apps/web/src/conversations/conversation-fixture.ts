import type { ConversationListSession } from '../../../../services/shared/conversation-view';
import { conversationViewModel } from '../timeline/timeline-fixture';

/**
 * QA can select the empty synthetic view with `?fixture=conversations-empty`.
 * Every other URL uses the three deterministic sessions generated into
 * `timeline.json`; no user data or network source is consulted.
 */
export function conversationSessionsForLocation(
  search: string = typeof window === 'undefined' ? '' : window.location.search,
): ConversationListSession[] {
  const fixture = new URLSearchParams(search).get('fixture');
  return fixture === 'conversations-empty' ? [] : conversationViewModel.sessions;
}