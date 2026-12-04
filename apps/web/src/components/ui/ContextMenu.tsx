'use client';

import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { copyText } from '@/lib/sheetText';
import styles from './ContextMenu.module.css';

/**
 * 우클릭(터치는 길게 누르기) 메뉴.
 * 화면 어디서든 `menuProps(() => 항목들)`을 요소에 펼쳐 붙이면, 그 요소를 우클릭할 때 이 메뉴가 뜬다.
 * 브라우저 기본 메뉴가 필요한 때(글 입력 중, 글을 골라 둔 때, Shift+우클릭)는 끼어들지 않는다.
 */
export type MenuItem =
  | {
      label: string;
      run: () => unknown;
      /** 지우기·되돌리기처럼 조심할 것: 구분선 아래 붉은 글씨 */
      danger?: boolean;
      disabled?: boolean;
      /** 오른쪽에 작게 붙는 말 (예: 단축키) */
      hint?: string;
    }
  | { heading: string }
  | 'sep';

interface Open {
  x: number;
  y: number;
  items: MenuItem[];
  title?: string | undefined;
  /** 터치로 열었다: 화면 아래에서 올라오는 판으로 */
  sheet: boolean;
  at: number;
}

let current: Open | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

export function openMenu(o: Omit<Open, 'at'>) {
  current = { ...o, at: Date.now() };
  emit();
}

export function closeMenu() {
  if (!current) return;
  current = null;
  emit();
}

/** 위험한 항목은 맨 아래로 모으고 구분선을 하나 긋는다. 앞뒤·겹친 구분선은 지운다 */
export function arrange(items: MenuItem[]): MenuItem[] {
  const isRisky = (i: MenuItem) => i !== 'sep' && 'run' in i && !!i.danger;
  const isHeading = (i: MenuItem | undefined) => !!i && i !== 'sep' && 'heading' in i;
  const safe = items.filter((i) => !isRisky(i));
  const risky = items.filter(isRisky);
  // 제목 바로 뒤에 항목이 없으면 제목은 뺀다
  const all = [...safe, 'sep' as const, ...risky].filter(
    (i, n, xs) =>
      !isHeading(i) || (xs[n + 1] !== undefined && xs[n + 1] !== 'sep' && !isHeading(xs[n + 1])),
  );
  const out: MenuItem[] = [];
  for (const i of all) {
    if (i === 'sep' && (out.length === 0 || out.at(-1) === 'sep')) continue;
    out.push(i);
  }
  while (out.at(-1) === 'sep') out.pop();
  return out;
}

const LONG_PRESS_MS = 500;
const MOVE_SLOP = 10;

const NATIVE_FIELDS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** 글 입력 칸 안이거나 글을 골라 둔 상태: 브라우저 메뉴(복사·붙여넣기)를 그대로 둔다 */
function wantsNative(e: ReactMouseEvent): boolean {
  if (e.shiftKey) return true;
  const t = e.target as HTMLElement | null;
  if (t?.closest?.(NATIVE_FIELDS)) return true;
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  return !!sel && sel.toString().trim().length > 0;
}

let press: { timer: number; x: number; y: number; id: number } | null = null;
let lastPointer: string = 'mouse';

function cancelPress() {
  if (!press) return;
  window.clearTimeout(press.timer);
  press = null;
}

/** 길게 눌러 메뉴를 연 뒤 손을 떼며 생기는 클릭이 밑의 요소를 누르지 않게 한 번 삼킨다 */
function swallowNextClick() {
  const eat = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener('click', eat, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 800);
}

/**
 * 요소에 펼쳐 붙일 이벤트 묶음.
 * build가 빈 목록(또는 null)을 주면 메뉴를 띄우지 않고 브라우저 메뉴를 둔다.
 * longPress: 터치에서 길게 누르면 연다 (카드·토큰·줄처럼 글을 고를 일이 적은 곳에만)
 */
export function menuProps(
  build: () => MenuItem[] | null | undefined,
  opts: { title?: string; longPress?: boolean } = {},
) {
  const items = () => {
    const list = build();
    return list ? arrange(list) : [];
  };
  return {
    'data-ctx': opts.longPress ? 'press' : '',
    onContextMenu: (e: ReactMouseEvent) => {
      // 길게 누르기는 아래 타이머가 맡는다 (안드로이드는 길게 누를 때 contextmenu도 쏜다)
      if (lastPointer === 'touch') {
        if (opts.longPress) e.preventDefault();
        return;
      }
      if (wantsNative(e)) return;
      const list = items();
      if (!list.length) return;
      e.preventDefault();
      e.stopPropagation();
      openMenu({ x: e.clientX, y: e.clientY, items: list, title: opts.title, sheet: false });
    },
    onPointerDown: (e: ReactPointerEvent) => {
      lastPointer = e.pointerType;
      if (!opts.longPress || e.pointerType !== 'touch') return;
      cancelPress();
      const { clientX: x, clientY: y } = e;
      press = {
        x,
        y,
        id: e.pointerId,
        timer: window.setTimeout(() => {
          press = null;
          const list = items();
          if (!list.length) return;
          navigator.vibrate?.(12);
          swallowNextClick();
          openMenu({ x, y, items: list, title: opts.title, sheet: true });
        }, LONG_PRESS_MS),
      };
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (press && press.id === e.pointerId)
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_SLOP) cancelPress();
    },
    onPointerUp: cancelPress,
    onPointerCancel: cancelPress,
  };
}

