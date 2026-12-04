import type { StoryClock } from '@fate/rules-engine';

/** 시각을 부르는 때: 새벽 · 아침 · 낮 · 저녁 · 밤 */
export type ClockPhase = 'dawn' | 'morning' | 'day' | 'evening' | 'night';

export function clockPhase(minute: number): ClockPhase {
  const h = Math.floor(minute / 60);
  if (h < 5) return 'night';
  if (h < 7) return 'dawn';
  if (h < 11) return 'morning';
  if (h < 17) return 'day';
  if (h < 20) return 'evening';
  return 'night';
}

const PHASE_WORD: Record<ClockPhase, string> = {
  dawn: '새벽',
  morning: '아침',
  day: '낮',
  evening: '저녁',
  night: '밤',
};

/** 0~4시는 "새벽", 그 밖은 때 이름을 붙인 12시간제: "밤 11:00", "새벽 2:30", "낮 1:00" */
export function clockTime(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  const word = h < 5 ? '새벽' : PHASE_WORD[clockPhase(minute)];
  return `${word} ${h % 12 || 12}:${String(m).padStart(2, '0')}`;
}

export const clockDay = (day: number) => `${day}일차`;

/** "3일차 밤 11:00" */
export const clockLabel = (c: StoryClock) => `${clockDay(c.day)} ${clockTime(c.minute)}`;

/** 돌린 만큼을 말로: "1시간 30분", "2일", "-10분" */
export function clockSpan(minutes: number): string {
  const sign = minutes < 0 ? '-' : '';
  let left = Math.abs(minutes);
  const d = Math.floor(left / 1440);
  left %= 1440;
  const h = Math.floor(left / 60);
  const m = left % 60;
  const parts = [d && `${d}일`, h && `${h}시간`, m && `${m}분`].filter(Boolean);
  return sign + (parts.join(' ') || '0분');
}
