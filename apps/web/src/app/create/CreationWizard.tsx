'use client';

import { term, tip } from '@fate/glossary';
import {
  ACTIONS,
  APPROACHES,
  formatRating,
  refreshFor,
  type Action,
  type Approach,
  type Stunt,
} from '@fate/rules-engine';
import Link from 'next/link';
import { PageNav } from '@/components/nav/PageNav';
import { useHistoryStep } from '@/components/nav/useHistoryStep';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { PortraitStudio } from '@/components/media/PortraitStudio';
import { josa } from '@/lib/josa';
import { roomHref } from '@/lib/lobby';
import { type CharacterDraft, findMyCharacter, saveMyCharacter } from '@/lib/myCharacters';
import { playSfx } from '@/fx/sfx';
import styles from './create.module.css';
import { draftToForm, emptyRatings, Sheet, type Ratings, type StuntDraft } from './Sheet';

const STEPS = ['컨셉', term('approach'), term('stunt'), '초상화', '완성'] as const;
const SPREAD = [3, 2, 2, 1, 1, 0];
const VALUES = [3, 2, 1, 0];
const MAX_STUNTS = 3;

/** 나머지 특성 두 칸에 무엇을 적으면 좋을지 */
const EXTRA_HELP = [
  `${term('high')}과 ${term('trouble')} 말고 캐릭터를 잘 보여 주는 점 하나. 아끼는 물건, 특별한 재주, 남다른 버릇 등`,
  '다른 사람과의 관계나 지나온 일. 누구에게 빚을 졌는지, 누구와 원수인지 등. 비워 두고 게임하면서 채워도 된다.',
];
const EXTRA_EXAMPLE = ['예: 아버지가 남긴 낡은 방패', '예: 세라에게는 목숨을 빚졌다'];

const noSubscribe = () => () => {};

/** 아직 남은 값 (예: +2가 하나 남음) */
function remaining(r: Ratings): number[] {
  const left = [...SPREAD];
  for (const v of Object.values(r)) {
    if (v === null) continue;
    const i = left.indexOf(v);
    if (i >= 0) left.splice(i, 1);
  }
  return left;
}