/** 어디서든 쓰는 기본 메뉴: 고른 글 복사, 링크, 뒤로 · 앞으로 · 새로고침, 주소 복사 */
export function pageItems(target: Element | null): MenuItem[] {
  const picked = window.getSelection()?.toString() ?? '';
  const link = target?.closest?.('a[href]') as HTMLAnchorElement | null;
  return [
    ...(picked.trim() ? [{ label: '복사', hint: 'Ctrl+C', run: () => copyText(picked) }] : []),
    ...(link
      ? [
          'sep' as const,
          { label: '새 탭에서 열기', run: () => window.open(link.href, '_blank', 'noopener') },
          { label: '링크 주소 복사', run: () => copyText(link.href) },
        ]
      : []),
    'sep',
    { label: '뒤로', hint: 'Alt+←', disabled: history.length <= 1, run: () => history.back() },
    { label: '앞으로', hint: 'Alt+→', run: () => history.forward() },
    { label: '새로고침', hint: 'F5', run: () => location.reload() },
    'sep',
    { label: '이 페이지 주소 복사', run: () => copyText(location.href) },
  ];
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const snapshot = () => current;
const none = () => null;

/** 앱에 하나만 둔다 (layout) */
export function ContextMenuHost() {
  const open = useSyncExternalStore(subscribe, snapshot, none);
  // 앱이 메뉴를 주지 않는 곳에서는 브라우저 메뉴 대신 기본 메뉴(복사 · 뒤로 · 새로고침 …)를 띄운다.
  // 글 입력 칸(붙여넣기·맞춤법)과 Shift+우클릭은 브라우저 메뉴를 그대로 둔다
  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      if (e.defaultPrevented || e.shiftKey) return;
      const t = e.target as Element | null;
      if (t?.closest?.(NATIVE_FIELDS)) return;
      e.preventDefault();
      // 터치로 길게 누를 때는 글 고르기 같은 기기 동작에 맡긴다
      if (lastPointer === 'touch') return;
      openMenu({ x: e.clientX, y: e.clientY, items: arrange(pageItems(t)), sheet: false });
    };
    document.addEventListener('contextmenu', onMenu);
    return () => document.removeEventListener('contextmenu', onMenu);
  }, []);
  if (!open) return null;
  return <Menu key={open.at} open={open} />;
}

function Menu({ open }: { open: Open }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const back = useRef<Element | null>(null);

  // 화면 가장자리에 닿으면 안쪽으로 접어 넣는다
  useLayoutEffect(() => {
    back.current = document.activeElement;
    const el = box.current;
    if (!el || open.sheet) return;
    const { width, height } = el.getBoundingClientRect();
    const pad = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = open.x;
    let top = open.y;
    if (left + width > vw - pad) left = Math.max(pad, open.x - width);
    if (top + height > vh - pad) top = Math.max(pad, vh - pad - height);
    setPos({ left, top });
  }, [open]);

  useEffect(() => {
    const outside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const list = [
          ...(box.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
        ];
        if (!list.length) return;
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        const n = e.key === 'ArrowDown' ? i + 1 : i - 1;
        list[(n + list.length) % list.length]!.focus();
      } else if (e.key === 'Tab') {
        closeMenu();
      }
    };
    // 스크롤·크기 바뀜이면 메뉴만 공중에 남지 않게 닫는다 (메뉴 안 스크롤은 빼고)
    const onScroll = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) closeMenu();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('blur', closeMenu);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', closeMenu);
      window.removeEventListener('blur', closeMenu);
      // 메뉴를 열기 전 자리로 돌려 준다 (다른 곳을 눌러 닫았으면 그대로)
      const was = back.current;
      if (was instanceof HTMLElement && document.activeElement === document.body)
        was.focus({ preventScroll: true });
    };
  }, []);

  // 자리를 잡아 보이게 된 뒤에 첫 항목으로 포커스를 옮긴다 (숨긴 채로는 포커스가 안 간다)
  const placed = open.sheet || !!pos;
  useEffect(() => {
    if (!placed) return;
    box.current
      ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
      ?.focus({ preventScroll: true });
  }, [placed]);

  const style = open.sheet
    ? undefined
    : pos
      ? { left: pos.left, top: pos.top }
      : { left: open.x, top: open.y, visibility: 'hidden' as const };

  return (
    <>
      {open.sheet && <div className={styles.scrim} aria-hidden />}
      <div
        ref={box}
        className={styles.menu}
        data-sheet={open.sheet || undefined}
        role="menu"
        aria-label={open.title ?? '메뉴'}
        style={style}
        onContextMenu={(e) => e.preventDefault()}
      >
        {open.title && <div className={styles.title}>{open.title}</div>}
        {open.items.map((it, i) =>
          it === 'sep' ? (
            <hr key={i} className={styles.sep} />
          ) : 'heading' in it ? (
            <div key={i} className={styles.heading} role="presentation">
              {it.heading}
            </div>
          ) : (
            <button
              key={i}
              type="button"
              role="menuitem"
              className={styles.item}
              data-danger={it.danger || undefined}
              disabled={it.disabled}
              onClick={() => {
                // 길게 눌러 연 직후 손을 떼며 생기는 클릭은 무시한다
                if (open.sheet && Date.now() - open.at < 350) return;
                closeMenu();
                void it.run();
              }}
            >
              <span>{it.label}</span>
              {it.hint && <small>{it.hint}</small>}
            </button>
          ),
        )}
      </div>
    </>
  );
}
