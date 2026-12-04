'use client';

import { term } from '@fate/glossary';
import { ACTIONS, APPROACHES, type Action, type Approach } from '@fate/rules-engine';
import { useState } from 'react';
import type { SavedNpc } from '@/lib/gmLibrary';
import { NPC_TIERS, type NpcTier, parseTags, quickNpc, tierApproaches } from '@/lib/shelf';
import type { NpcPayload } from '@/lib/gmLibrary';
import styles from './characters.module.css';

/** 접근법 값 고르기 범위 (규칙 엔진은 -2~8을 받는다) */
const LEVELS = [-2, -1, 0, 1, 2, 3, 4, 5, 6];

/**
 * 빠른 NPC: 이름 + 하이 컨셉 + 측면 1~2개 + 주특기(등급 프리셋) + 특기 하나.
 * 이미 있는 NPC를 고칠 때도 같은 폼을 쓴다. 폼에 없는 값(지나온 이야기·초상화 등)은 그대로 둔다.
 */
export function NpcQuickForm({
  editing,
  onSave,
  onCancel,
}: {
  editing?: SavedNpc | undefined;
  onSave: (npc: NpcPayload, tags: string[]) => Promise<void>;
  onCancel: () => void;
}) {
  const base = editing?.npc;
  const [name, setName] = useState(base?.name ?? '');
  const [high, setHigh] = useState(base?.highConcept ?? '');
  const [trouble, setTrouble] = useState(base?.trouble ?? '');
  const [aspects, setAspects] = useState<string[]>([
    base?.aspects[0] ?? '',
    base?.aspects[1] ?? '',
  ]);
  const [main, setMain] = useState<Approach>('forceful');
  const [second, setSecond] = useState<Approach>('quick');
  const [tier, setTier] = useState<NpcTier | null>(base ? null : 'mook');
  const [ratings, setRatings] = useState<Record<Approach, number>>(
    base?.approaches ?? tierApproaches('mook', 'forceful', 'quick'),
  );
  const s0 = base?.stunts[0];
  const [stuntText, setStuntText] = useState(s0?.text ?? '');
  const [stuntApproach, setStuntApproach] = useState<Approach>(s0?.bonus?.approach ?? 'forceful');
  const [stuntAction, setStuntAction] = useState<Action>(s0?.bonus?.action ?? 'attack');
  const [tags, setTags] = useState((editing?.tags ?? []).join(', '));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preset = (t: NpcTier, m = main, s = second) => {
    setTier(t);
    setRatings(tierApproaches(t, m, s));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const npc = quickNpc(
      {
        name,
        highConcept: high,
        trouble,
        aspects,
        approaches: ratings,
        stunt: { text: stuntText, approach: stuntApproach, action: stuntAction },
      },
      base,
    );
    if (!npc) {
      setError('이름과 하이 컨셉을 채워 주세요 (각 200자 안)');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(npc, parseTags(tags));
    } catch {
      setError('저장하지 못함. 연결을 확인하고 다시 시도');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={styles.quick} onSubmit={(e) => void submit(e)} aria-label="빠른 NPC">
      <h2>{editing ? `${base?.name} 고치기` : '빠른 NPC 만들기'}</h2>
      <div className={styles.quickGrid}>
        <label>
          이름
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
        </label>
        <label>
          {term('high')}
          <input value={high} onChange={(e) => setHigh(e.target.value)} maxLength={200} required />
        </label>
        <label>
          {term('aspect')} 1
          <input
            value={aspects[0]}
            onChange={(e) => setAspects([e.target.value, aspects[1] ?? ''])}
            maxLength={200}
          />
        </label>
        <label>
          {term('aspect')} 2
          <input
            value={aspects[1]}
            onChange={(e) => setAspects([aspects[0] ?? '', e.target.value])}
            maxLength={200}
          />
        </label>
        <label>
          {term('trouble')} (선택)
          <input value={trouble} onChange={(e) => setTrouble(e.target.value)} maxLength={200} />
        </label>
        <label>
          태그 (쉼표로 나누기)
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="1장, 성문 경비대"
          />
        </label>
      </div>

      <fieldset className={styles.quickSet}>
        <legend>{term('approach')}</legend>
        <div className={styles.quickRow}>
          {(Object.keys(NPC_TIERS) as NpcTier[]).map((t) => (
            <button
              key={t}
              type="button"
              className={styles.chip}
              aria-pressed={tier === t}
              title={NPC_TIERS[t].hint}
              onClick={() => preset(t)}
            >
              {NPC_TIERS[t].label}
            </button>
          ))}
          <label className={styles.inline}>
            주
            <select
              value={main}
              onChange={(e) => {
                const m = e.target.value as Approach;
                setMain(m);
                if (tier) preset(tier, m, second);
              }}
            >
              {APPROACHES.map((a) => (
                <option key={a} value={a}>
                  {term(a)}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.inline}>
            보조
            <select
              value={second}
              onChange={(e) => {
                const s = e.target.value as Approach;
                setSecond(s);
                if (tier) preset(tier, main, s);
              }}
            >
              {APPROACHES.map((a) => (
                <option key={a} value={a}>
                  {term(a)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className={styles.quickRow}>
          {APPROACHES.map((a) => (
            <label key={a} className={styles.inline}>
              {term(a)}
              <select
                value={ratings[a]}
                onChange={(e) => {
                  setTier(null);
                  setRatings({ ...ratings, [a]: Number(e.target.value) });
                }}
              >
                {LEVELS.map((v) => (
                  <option key={v} value={v}>
                    {v > 0 ? `+${v}` : v}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.quickSet}>
        <legend>{term('stunt')} (선택)</legend>
        <div className={styles.quickRow}>
          <input
            className={styles.grow}
            value={stuntText}
            onChange={(e) => setStuntText(e.target.value)}
            placeholder="예: 창 찌르기"
            maxLength={200}
            aria-label={`${term('stunt')} 이름`}
          />
          <select
            value={stuntApproach}
            onChange={(e) => setStuntApproach(e.target.value as Approach)}
            aria-label="특기 접근법"
          >
            {APPROACHES.map((a) => (
              <option key={a} value={a}>
                {term(a)}
              </option>
            ))}
          </select>
          <select
            value={stuntAction}
            onChange={(e) => setStuntAction(e.target.value as Action)}
            aria-label="특기 행동"
          >
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {term(a)}
              </option>
            ))}
          </select>
          <span className={styles.muted}>할 때 +2</span>
        </div>
      </fieldset>

      {error && (
        <p className={styles.warn} role="alert">
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button type="submit" className={styles.edit} disabled={busy} aria-busy={busy || undefined}>
          {busy ? '저장하는 중…' : editing ? '고친 내용 저장' : 'NPC 저장'}
        </button>
        <button type="button" className={styles.quiet} onClick={onCancel} disabled={busy}>
          그만두기
        </button>
      </div>
    </form>
  );
}
