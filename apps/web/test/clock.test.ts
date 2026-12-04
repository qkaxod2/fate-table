import { describe, expect, it } from 'vitest';
import { clockLabel, clockPhase, clockSpan, clockTime } from '../src/lib/clock';

describe('story clock copy', () => {
  it('names the hour the way people say it', () => {
    expect(clockTime(23 * 60)).toBe('밤 11:00');
    expect(clockTime(0)).toBe('새벽 12:00');
    expect(clockTime(2 * 60 + 30)).toBe('새벽 2:30');
    expect(clockTime(7 * 60 + 5)).toBe('아침 7:05');
    expect(clockTime(13 * 60)).toBe('낮 1:00');
    expect(clockTime(12 * 60)).toBe('낮 12:00');
    expect(clockTime(18 * 60)).toBe('저녁 6:00');
    expect(clockLabel({ day: 3, minute: 1380 })).toBe('3일차 밤 11:00');
  });

  it('splits the day into phases for the dial', () => {
    expect(clockPhase(3 * 60)).toBe('night');
    expect(clockPhase(6 * 60)).toBe('dawn');
    expect(clockPhase(9 * 60)).toBe('morning');
    expect(clockPhase(14 * 60)).toBe('day');
    expect(clockPhase(19 * 60)).toBe('evening');
    expect(clockPhase(22 * 60)).toBe('night');
  });

  it('says how far the clock moved', () => {
    expect(clockSpan(90)).toBe('1시간 30분');
    expect(clockSpan(1440)).toBe('1일');
    expect(clockSpan(-10)).toBe('-10분');
  });
});