export function CreationWizard() {
  const [step, setStep] = useState(0);
  /** 넘어가는 방향: 다음이면 오른쪽에서, 이전이면 왼쪽에서 들어온다 */
  const [dir, setDir] = useState<'next' | 'back'>('next');
  const show = (to: number) => {
    setDir(to > step ? 'next' : 'back');
    setStep(to);
  };
  // 단계마다 브라우저 기록을 한 칸씩 쌓아, 브라우저 뒤로가기가 이전 단계로 돌아가게 한다
  const pushStep = useHistoryStep<number>('ftCreateStep', 0, (to) =>
    show(Math.min(Math.max(0, to), STEPS.length - 1)),
  );
  const go = (to: number) => {
    // 단계를 넘길 때 수첩 한 장을 넘기는 소리
    if (to !== step) playSfx('book-open');
    show(to);
    pushStep(to);
  };
  const [name, setName] = useState('');
  const [high, setHigh] = useState('');
  const [trouble, setTrouble] = useState('');
  const [extra, setExtra] = useState(['', '']);
  const [ratings, setRatings] = useState<Ratings>(emptyRatings);
  const [stunts, setStunts] = useState<StuntDraft[]>([]);
  const [portrait, setPortrait] = useState<string | undefined>();
  const [story, setStory] = useState('');
  const [saved, setSaved] = useState(false);
  const router = useRouter();
  /** 방에서 넘어왔다면 그 방 (?room=id). 다 만들거나 그만두면 그 방으로 돌아간다 */
  const fromRoom = useSyncExternalStore(
    noSubscribe,
    () => new URLSearchParams(location.search).get('room'),
    () => null,
  );
  /** 내 캐릭터에서 고치러 왔다면 그 캐릭터의 키 (?edit=key). 같은 키로 덮어 저장한다 */
  const editKey = useSyncExternalStore(
    noSubscribe,
    () => new URLSearchParams(location.search).get('edit'),
    () => null,
  );
  const [editing, setEditing] = useState<CharacterDraft | null>(null);
  const [editMissing, setEditMissing] = useState(false);
  useEffect(() => {
    if (!editKey) return;
    let alive = true;
    void findMyCharacter(editKey).then((d) => {
      if (!alive) return;
      if (!d) {
        setEditMissing(true);
        return;
      }
      const f = draftToForm(d);
      setName(f.name);
      setHigh(f.high);
      setTrouble(f.trouble);
      setExtra(f.extra);
      setRatings(f.ratings);
      setStunts(f.stunts);
      setPortrait(f.portrait);
      setStory(f.story);
      setEditing(d);
    });
    return () => {
      alive = false;
    };
  }, [editKey]);

  const left = remaining(ratings);
  const conceptOk = name.trim() && high.trim() && trouble.trim();
  const ratingsOk = left.length === 0;
  const stuntsOk = stunts.every((s) => s.text.trim());
  const canNext = [conceptOk, ratingsOk, stuntsOk, true, false][step];
  /** 고칠 때는 다 채워져 있으니 아무 단계로나 건너뛸 수 있다 */
  const canJump = editing !== null && !saved && conceptOk && ratingsOk && stuntsOk;

  function rate(a: Approach, v: number) {
    // 높은 값일수록 조금 높은 소리로 톡
    playSfx('paper-tap', undefined, 0.9 + v * 0.07);
    setRatings((r) => {
      if (r[a] === v) return { ...r, [a]: null };
      const next = { ...r, [a]: null };
      if (!remaining(next).includes(v)) return r;
      return { ...next, [a]: v };
    });
  }

  function save() {
    const approaches = Object.fromEntries(APPROACHES.map((a) => [a, ratings[a] ?? 0])) as Record<
      Approach,
      number
    >;
    const stuntList: Stunt[] = stunts.map((s, i) => ({
      id: `stunt-${i + 1}`,
      text: s.text.trim(),
      kind: 'bonus',
      bonus: { approach: s.approach, action: s.action, value: 2 },
    }));
    const key = editing?.key ?? crypto.randomUUID();
    saveMyCharacter({
      key,
      name: name.trim(),
      isNpc: false,
      approaches,
      stunts: stuntList,
      highConcept: high.trim(),
      trouble: trouble.trim(),
      aspects: extra.map((t) => t.trim()).filter(Boolean),
      ...(story.trim() ? { backstory: story.trim() } : {}),
      portraitUrl: portrait,
      savedAt: new Date().toISOString(),
      // 고칠 때 책장 태그·보관 표시는 그대로 둔다
      ...(editing?.tags ? { tags: editing.tags } : {}),
      ...(editing?.archived ? { archived: true } : {}),
    });
    setSaved(true);
    playSfx('milestone', 0.5);
    // 방에서 왔다면 돌아가서 바로 그 방에 데려온다
    if (fromRoom) router.push(`${roomHref(fromRoom)}&bring=${encodeURIComponent(key)}`);
  }

  if (editKey && !editing)
    return (
      <main className={styles.main}>
        <header className={styles.top}>
          <PageNav tone="stage" fallback="/characters/" />
          <h1 className={styles.title}>캐릭터 고치기</h1>
        </header>
        {editMissing ? (
          <p className={styles.lead}>
            고칠 캐릭터를 찾지 못함. 지웠거나 다른 기기·계정에 저장한 캐릭터일 수 있다.{' '}
            <Link href="/characters/">내 캐릭터</Link>에서 다시 고르기
          </p>
        ) : (
          <p className={styles.lead} role="status">
            캐릭터 불러오는 중…
          </p>
        )}
      </main>
    );

  return (
    <main className={styles.main}>
      <header className={styles.top}>
        {fromRoom ? (
          <nav aria-label="화면 이동" className={styles.backRow}>
            <Link href={roomHref(fromRoom)} className={styles.back}>
              ← 방으로 돌아가기
            </Link>
            <span aria-hidden>·</span>
            <Link href="/" className={styles.back}>
              로비
            </Link>
          </nav>
        ) : (
          <PageNav tone="stage" fallback={editKey ? '/characters/' : '/'} />
        )}
        <h1 className={styles.title}>{editKey ? '캐릭터 고치기' : '캐릭터 만들기'}</h1>
        <ol className={styles.steps} aria-label="단계">
          {STEPS.map((s, i) => {
            const state = i < step ? 'done' : i === step ? 'now' : 'todo';
            const label = (
              <>
                <span className={styles.stepNo} aria-hidden>
                  {state === 'done' ? '✓' : i + 1}
                </span>
                {s}
              </>
            );
            return (
              <li key={s} data-state={state} aria-current={state === 'now' ? 'step' : undefined}>
                {/* 지나온 단계는 눌러서 돌아가 고칠 수 있다 */}
                {(state === 'done' && step < STEPS.length - 1) || (canJump && state !== 'now') ? (
                  <button type="button" className={styles.stepBtn} onClick={() => go(i)}>
                    {label}
                  </button>
                ) : (
                  label
                )}
              </li>
            );
          })}
        </ol>
      </header>

      <div className={styles.desk} data-final={step === STEPS.length - 1 || undefined}>
        <section className={styles.card}>
          <div key={step} className={styles.pane} data-dir={dir}>
            {step === 0 && (
              <div className={styles.form}>
                <div className={styles.lead}>
                  <p>
                    {term('aspect')}은 캐릭터를 설명하는 짧은 문구다. 숫자 대신 &quot;이 사람은 어떤
                    사람인가&quot;를 말로 적어 둔다. 적는 대로 미리보기 카드에 바로 써진다.
                  </p>
                  <p>
                    굴림이 아쉬우면 {term('fatePoint')} 1개를 내고 {term('aspect')}을{' '}
                    {term('invoke')}해 +2를 받는다. 이때 &quot;이 {term('aspect')} 덕분에
                    잘한다&quot;는 이유를 이야기로 댄다. 반대로 GM이 {term('aspect')} 때문에 일이
                    꼬인다고 제안하면, 받아들이는 대가로 {term('fatePoint')}을 얻는다.
                  </p>
                  <p>
                    그래서 장점과 단점이 함께 보이는 문구가 좋다. &quot;힘이 세다&quot;보다
                    &quot;황소도 넘어뜨리는 대장장이&quot;가 쓸 곳이 많다.
                  </p>
                </div>
                <Field label="이름">
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={40}
                    placeholder="예: 하윤"
                  />
                </Field>
                <Field
                  label={term('high')}
                  help={`캐릭터가 어떤 사람인지 한 줄 요약. 직업이나 역할에 특징 하나를 붙이면 좋다. 게임에서 가장 자주 ${term('invoke')}할 ${term('aspect')}.`}
                  example="예: 망한 왕국의 마지막 기사"
                >
                  <input value={high} onChange={(e) => setHigh(e.target.value)} maxLength={80} />
                </Field>
                <Field
                  label={term('trouble')}
                  help={`캐릭터를 자꾸 곤란하게 만드는 점. 나쁜 버릇, 쫓아오는 원수, 꼭 지켜야 하는 맹세 등. GM이 이걸로 일을 꼬이게 하면 ${term('fatePoint')}을 받는다.`}
                  example="예: 맹세를 어길 수 없다"
                >
                  <input
                    value={trouble}
                    onChange={(e) => setTrouble(e.target.value)}
                    maxLength={80}
                  />
                </Field>
                {extra.map((v, i) => (
                  <Field
                    key={i}
                    label={`${term('aspect')} ${i + 1} (선택)`}
                    help={EXTRA_HELP[i]}
                    example={EXTRA_EXAMPLE[i]}
                  >
                    <input
                      value={v}
                      onChange={(e) =>
                        setExtra((x) => x.map((t, j) => (j === i ? e.target.value : t)))
                      }
                      maxLength={80}
                    />
                  </Field>
                ))}
                <Field
                  label="지나온 이야기 (선택)"
                  help="어디서 왔고, 무엇을 잃었고, 왜 지금 길 위에 있는지. 자유롭게 적고 판정에는 쓰지 않는다. 방에서 시트를 열어 언제든 고칠 수 있다."
                  example="예: 왕국이 무너지던 밤, 왕녀를 지키겠다는 맹세 하나만 들고 성을 빠져나왔다."
                >
                  <textarea
                    className={styles.storyInput}
                    value={story}
                    onChange={(e) => setStory(e.target.value)}
                    maxLength={4000}
                    rows={5}
                  />
                </Field>
              </div>
            )}

            {step === 1 && (
              <div className={styles.form}>
                <p className={styles.lead}>
                  여섯 {term('approach')}에 {formatRating(3)} 하나, {formatRating(2)} 둘,{' '}
                  {formatRating(1)} 둘, {formatRating(0)} 하나를 나눠 준다. 가장 자신 있는 방식에
                  +3.
                </p>
                <Allocation ratings={ratings} />
                <ul className={styles.approaches}>
                  {APPROACHES.map((a) => (
                    <li key={a} className={styles.approach}>
                      <div>
                        <strong>{term(a)}</strong>
                        <span className={styles.muted}>{tip(a)}</span>
                      </div>
                      <div className={styles.values} role="group" aria-label={term(a)}>
                        {VALUES.map((v) => {
                          const on = ratings[a] === v;
                          const avail = on || left.includes(v);
                          return (
                            <button
                              key={v}
                              type="button"
                              aria-pressed={on}
                              disabled={!avail}
                              onClick={() => rate(a, v)}
                            >
                              +{v}
                            </button>
                          );
                        })}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {step === 2 && (
              <div className={styles.form}>
                <div className={styles.lead}>
                  <p>
                    {josa(term('stunt'), '은/는')} 정해진 상황에서 +2를 받는 나만의 재주다. 어떤{' '}
                    {term('approach')}으로 어떤 행동을 할 때 쓰는지 정해 둔다. 예를 들어
                    &quot;마지막 돌격: {term('forceful')}으로 {term('attack')}할 때 +2&quot;. 지금은
                    비워 두고 플레이하면서 채워도 된다.
                  </p>
                  <p>
                    3개까지는 부담 없이 넣을 수 있다. 4개째부터는 하나 늘 때마다{' '}
                    {josa(term('refresh'), '이/가')} 1씩 준다. 그 대가를 치르고 지금 바로 넣어도
                    되고(5개까지), 플레이하다가 {josa(term('milestone'), '을/를')} 받을 때 하나씩
                    새로 얻을 수도 있다.
                  </p>
                  <p>
                    {term('refresh')}은 세션이 시작될 때 {term('fatePoint')}이 다시 채워지는 수다.
                    그래서 특기를 더 갖는 대신 쓸 수 있는 {term('fatePoint')}이 줄어드는 셈이다.
                    지금 {term('refresh')} {refreshFor(stunts.length)}.
                  </p>
                </div>
                {stunts.map((s, i) => (
                  <div key={i} className={styles.stunt}>
                    <input
                      placeholder="예: 마지막 돌격"
                      value={s.text}
                      maxLength={80}
                      onChange={(e) =>
                        setStunts((x) =>
                          x.map((t, j) => (j === i ? { ...t, text: e.target.value } : t)),
                        )
                      }
                      aria-label={`${term('stunt')} ${i + 1} 이름`}
                    />
                    <span className={styles.muted}>:</span>
                    <select
                      value={s.approach}
                      aria-label={term('approach')}
                      onChange={(e) =>
                        setStunts((x) =>
                          x.map((t, j) =>
                            j === i ? { ...t, approach: e.target.value as Approach } : t,
                          ),
                        )
                      }
                    >
                      {APPROACHES.map((a) => (
                        <option key={a} value={a}>
                          {term(a)}
                        </option>
                      ))}
                    </select>
                    <span className={styles.muted}>
                      {josa(term(s.approach), '으로/로').slice(term(s.approach).length)}
                    </span>
                    <select
                      value={s.action}
                      aria-label="행동"
                      onChange={(e) =>
                        setStunts((x) =>
                          x.map((t, j) =>
                            j === i ? { ...t, action: e.target.value as Action } : t,
                          ),
                        )
                      }
                    >
                      {ACTIONS.map((a) => (
                        <option key={a} value={a}>
                          {term(a)}
                        </option>
                      ))}
                    </select>
                    <span className={styles.muted}>할 때 +2</span>
                    <button
                      type="button"
                      className={styles.remove}
                      onClick={() => setStunts((x) => x.filter((_, j) => j !== i))}
                      aria-label={`${term('stunt')} ${i + 1} 지우기`}
                    >
                      ×
                    </button>
                  </div>
                ))}
                {stunts.length < MAX_STUNTS && (
                  <button
                    type="button"
                    className={styles.ghost}
                    onClick={() =>
                      setStunts((x) => [...x, { text: '', approach: 'forceful', action: 'attack' }])
                    }
                  >
                    + {term('stunt')} 추가
                  </button>
                )}
              </div>
            )}

            {step === 3 && <PortraitStudio value={portrait} onChange={setPortrait} />}

            {step === 4 && (
              <div className={styles.summary} data-saved={saved || undefined}>
                <Sheet
                  name={name}
                  high={high}
                  trouble={trouble}
                  extra={extra}
                  ratings={ratings}
                  stunts={stunts}
                  portrait={portrait}
                  story={story}
                  full
                />
                <div className={styles.finish}>
                  {saved ? (
                    <p className={styles.ok} role="status">
                      {fromRoom
                        ? '저장됨. 방으로 돌아가는 중…'
                        : editing
                          ? '고친 내용 저장됨. 이미 방에 데려간 캐릭터는 그대로 남는다.'
                          : '내 캐릭터에 저장됨. 방에 들어가면 바로 불러올 수 있다.'}
                    </p>
                  ) : (
                    <button type="button" className={styles.primary} onClick={save}>
                      {fromRoom
                        ? '저장하고 방으로 돌아가기'
                        : editing
                          ? '고친 내용 저장'
                          : '저장하기'}
                    </button>
                  )}
                  {saved && !fromRoom && (
                    <p className={styles.next}>
                      <Link href="/characters/">내 캐릭터</Link>
                      <Link href="/rooms/new/">방 만들기</Link>
                      <Link href="/join/">초대 코드로 참가</Link>
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        {step < STEPS.length - 1 && (
          <aside className={styles.preview} aria-label="캐릭터 카드 미리보기">
            <p className={styles.previewHead}>미리보기</p>
            <Sheet
              name={name}
              high={high}
              trouble={trouble}
              extra={extra}
              ratings={ratings}
              stunts={stunts}
              portrait={portrait}
              story={story}
            />
          </aside>
        )}
      </div>

      <footer className={styles.nav}>
        <button
          type="button"
          className={styles.ghost}
          onClick={() => go(Math.max(0, step - 1))}
          disabled={step === 0}
        >
          이전
        </button>
        {step < STEPS.length - 1 && (
          <button
            type="button"
            className={styles.primary}
            onClick={() => go(step + 1)}
            disabled={!canNext}
          >
            {step === 3 && !portrait ? '초상화 없이 다음' : '다음'}
          </button>
        )}
      </footer>
    </main>
  );
}

function Field({
  label,
  help,
  example,
  children,
}: {
  label: string;
  help?: string;
  example?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      {help && <span className={styles.muted}>{help}</span>}
      {children}
      {example && <span className={styles.example}>{example}</span>}
    </label>
  );
}

/**
 * 접근법 배분 토큰 여섯 개 (+3 +2 +2 +1 +1 +0). 이미 준 값은 주홍으로 차고 받은 접근법 이름이 붙는다.
 * 남은 값이 한눈에 보인다.
 */
function Allocation({ ratings }: { ratings: Ratings }) {
  const used = new Map<number, Approach[]>();
  for (const a of APPROACHES) {
    const v = ratings[a];
    if (v !== null) used.set(v, [...(used.get(v) ?? []), a]);
  }
  const seen = new Map<number, number>();
  const left = remaining(ratings);
  return (
    <div className={styles.alloc}>
      <ol className={styles.tokens} aria-label={`${term('approach')} 배분`}>
        {SPREAD.map((v, i) => {
          const n = seen.get(v) ?? 0;
          seen.set(v, n + 1);
          const owner = used.get(v)?.[n];
          return (
            <li key={i} className={styles.token} data-used={owner ? '' : undefined}>
              <b>+{v}</b>
              <span>{owner ? term(owner) : '남음'}</span>
            </li>
          );
        })}
      </ol>
      <p className={styles.allocNote} role="status">
        {left.length
          ? `남은 값 ${left.map((v) => `+${v}`).join(' ')}`
          : `다 나눔. 바꾸려면 숫자를 한 번 더 눌러 비우기`}
      </p>
    </div>
  );
}
