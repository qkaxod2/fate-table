import { describe, expect, it } from 'vitest';
import { replay, validate } from '../src/index';
import { GM, P1, pc, Table, withCharacters } from './helpers';

describe('story clock', () => {
  it('GM sets the clock, advances it across days, and clears it', () => {
    const t = new Table(withCharacters(pc('a', 'u1')));
    expect(t.state.clock).toBeUndefined();
    t.run(GM, { type: 'clock.set', payload: { day: 3, minute: 23 * 60 } });
    expect(t.state.clock).toEqual({ day: 3, minute: 1380 });
    t.run(GM, { type: 'clock.advance', payload: { minutes: 90 } });
    expect(t.state.clock).toEqual({ day: 4, minute: 30 });
    t.run(GM, { type: 'clock.advance', payload: { minutes: -60 } });
    expect(t.state.clock).toEqual({ day: 3, minute: 1410 });
    t.run(GM, { type: 'clock.clear', payload: {} });
    expect(t.state.clock).toBeUndefined();
  });

  it('advances add up in order, and never go before day 1, 0:00', () => {
    const t = new Table(withCharacters(pc('a', 'u1')));
    t.run(GM, { type: 'clock.set', payload: { day: 1, minute: 30 } });
    t.run(GM, { type: 'clock.advance', payload: { minutes: 60 } });
    t.run(GM, { type: 'clock.advance', payload: { minutes: 60 } });
    expect(t.state.clock).toEqual({ day: 1, minute: 150 });
    t.run(GM, { type: 'clock.advance', payload: { minutes: -600 } });
    expect(t.state.clock).toEqual({ day: 1, minute: 0 });
    expect(
      validate(t.state, { type: 'clock.advance', payload: { minutes: -10 } }, GM),
    ).toMatchObject({ code: 'INVALID' });
  });

  it('is GM only, needs a clock to advance, and undoes cleanly', () => {
    const t = new Table(withCharacters(pc('a', 'u1')));
    expect(
      validate(t.state, { type: 'clock.set', payload: { day: 1, minute: 0 } }, P1),
    ).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    expect(
      validate(t.state, { type: 'clock.advance', payload: { minutes: 60 } }, GM),
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect(
      validate(t.state, { type: 'clock.set', payload: { day: 0, minute: 0 } }, GM),
    ).toBeTruthy();
    t.run(GM, { type: 'clock.set', payload: { day: 2, minute: 480 } });
    const [step] = t.run(GM, { type: 'clock.advance', payload: { minutes: 60 } });
    t.run(GM, { type: 'event.undo', payload: { targetSeq: step!.seq } });
    expect(t.state.clock).toEqual({ day: 2, minute: 480 });
    expect(replay(t.log).clock).toEqual({ day: 2, minute: 480 });
  });
});
