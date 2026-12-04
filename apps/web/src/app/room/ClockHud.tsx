'use client';

import type { Command, RoomEvent, StoryClock } from '@fate/rules-engine';
import { useEffect, useId, useRef, useState } from 'react';
import { clockDay, clockLabel, clockPhase, clockTime, type ClockPhase } from '@/lib/clock';
import styles from './ClockHud.module.css';

type Run = (cmd: Command) => Promise<RoomEvent[]>;

const STEPS: ReadonlyArray<readonly [number, string]> = [
  [10, '+10분'],
  [30, '+30분'],
  [60, '+1시간'],
  [180, '+3시간'],
];

const pad = (n: number) => String(n).padStart(2, '0');
const toInput = (minute: number) => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
const fromInput = (v: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(v);
  if (!m) return null;
  const total = Number(m[1]) * 60 + Number(m[2]);
  return total >= 0 && total < 1440 ? total : null;
};

/** 작은 해시계: 바늘 점이 하루를 한 바퀴 돈다 (자정이 아래, 정오가 위) */
function Dial({ minute, phase }: { minute: number; phase: ClockPhase }) {
  const a = (minute / 1440) * Math.PI * 2;
  const x = 12 - Math.sin(a) * 8.5;
  const y = 12 + Math.cos(a) * 8.5;
  return (
    <svg className={styles.dial} data-phase={phase} viewBox="0 0 24 24" aria-hidden>
      <circle className={styles.sky} cx="12" cy="12" r="11" />
      <path className={styles.horizon} d="M2.5 12h19" />
      <circle className={styles.body} cx={x} cy={y} r="3" />
    </svg>
  );
}

/**
 * 장면 제목 옆의 이야기 속 시계. 모두에게 보이고, GM은 눌러서 맞추거나 돌린다.
 * 시계가 없으면 플레이어에게는 아무것도 없고, GM에게는 "시계 놓기"만 보인다.
 */
export function ClockHud({
  clock,
  isGm,
  run,
}: {
  clock: StoryClock | undefined;
  isGm: boolean;
  run: Run;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const popId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      wrap.current?.querySelector<HTMLButtonElement>('button')?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  if (!clock && !isGm) return null;

  const face = clock ? (
    <>
      <Dial minute={clock.minute} phase={clockPhase(clock.minute)} />
      <span className={styles.day}>{clockDay(clock.day)}</span>
      <span key={clock.minute + clock.day * 1440} className={styles.time}>
        {clockTime(clock.minute)}
      </span>
    </>
  ) : (
    <span className={styles.place}>＋ 시계 놓기</span>
  );

  if (!isGm)
    return (
      <div className={styles.hud} role="timer" aria-label={`이야기 속 시각 ${clockLabel(clock!)}`}>
        {face}
      </div>
    );

  return (
    <div className={styles.wrap} ref={wrap}>
      <button
        type="button"
        className={styles.hud}
        data-empty={clock ? undefined : ''}
        aria-expanded={open}
        aria-controls={popId}
        aria-label={clock ? `이야기 속 시각 ${clockLabel(clock)}, 눌러서 맞추기` : '시계 놓기'}
        title={
          clock
            ? '눌러서 시간을 넘기거나 맞추기 (모두에게 보임)'
            : '모두에게 보이는 이야기 속 시계 놓기'
        }
        onClick={() => setOpen((o) => !o)}
      >
        {face}
      </button>
      {open && (
        <ClockPop
          // 시계가 바뀌면 입력칸도 새 시각으로 다시 채운다
          key={clock ? clock.day * 1440 + clock.minute : 'none'}
          id={popId}
          clock={clock}
          run={run}
          onDone={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function ClockPop({
  id,
  clock,
  run,
  onDone,
}: {
  id: string;
  clock: StoryClock | undefined;
  run: Run;
  onDone: () => void;
}) {
  const [day, setDay] = useState(String(clock?.day ?? 1));
  const [time, setTime] = useState(toInput(clock?.minute ?? 8 * 60));

  const dayN = Number(day);
  const minute = fromInput(time);
  const valid = Number.isInteger(dayN) && dayN >= 1 && dayN <= 9999 && minute !== null;
  const same = clock && clock.day === dayN && clock.minute === minute;

  const advance = (minutes: number) => void run({ type: 'clock.advance', payload: { minutes } });
  const set = (d: number, m: number) =>
    void run({ type: 'clock.set', payload: { day: d, minute: m } });

  return (
    <div id={id} className={styles.pop} data-ink="night" role="group" aria-label="이야기 속 시계">
      {clock && (
        <>
          <p className={styles.label}>시간 넘기기</p>
          <div className={styles.steps}>
            {STEPS.map(([m, label]) => (
              <button key={m} type="button" onClick={() => advance(m)}>
                {label}
              </button>
            ))}
          </div>
          <div className={styles.steps}>
            <button type="button" onClick={() => advance(-10)} title="10분 되감기">
              −10분
            </button>
            <button type="button" onClick={() => advance(-60)} title="1시간 되감기">
              −1시간
            </button>
            <button
              type="button"
              className={styles.wide}
              onClick={() => set(Math.min(9999, clock.day + 1), 7 * 60)}
              title="다음 날 아침 7시로"
            >
              다음 날 아침 →
            </button>
          </div>
        </>
      )}
      <p className={styles.label}>{clock ? '직접 맞추기' : '처음 시각'}</p>
      <form
        className={styles.setRow}
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || same) return;
          set(dayN, minute!);
          if (!clock) onDone();
        }}
      >
        <label className={styles.field}>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={9999}
            value={day}
            onChange={(e) => setDay(e.target.value)}
            aria-label="며칠째"
          />
          <span>일차</span>
        </label>
        <input
          className={styles.timeInput}
          type="time"
          step={300}
          value={time}
          onChange={(e) => setTime(e.target.value)}
          aria-label="시각"
        />
        <button type="submit" className={styles.go} disabled={!valid || !!same}>
          {clock ? '맞추기' : '놓기'}
        </button>
      </form>
      {minute !== null && <p className={styles.preview}>{clockTime(minute)}</p>}
      {clock && (
        <button
          type="button"
          className={styles.clear}
          onClick={() => {
            void run({ type: 'clock.clear', payload: {} });
            onDone();
          }}
        >
          시계 치우기
        </button>
      )}
    </div>
  );
}
