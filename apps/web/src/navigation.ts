import type { IconType } from '@astryxdesign/core/Icon';
import {
  ChatBubbleBottomCenterTextIcon,
  ChatBubbleLeftRightIcon,
  CircleStackIcon,
  ClockIcon,
  Cog6ToothIcon,
  DocumentTextIcon,
  MapIcon,
  TicketIcon,
  WrenchScrewdriverIcon,
} from '@heroicons/react/24/outline';

export type NavId =
  | 'timeline'
  | 'memos'
  | 'captions'
  | 'conversations'
  | 'map'
  | 'events'
  | 'hands-on'
  | 'data'
  | 'settings';

export interface NavItem {
  id: NavId;
  /** Japanese label shown in navigation and as the screen heading. */
  label: string;
  icon: IconType;
  /** Sidebar grouping on desktop. */
  section: 'main' | 'tools';
  /** Short placeholder description for the framed panel. */
  description: string;
}

/** Deep link from the photo map to a specific timeline row (T-052). */
export interface TimelineTarget {
  dayKey: string;
  rowId: string;
  /** Changes on every request so repeated navigation re-applies. */
  nonce: number;
}

/**
 * Every destination in the shell. The first four are the desktop "メイン"
 * section; the rest are tools. The phone bottom bar uses PHONE_PRIMARY_IDS so
 * its labels stay short, and puts the rest in the その他 sheet.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'timeline', label: 'タイムライン', icon: ClockIcon, section: 'main', description: '写真・字幕・メモを時系列で振り返る画面の枠です。' },
  { id: 'memos', label: 'メモ', icon: DocumentTextIcon, section: 'main', description: 'レポートとメモの一覧・詳細を表示する画面の枠です。' },
  { id: 'captions', label: '字幕', icon: ChatBubbleBottomCenterTextIcon, section: 'main', description: 'キーノートやセッションの字幕を表示する画面の枠です。' },
  { id: 'conversations', label: '会話', icon: ChatBubbleLeftRightIcon, section: 'main', description: '保存した会話を表示する画面の枠です。' },
  { id: 'map', label: 'マップ', icon: MapIcon, section: 'tools', description: '写真と場所を地図で振り返る画面の枠です。' },
  { id: 'events', label: 'イベント', icon: TicketIcon, section: 'tools', description: 'セッションやイベントの予定を表示する画面の枠です。' },
  { id: 'hands-on', label: 'ハンズオン', icon: WrenchScrewdriverIcon, section: 'tools', description: 'ハンズオンのキャプチャとナビゲーターの画面の枠です。' },
  { id: 'data', label: 'データ', icon: CircleStackIcon, section: 'tools', description: 'バックアップとデータ管理の画面の枠です。' },
  { id: 'settings', label: '設定', icon: Cog6ToothIcon, section: 'tools', description: 'アプリの設定を表示する画面の枠です。' },
] as const;

/**
 * Bottom tab bar order. Short labels only: at 360px five equal tabs leave
 * about 72px per tab, so タイムライン and ハンズオン stay in the その他 sheet.
 */
export const PHONE_PRIMARY_IDS = ['events', 'conversations', 'memos', 'captions'] as const;

export const NAV_BY_ID = Object.fromEntries(NAV_ITEMS.map((item) => [item.id, item])) as Record<NavId, NavItem>;

export const isNavId = (value: string): value is NavId => NAV_ITEMS.some((item) => item.id === value);
