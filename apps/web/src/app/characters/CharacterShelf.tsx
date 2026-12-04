'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type MenuItem, menuProps } from '@/components/ui/ContextMenu';
import { SkeletonRows } from '@/components/ui/Loading';
import { toast, Toaster } from '@/components/ui/Toast';
import { CopyButton } from '@/components/ui/CopyButton';
import { useAccount } from '@/lib/account';
import {
  deleteNpcs,
  listNpcs,
  type NpcPayload,
  type SavedNpc,
  saveNpcItems,
} from '@/lib/gmLibrary';
import {
  type CharacterDraft,
  deleteMyCharacters,
  listMyCharacters,
  saveMyCharacters,
} from '@/lib/myCharacters';
import {
  addTags,
  entryId,
  filterEntries,
  freshImports,
  inTab,
  nextCopyName,
  npcEntry,
  parseTags,
  pcEntry,
  readShelf,
  removeTags,
  type ShelfEntry,
  shelfJson,
  type ShelfOrder,
  type ShelfTab,
  tagCounts,
} from '@/lib/shelf';
import { copyText, draftToText } from '@/lib/sheetText';
import lobby from '../rooms/lobby.module.css';
import { draftToForm, Sheet } from '../create/Sheet';
import { NpcQuickForm } from './NpcQuickForm';
import styles from './characters.module.css';

const savedDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. 저장`;
};

const TABS: Array<[ShelfTab, string]> = [
  ['pc', 'PC'],
  ['npc', 'NPC'],
  ['archive', '보관함'],
];

const now = () => new Date().toISOString();

function download(name: string, text: string) {
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** 바뀐 시트를 원래 보관함 모양으로 되돌린다 */
const toDraft = (e: ShelfEntry): CharacterDraft => ({
  ...e.sheet,
  savedAt: e.savedAt,
  tags: e.tags,
  archived: e.archived,
});
const toNpc = (e: ShelfEntry): SavedNpc => {
  const { key: _k, savedAt: _s, tags: _t, archived: _a, ...npc } = e.sheet;
  return { key: e.key, savedAt: e.savedAt, npc, tags: e.tags, archived: e.archived };
};

/**
 * 캐릭터 책장: 내 캐릭터(PC)와 GM 보관함 NPC를 탭으로 나눠 늘어놓는다.
 * 검색·태그·정렬로 거르고, 체크해서 태그·보관·지우기·JSON 내보내기를 한 번에 한다.
 */
export function CharacterShelf() {
  const account = useAccount();
  const router = useRouter();
  const [pcs, setPcs] = useState<ShelfEntry[] | null>(null);
  /** GM 보관함: 읽지 못하면(오프라인 등) 'error' */
  const [npcs, setNpcs] = useState<ShelfEntry[] | 'error' | null>(null);
  const [tab, setTab] = useState<ShelfTab>('pc');
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [order, setOrder] = useState<ShelfOrder>('recent');
  const [view, setView] = useState<'card' | 'list'>('card');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** 지우기를 한 번 누른 카드(entryId) 또는 '선택'. 한 번 더 눌러야 지운다 */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** 빠른 NPC 폼: 새로 만들기면 'new', 고치기면 그 NPC */
  const [npcForm, setNpcForm] = useState<'new' | ShelfEntry | null>(null);
  const [tagging, setTagging] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [pasted, setPasted] = useState('');
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    void listMyCharacters().then((l) => alive && setPcs(l.map(pcEntry)));
    void listNpcs()
      .then((l) => alive && setNpcs(l.map(npcEntry)))
      .catch(() => alive && setNpcs('error'));
    return () => {
      alive = false;
    };
    // 로그인 상태가 바뀌면 계정 보관함을 다시 읽는다
  }, [account?.kind]);

  const all = useMemo(() => [...(pcs ?? []), ...(Array.isArray(npcs) ? npcs : [])], [pcs, npcs]);
  const inThisTab = all.filter((e) => inTab(e, tab));
  const shown = filterEntries(all, { tab, tag, query, order });
  const tags = tagCounts(inThisTab);
  const picked = all.filter((e) => selected.has(entryId(e)));
  const allShownPicked = shown.length > 0 && shown.every((e) => selected.has(entryId(e)));

  function switchTab(t: ShelfTab) {
    setTab(t);
    setTag(null);
    setSelected(new Set());
    setConfirming(null);
  }

  function toggle(e: ShelfEntry) {
    setSelected((s) => {
      const next = new Set(s);
      const id = entryId(e);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** 시트들을 고친 판으로 바꿔 저장한다. 실패하면 목록을 되돌린다 */
  async function update(changed: ShelfEntry[], done?: string) {
    if (changed.length === 0 || busy) return;
    const ids = new Map(changed.map((e) => [entryId(e), e]));
    const before = { pcs, npcs };
    const swap = (l: ShelfEntry[]) => l.map((e) => ids.get(entryId(e)) ?? e);
    setPcs((l) => (l ? swap(l) : l));
    setNpcs((l) => (Array.isArray(l) ? swap(l) : l));
    setBusy(true);
    try {
      await saveMyCharacters(changed.filter((e) => e.kind === 'pc').map(toDraft));
      await saveNpcItems(changed.filter((e) => e.kind === 'npc').map(toNpc));
      if (done) toast({ text: done, tone: 'success', key: 'characters' });
    } catch {
      setPcs(before.pcs);
      setNpcs(before.npcs);
      toast({ text: '저장하지 못함. 연결을 확인하고 다시 시도', tone: 'error', key: 'characters' });
    } finally {
      setBusy(false);
    }
  }

  /** 새 시트들을 책장에 더한다 (복제·빠른 NPC·가져오기) */
  async function add(made: ShelfEntry[], done: string) {
    if (made.length === 0) return;
    setBusy(true);
    try {
      await saveMyCharacters(made.filter((e) => e.kind === 'pc').map(toDraft));
      await saveNpcItems(made.filter((e) => e.kind === 'npc').map(toNpc));
      setPcs((l) => [...made.filter((e) => e.kind === 'pc'), ...(l ?? [])]);
      setNpcs((l) => [...made.filter((e) => e.kind === 'npc'), ...(Array.isArray(l) ? l : [])]);
      toast({ text: done, tone: 'success', key: 'characters' });
    } catch {
      toast({ text: '저장하지 못함. 연결을 확인하고 다시 시도', tone: 'error', key: 'characters' });
      throw new Error('SAVE_FAILED');
    } finally {
      setBusy(false);
    }
  }

  async function remove(list: ShelfEntry[]) {
    if (list.length === 0 || busy) return;
    setBusy(true);
    try {
      await deleteMyCharacters(list.filter((e) => e.kind === 'pc').map((e) => e.key));
      await deleteNpcs(list.filter((e) => e.kind === 'npc').map((e) => e.key));
      const gone = new Set(list.map(entryId));
      setPcs((l) => l?.filter((e) => !gone.has(entryId(e))) ?? null);
      setNpcs((l) => (Array.isArray(l) ? l.filter((e) => !gone.has(entryId(e))) : l));
      setSelected((s) => new Set([...s].filter((id) => !gone.has(id))));
      setConfirming(null);
      toast({ text: `${list.length}개 지움`, key: 'characters' });
    } catch {
      toast({ text: '지우지 못함. 연결을 확인하고 다시 시도', tone: 'error', key: 'characters' });
    } finally {
      setBusy(false);
    }
  }

  function duplicate(e: ShelfEntry) {
    const names = all.filter((x) => x.kind === e.kind).map((x) => x.name);
    const name = nextCopyName(e.name, names);
    const key = crypto.randomUUID();
    const savedAt = now();
    const copy: ShelfEntry = {
      ...e,
      key,
      savedAt,
      name,
      archived: false,
      sheet: { ...e.sheet, key, savedAt, name },
    };
    void add([copy], `「${name}」 만듦`).catch(() => undefined);
  }

  const setArchived = (list: ShelfEntry[], archived: boolean) =>
    update(
      list.map((e) => ({ ...e, archived, savedAt: now() })),
      archived ? `${list.length}개를 보관함으로 치움` : `${list.length}개를 보관함에서 꺼냄`,
    ).then(() => setSelected(new Set()));

  const retag = (list: ShelfEntry[], fn: (t: string[]) => string[]) =>
    update(list.map((e) => ({ ...e, tags: fn(e.tags), savedAt: now() })));

  async function saveQuickNpc(npc: NpcPayload, tagList: string[]) {
    if (npcForm && npcForm !== 'new') {
      await update(
        [
          {
            ...npcForm,
            name: npc.name,
            tags: tagList,
            savedAt: now(),
            sheet: { ...npc, key: npcForm.key, savedAt: now() },
          },
        ],
        `「${npc.name}」 고침`,
      );
    } else {
      const key = crypto.randomUUID();
      await add(
        [npcEntry({ key, savedAt: now(), npc, ...(tagList.length ? { tags: tagList } : {}) })],
        `「${npc.name}」 만듦`,
      );
    }
    setNpcForm(null);
  }

  async function importText(text: string) {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      toast({ text: 'JSON을 읽지 못함', tone: 'error', key: 'characters' });
      return;
    }
    const { sheets, skipped } = readShelf(data);
    const fresh = freshImports(all, sheets);
    if (fresh.length === 0) {
      toast({
        text: sheets.length ? '모두 이미 책장에 있음' : '시트를 찾지 못함',
        key: 'characters',
      });
      return;
    }
    const made = fresh.map((s): ShelfEntry => {
      const key = crypto.randomUUID();
      const savedAt = now();
      return s.kind === 'npc'
        ? npcEntry({ key, savedAt, npc: s.payload, tags: s.tags, archived: s.archived })
        : pcEntry({ ...s.payload, isNpc: false, key, savedAt, tags: s.tags, archived: s.archived });
    });
    const pcN = made.filter((e) => e.kind === 'pc').length;
    const said = [
      pcN ? `PC ${pcN}` : '',
      made.length - pcN ? `NPC ${made.length - pcN}` : '',
    ].filter(Boolean);
    await add(
      made,
      `${said.join(' · ')}개 가져옴${skipped ? ` (형식이 틀린 ${skipped}개 건너뜀)` : ''}`,
    ).catch(() => undefined);
    setImporting(false);
    setPasted('');
  }

  const menuFor = (e: ShelfEntry): MenuItem[] => [
    e.kind === 'pc'
      ? {
          label: '고치기',
          run: () => router.push(`/create/?edit=${encodeURIComponent(e.key)}`),
        }
      : { label: '고치기', run: () => setNpcForm(e) },
    { label: '복제 (번호 붙여)', run: () => duplicate(e) },
    {
      label: '글로 복사',
      run: async () =>
        toast(
          (await copyText(draftToText(e.sheet)))
            ? { text: '시트를 글로 복사함', tone: 'success', key: 'characters' }
            : { text: '복사 못 함', tone: 'error', key: 'characters' },
        ),
    },
    { label: '태그 고치기…', run: () => startTagging(e) },
    {
      label: e.archived ? '보관함에서 꺼내기' : '보관함으로 치우기',
      run: () => void setArchived([e], !e.archived),
    },
    { label: '지우기…', danger: true, run: () => setConfirming(entryId(e)) },
  ];

  function startTagging(e: ShelfEntry) {
    setTagging(entryId(e));
    setTagInput(e.tags.join(', '));
  }

  if (pcs === null || npcs === null) return <SkeletonRows label="캐릭터 목록을 불러오는 중" />;

  const count = (t: ShelfTab) => all.filter((e) => inTab(e, t)).length;

  return (
    <>
      <Toaster />
      <div className={styles.tabs} role="tablist" aria-label="책장 칸">
        {TABS.map(([t, label]) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={styles.tab}
            onClick={() => switchTab(t)}
          >
            {label} <small>{count(t)}</small>
          </button>
        ))}
        <span className={styles.tabTools}>
          {tab === 'npc' && npcs !== 'error' && (
            <button type="button" className={styles.edit} onClick={() => setNpcForm('new')}>
              빠른 NPC 만들기
            </button>
          )}
          <button type="button" className={styles.quiet} onClick={() => setImporting((v) => !v)}>
            JSON 가져오기
          </button>
          <button
            type="button"
            className={styles.quiet}
            disabled={all.length === 0}
            onClick={() => download('fate-shelf.json', shelfJson(all))}
          >
            전체 내보내기
          </button>
        </span>
      </div>

      {importing && (
        <section className={styles.quick} aria-label="JSON 가져오기">
          <h2>JSON 가져오기</h2>
          <p className={styles.muted}>
            책장에서 내보낸 파일이나 NPC 보관함 JSON을 올리거나 붙여넣으세요. 이름과 하이 컨셉이
            같은 시트가 이미 있으면 건너뜁니다.
          </p>
          <textarea
            className={styles.paste}
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder='{ "npcs": [ { "name": "경비병", "highConcept": "성문 경비병", "approaches": { ... } } ] }'
            rows={6}
            aria-label="JSON 붙여넣기"
          />
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.edit}
              disabled={!pasted.trim() || busy}
              onClick={() => void importText(pasted)}
            >
              붙여넣은 JSON 가져오기
            </button>
            <button type="button" className={styles.quiet} onClick={() => file.current?.click()}>
              파일 고르기
            </button>
            <button type="button" className={styles.quiet} onClick={() => setImporting(false)}>
              닫기
            </button>
            <input
              ref={file}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void f.text().then(importText);
              }}
            />
          </div>
        </section>
      )}

      {npcForm && (
        <NpcQuickForm
          key={npcForm === 'new' ? 'new' : npcForm.key}
          editing={npcForm === 'new' ? undefined : toNpc(npcForm)}
          onSave={saveQuickNpc}
          onCancel={() => setNpcForm(null)}
        />
      )}

      <div className={styles.filters}>
        <input
          type="search"
          className={styles.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="이름 · 특성 · 특기 · 태그로 찾기"
          aria-label="책장에서 찾기"
        />
        <select
          value={order}
          onChange={(e) => setOrder(e.target.value as ShelfOrder)}
          aria-label="정렬"
        >
          <option value="recent">최근 고친 순</option>
          <option value="name">이름 순</option>
        </select>
        <button
          type="button"
          className={styles.quiet}
          onClick={() => setView((v) => (v === 'card' ? 'list' : 'card'))}
        >
          {view === 'card' ? '목록으로 보기' : '카드로 보기'}
        </button>
      </div>

      {tags.length > 0 && (
        <div className={styles.tagBar} aria-label="태그로 거르기">
          <button
            type="button"
            className={styles.chip}
            aria-pressed={tag === null}
            onClick={() => setTag(null)}
          >
            모두
          </button>
          {tags.map(([t, n]) => (
            <button
              key={t}
              type="button"
              className={styles.chip}
              aria-pressed={tag === t}
              onClick={() => setTag(tag === t ? null : t)}
            >
              #{t} <small>{n}</small>
            </button>
          ))}
        </div>
      )}

      {shown.length > 0 && (
        <BulkBar
          picked={picked}
          allShownPicked={allShownPicked}
          busy={busy}
          confirming={confirming === 'bulk'}
          onAll={() =>
            setSelected(allShownPicked ? new Set() : new Set(shown.map((e) => entryId(e))))
          }
          onTag={(t, on) => void retag(picked, (x) => (on ? addTags(x, t) : removeTags(x, t)))}
          onArchive={(on) => void setArchived(picked, on)}
          onExport={() => download('fate-shelf-selected.json', shelfJson(picked))}
          onAskDelete={() => setConfirming('bulk')}
          onDelete={() => void remove(picked)}
          onCancelDelete={() => setConfirming(null)}
          archiveTab={tab === 'archive'}
        />
      )}

      {tab === 'npc' && npcs === 'error' ? (
        <p className={lobby.note}>
          <strong>NPC 보관함을 읽지 못함</strong>
          연결을 확인하고 새로 고쳐 주세요.
        </p>
      ) : shown.length === 0 ? (
        <EmptyNote tab={tab} filtered={inThisTab.length > 0} />
      ) : (
        <ul className={view === 'card' ? styles.grid : styles.rows}>
          {shown.map((e) => {
            const id = entryId(e);
            const asking = confirming === id;
            const on = selected.has(id);
            return (
              <li
                key={id}
                className={view === 'card' ? styles.item : styles.row}
                data-picked={on || undefined}
                {...menuProps(() => menuFor(e), { title: e.name })}
              >
                {view === 'card' ? (
                  <Sheet {...draftToForm(e.sheet)} saved />
                ) : (
                  <span className={styles.rowMain}>
                    {e.sheet.portraitUrl ? (
                      <img src={e.sheet.portraitUrl} alt="" />
                    ) : (
                      <span className={styles.noPortrait} aria-hidden />
                    )}
                    <span>
                      <b>{e.name}</b>
                      {tab === 'archive' && <em>{e.kind === 'pc' ? 'PC' : 'NPC'}</em>}
                      <small>{e.sheet.highConcept}</small>
                    </span>
                  </span>
                )}
                {(e.tags.length > 0 || tagging === id) && (
                  <div className={styles.tagLine}>
                    {tagging === id ? (
                      <form
                        className={styles.tagForm}
                        onSubmit={(ev) => {
                          ev.preventDefault();
                          setTagging(null);
                          void update([{ ...e, tags: parseTags(tagInput), savedAt: now() }]);
                        }}
                      >
                        <input
                          autoFocus
                          value={tagInput}
                          onChange={(ev) => setTagInput(ev.target.value)}
                          placeholder="태그를 쉼표로 나눠 적기"
                          aria-label={`${e.name} 태그`}
                        />
                        <button type="submit" className={styles.quiet}>
                          저장
                        </button>
                        <button
                          type="button"
                          className={styles.quiet}
                          onClick={() => setTagging(null)}
                        >
                          그만두기
                        </button>
                      </form>
                    ) : (
                      e.tags.map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={styles.tag}
                          onClick={() => setTag(t)}
                          title={`#${t} 태그만 보기`}
                        >
                          #{t}
                        </button>
                      ))
                    )}
                  </div>
                )}
                <div className={styles.actions} data-asking={asking || undefined}>
                  {asking ? (
                    <>
                      <span className={styles.warn} id={`del-${id}`}>
                        지우면 되돌릴 수 없음. 방에 데려간 캐릭터는 남는다
                      </span>
                      <button
                        type="button"
                        className={styles.danger}
                        aria-describedby={`del-${id}`}
                        disabled={busy}
                        aria-busy={busy || undefined}
                        onClick={() => void remove([e])}
                      >
                        {busy ? '지우는 중…' : `${e.name} 지우기`}
                      </button>
                      <button
                        type="button"
                        className={styles.quiet}
                        disabled={busy}
                        onClick={() => setConfirming(null)}
                      >
                        그만두기
                      </button>
                    </>
                  ) : (
                    <>
                      <label className={styles.pick}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggle(e)}
                          aria-label={`${e.name} 고르기`}
                        />
                      </label>
                      {e.kind === 'pc' ? (
                        <Link
                          href={`/create/?edit=${encodeURIComponent(e.key)}`}
                          className={styles.edit}
                        >
                          고치기
                        </Link>
                      ) : (
                        <button type="button" className={styles.edit} onClick={() => setNpcForm(e)}>
                          고치기
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.quiet}
                        disabled={busy}
                        onClick={() => duplicate(e)}
                      >
                        복제
                      </button>
                      <CopyButton
                        className={styles.quiet}
                        label="글로 복사"
                        title="시트 내용을 클립보드에 글로 복사"
                        getText={() => draftToText(e.sheet)}
                      />
                      <button
                        type="button"
                        className={styles.quiet}
                        onClick={() => startTagging(e)}
                      >
                        태그
                      </button>
                      <button
                        type="button"
                        className={styles.quiet}
                        disabled={busy}
                        onClick={() => void setArchived([e], !e.archived)}
                      >
                        {e.archived ? '꺼내기' : '보관'}
                      </button>
                      <button
                        type="button"
                        className={styles.quiet}
                        onClick={() => setConfirming(id)}
                      >
                        지우기
                      </button>
                      <span className={styles.date}>{savedDate(e.savedAt)}</span>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {account && account.kind !== 'member' && (
        <p className={lobby.muted}>
          지금 목록은 이 기기에만 있다. <Link href="/account/">로그인</Link>하면 다른 기기의
          방에서도 불러온다.
        </p>
      )}
      {account === null && (pcs.length > 0 || Array.isArray(npcs)) && (
        <p className={lobby.muted}>
          이 브라우저에만 저장됨. 브라우저 데이터를 지우면 함께 사라진다.
        </p>
      )}
    </>
  );
}

