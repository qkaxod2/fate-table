import { describe, expect, it } from 'vitest';
import type { SavedNpc } from '@/lib/gmLibrary';
import type { CharacterDraft } from '@/lib/myCharacters';
import {
  filterEntries,
  freshImports,
  nextCopyName,
  npcEntry,
  parseTags,
  pcEntry,
  quickNpc,
  readShelf,
  shelfJson,
  tagCounts,
  tierApproaches,
} from '@/lib/shelf';

const approaches = { careful: 1, clever: 0, flashy: 2, forceful: 3, quick: 2, sneaky: 1 };
const pc = (key: string, name: string, savedAt: string, more: Partial<CharacterDraft> = {}) =>
  pcEntry({
    key,
    name,
    savedAt,
    isNpc: false,
    highConcept: '떠돌이 기사',
    approaches,
    stunts: [],
    aspects: [],
    ...more,
  });
const npc = (key: string, name: string, savedAt: string, more: Partial<SavedNpc> = {}) =>
  npcEntry({
    key,
    savedAt,
    npc: {
      name,
      isNpc: true,
      highConcept: '성문 경비병',
      approaches,
      stunts: [],
      aspects: ['졸린 눈'],
    },
    ...more,
  });

describe('nextCopyName', () => {
  it('번호를 이어 붙인다', () => {
    expect(nextCopyName('경비병', ['경비병'])).toBe('경비병 2');
    expect(nextCopyName('경비병', ['경비병', '경비병 2', '경비병 5'])).toBe('경비병 6');
    expect(nextCopyName('경비병 2', ['경비병', '경비병 2'])).toBe('경비병 3');
    expect(nextCopyName('하윤 사본', ['하윤 사본'])).toBe('하윤 2');
    expect(nextCopyName('경비병(A)', ['경비병(A)'])).toBe('경비병(A) 2');
  });
});

describe('parseTags', () => {
  it('쉼표로 나누고 #과 겹침을 뗀다', () => {
    expect(parseTags('#경비대, 1장 ,경비대,, ')).toEqual(['경비대', '1장']);
  });
});

describe('filterEntries', () => {
  const list = [
    pc('a', '하윤', '2026-11-01T00:00:00Z', { tags: ['1장'] }),
    npc('b', '경비병 10', '2026-11-03T00:00:00Z', { tags: ['1장', '성문'] }),
    npc('c', '경비병 2', '2026-11-02T00:00:00Z'),
    npc('d', '옛 상인', '2026-11-04T00:00:00Z', { archived: true }),
  ];
  it('탭·태그·검색·정렬', () => {
    const base = { tag: null, query: '', order: 'recent' as const };
    expect(filterEntries(list, { ...base, tab: 'npc' }).map((e) => e.key)).toEqual(['b', 'c']);
    expect(filterEntries(list, { ...base, tab: 'archive' }).map((e) => e.key)).toEqual(['d']);
    expect(filterEntries(list, { ...base, tab: 'npc', order: 'name' }).map((e) => e.name)).toEqual([
      '경비병 2',
      '경비병 10',
    ]);
    expect(filterEntries(list, { ...base, tab: 'npc', tag: '성문' }).map((e) => e.key)).toEqual([
      'b',
    ]);
    expect(filterEntries(list, { ...base, tab: 'npc', query: '졸린 경비' })).toHaveLength(2);
    expect(tagCounts(list)).toEqual([
      ['1장', 2],
      ['성문', 1],
    ]);
  });
});

describe('tierApproaches', () => {
  it('등급별로 채운다', () => {
    expect(tierApproaches('mook', 'forceful', 'quick').forceful).toBe(1);
    const boss = tierApproaches('boss', 'forceful', 'quick');
    expect(Object.values(boss).sort()).toEqual([0, 1, 1, 2, 2, 3]);
    expect(boss.quick).toBe(2);
  });
});

describe('quickNpc', () => {
  it('규칙에 맞는 NPC를 만든다', () => {
    const n = quickNpc({
      name: '경비병',
      highConcept: '성문 경비병',
      trouble: '',
      aspects: ['졸린 눈', ''],
      approaches: tierApproaches('mook', 'forceful', 'quick'),
      stunt: { text: '창 찌르기', approach: 'forceful', action: 'attack' },
    });
    expect(n?.isNpc).toBe(true);
    expect(n?.aspects).toEqual(['졸린 눈']);
    expect(n?.stunts[0]?.bonus?.value).toBe(2);
  });
  it('이름이 비면 null', () => {
    expect(
      quickNpc({
        name: ' ',
        highConcept: 'x',
        trouble: '',
        aspects: [],
        approaches: tierApproaches('mook', 'forceful', 'quick'),
        stunt: { text: '', approach: 'forceful', action: 'attack' },
      }),
    ).toBeNull();
  });
});

describe('shelf JSON', () => {
  it('내보낸 것을 다시 읽으면 같은 시트·태그가 된다', () => {
    const list = [
      pc('a', '하윤', '2026-11-01T00:00:00Z', { tags: ['1장'] }),
      npc('b', '경비병', '2026-11-03T00:00:00Z', { archived: true }),
    ];
    const { sheets, skipped } = readShelf(JSON.parse(shelfJson(list)));
    expect(skipped).toBe(0);
    expect(sheets.map((s) => [s.kind, s.payload.name, s.tags, s.archived])).toEqual([
      ['pc', '하윤', ['1장'], false],
      ['npc', '경비병', [], true],
    ]);
  });
  it('옛 NPC 보관함 JSON과 배열도 받고, 틀린 것은 건너뛴다', () => {
    const old = {
      version: 1,
      npcs: [{ name: '도적', highConcept: '숲 도적', approaches }, { name: '' }],
    };
    const r = readShelf(old);
    expect(r.sheets.map((s) => s.kind)).toEqual(['npc']);
    expect(r.skipped).toBe(1);
    expect(
      readShelf([{ name: '세라', highConcept: '견습 마법사', approaches }]).sheets[0]?.kind,
    ).toBe('pc');
  });
  it('이미 있는 시트는 또 담지 않는다', () => {
    const have = [npc('b', '경비병', '2026-11-03T00:00:00Z')];
    const got = readShelf({
      npcs: [
        { name: '경비병', highConcept: '성문 경비병', approaches },
        { name: '도적', highConcept: '숲 도적', approaches },
      ],
    }).sheets;
    expect(freshImports(have, got).map((s) => s.payload.name)).toEqual(['도적']);
  });
});