function EmptyNote({ tab, filtered }: { tab: ShelfTab; filtered: boolean }) {
  if (filtered) return <p className={lobby.muted}>찾는 조건에 맞는 시트 없음</p>;
  if (tab === 'archive')
    return (
      <p className={lobby.muted}>
        보관함이 비어 있다. 지금 안 쓰는 시트를 &lsquo;보관&rsquo;하면 지우지 않고 여기로 치워 둔다.
      </p>
    );
  if (tab === 'npc')
    return (
      <p className={lobby.note}>
        <strong>아직 저장한 NPC 없음</strong>
        &lsquo;빠른 NPC 만들기&rsquo;나 방의 NPC 시트에서 &lsquo;보관함에 저장&rsquo;하면 여기에
        모인다.
      </p>
    );
  return (
    <p className={lobby.note}>
      <strong>아직 저장한 캐릭터 없음</strong>
      <Link href="/create/">캐릭터 만들기</Link>에서 저장하면 여기에 모이고, 어느 방에서든 불러올 수
      있다.
    </p>
  );
}

/** 체크한 시트에 한 번에: 태그 붙이기·떼기, 보관·꺼내기, JSON 내보내기, 지우기 */
function BulkBar(p: {
  picked: ShelfEntry[];
  allShownPicked: boolean;
  busy: boolean;
  confirming: boolean;
  archiveTab: boolean;
  onAll: () => void;
  onTag: (tags: string[], on: boolean) => void;
  onArchive: (on: boolean) => void;
  onExport: () => void;
  onAskDelete: () => void;
  onDelete: () => void;
  onCancelDelete: () => void;
}) {
  const [tagText, setTagText] = useState('');
  const n = p.picked.length;
  const tags = parseTags(tagText);
  return (
    <div className={styles.bulk} role="toolbar" aria-label="고른 시트 한꺼번에">
      <label className={styles.pick}>
        <input
          type="checkbox"
          checked={p.allShownPicked}
          onChange={p.onAll}
          aria-label="보이는 시트 모두 고르기"
        />
        {n > 0 ? `${n}개 고름` : '모두 고르기'}
      </label>
      {n > 0 &&
        (p.confirming ? (
          <>
            <span className={styles.warn}>고른 {n}개를 지운다. 되돌릴 수 없음</span>
            <button type="button" className={styles.danger} disabled={p.busy} onClick={p.onDelete}>
              {p.busy ? '지우는 중…' : `${n}개 지우기`}
            </button>
            <button type="button" className={styles.quiet} onClick={p.onCancelDelete}>
              그만두기
            </button>
          </>
        ) : (
          <>
            <span className={styles.bulkTag}>
              <input
                value={tagText}
                onChange={(e) => setTagText(e.target.value)}
                placeholder="태그"
                aria-label="고른 시트에 붙이거나 뗄 태그"
              />
              <button
                type="button"
                className={styles.quiet}
                disabled={!tags.length || p.busy}
                onClick={() => {
                  p.onTag(tags, true);
                  setTagText('');
                }}
              >
                붙이기
              </button>
              <button
                type="button"
                className={styles.quiet}
                disabled={!tags.length || p.busy}
                onClick={() => {
                  p.onTag(tags, false);
                  setTagText('');
                }}
              >
                떼기
              </button>
            </span>
            <button
              type="button"
              className={styles.quiet}
              disabled={p.busy}
              onClick={() => p.onArchive(!p.archiveTab)}
            >
              {p.archiveTab ? '꺼내기' : '보관함으로'}
            </button>
            <button type="button" className={styles.quiet} onClick={p.onExport}>
              JSON 내보내기
            </button>
            <button type="button" className={styles.quiet} onClick={p.onAskDelete}>
              지우기
            </button>
          </>
        ))}
    </div>
  );
}
