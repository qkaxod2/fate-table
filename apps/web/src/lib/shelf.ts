// 캐릭터 책장: 내 캐릭터(saved_characters)와 GM 보관함 NPC(gm_library)를 한 목록으로 다룬다.
// 태그·보관 표시는 각 행의 data(JSON) 안에 두므로 DB 모양은 그대로다. 브라우저 없이 시험하려고 화면과 따로 둔다.
import { APPROACHES, parseCommand, type Action, type Approach } from '@fate/rules-engine';
import type { NpcPayload, SavedNpc } from './gmLibrary';
import type { CharacterDraft } from './myCharacters';

export type ShelfKind = 'pc' | 'npc';
export type ShelfTab = 'pc' | 'npc' | 'archive';
export type ShelfOrder = 'recent' | 'name';

export interface ShelfEntry {
  kind: ShelfKind;
  key: string;
  savedAt: string;
  name: string;
  tags: string[];
  archived: boolean;
  /** 시트 카드·글로 복사에 쓰는 모양 (NPC도 캐릭터 초안 꼴로 맞춘다) */
  sheet: CharacterDraft;
}

/** 선택·목록 키: 두 보관함의 키가 겹쳐도 섞이지 않게 */
export const entryId = (e: Pick<ShelfEntry, 'kind' | 'key'>) => `${e.kind}:${e.key}`;

export function pcEntry(d: CharacterDraft): ShelfEntry {
  return {
    kind: 'pc',
    key: d.key,
    savedAt: d.savedAt,
    name: d.name,
    tags: d.tags ?? [],
    archived: !!d.archived,
    sheet: d,
  };
}

export function npcEntry(n: SavedNpc): ShelfEntry {
  return {
    kind: 'npc',
    key: n.key,
    savedAt: n.savedAt,
    name: n.npc.name,
    tags: n.tags ?? [],
    archived: !!n.archived,
    sheet: { ...n.npc, isNpc: true, key: n.key, savedAt: n.savedAt },
  };
}

export const TAG_MAX = 8;
const TAG_LEN = 20;

/** 「#경비대, 1장 , 경비대」 → ['경비대', '1장']. 쉼표·줄바꿈으로 나누고 앞의 #은 뗀다 */
export function parseTags(input: string): string[] {
  const out: string[] = [];
  for (const raw of input.split(/[,\n]/)) {
    const t = raw.trim().replace(/^#+/, '').trim().slice(0, TAG_LEN);
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, TAG_MAX);
}

export function addTags(tags: readonly string[], more: readonly string[]): string[] {
  return [...new Set([...tags, ...more])].slice(0, TAG_MAX);
}

export function removeTags(tags: readonly string[], less: readonly string[]): string[] {
  return tags.filter((t) => !less.includes(t));
}

/**
 * 사본 이름: 「경비병」 → 「경비병 2」, 이미 「경비병 2」가 있으면 「경비병 3」.
 * 「경비병 2」를 복제해도 「경비병 3」이 된다 (끝의 번호·「사본」은 떼고 센다).
 */
export function nextCopyName(name: string, names: readonly string[]): string {
  const base = name
    .trim()
    .replace(/\s*사본$/, '')
    .replace(/\s+\d+$/, '')
    .trim();
  let max = 1;
  const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+(\\d+))?$`);
  for (const n of names) {
    const m = re.exec(n.trim());
    if (m) max = Math.max(max, m[1] ? Number(m[1]) : 1);
  }
  const suffix = ` ${max + 1}`;
  return `${base.slice(0, 40 - suffix.length)}${suffix}`;
}

/** 검색에 걸리는 글: 이름 · 특성 · 특기 · 태그 */
function haystack(e: ShelfEntry): string {
  const s = e.sheet;
  return [
    s.name,
    s.highConcept,
    s.trouble ?? '',
    ...(s.aspects ?? []),
    ...(s.stunts ?? []).map((x) => x.text),
    ...e.tags,
  ]
    .join('\n')
    .toLowerCase();
}

export function matchesQuery(e: ShelfEntry, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = haystack(e);
  return words.every((w) => hay.includes(w));
}

export function inTab(e: ShelfEntry, tab: ShelfTab): boolean {
  if (tab === 'archive') return e.archived;
  return !e.archived && e.kind === tab;
}

export function sortEntries(list: readonly ShelfEntry[], order: ShelfOrder): ShelfEntry[] {
  return [...list].sort((a, b) =>
    order === 'name'
      ? a.name.localeCompare(b.name, 'ko', { numeric: true })
      : b.savedAt.localeCompare(a.savedAt),
  );
}

export function filterEntries(
  list: readonly ShelfEntry[],
  f: { tab: ShelfTab; tag: string | null; query: string; order: ShelfOrder },
): ShelfEntry[] {
  return sortEntries(
    list.filter(
      (e) => inTab(e, f.tab) && (!f.tag || e.tags.includes(f.tag)) && matchesQuery(e, f.query),
    ),
    f.order,
  );
}

/** 탭 안의 태그와 그 수 (많이 쓴 것부터) */
export function tagCounts(list: readonly ShelfEntry[]): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const e of list) for (const t of e.tags) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'));
}

// ── 빠른 NPC ────────────────────────────────────────────────

export type NpcTier = 'mook' | 'support' | 'boss';

export const NPC_TIERS: Record<NpcTier, { label: string; hint: string }> = {
  mook: { label: '잡졸', hint: '주 접근법 +1, 나머지 +0' },
  support: { label: '조연', hint: '주 +2, 보조 +1, 나머지 +0' },
  boss: { label: '강적', hint: '주 +3, 보조 +2, 나머지 +2 +1 +1 +0' },
};

/** 등급과 주·보조 접근법으로 접근법 값을 채운다 */
export function tierApproaches(
  tier: NpcTier,
  main: Approach,
  second: Approach,
): Record<Approach, number> {
  const out = Object.fromEntries(APPROACHES.map((a) => [a, 0])) as Record<Approach, number>;
  if (tier === 'mook') {
    out[main] = 1;
    return out;
  }
  if (tier === 'support') {
    out[main] = 2;
    if (second !== main) out[second] = 1;
    return out;
  }
  const rest = [2, 1, 1, 0];
  out[main] = 3;
  if (second !== main) out[second] = 2;
  else rest.unshift(2);
  for (const a of APPROACHES) if (a !== main && a !== second) out[a] = rest.shift() ?? 0;
  return out;
}

export interface QuickNpcForm {
  name: string;
  highConcept: string;
  trouble: string;
  aspects: string[];
  approaches: Record<Approach, number>;
  stunt: { text: string; approach: Approach; action: Action };
}

/**
 * 빠른 NPC 입력을 캐릭터 만들기 명령 꼴로 바꾼다. 규칙에 맞지 않으면 null.
 * 고치는 중이면 폼에 없는 값(지나온 이야기·초상화·둘째 이후 특기)은 원래 것을 남긴다.
 */
export function quickNpc(f: QuickNpcForm, base?: NpcPayload): NpcPayload | null {
  const firstStunt = f.stunt.text.trim()
    ? [
        {
          id: base?.stunts[0]?.id ?? 'stunt-1',
          text: f.stunt.text.trim(),
          kind: 'bonus' as const,
          bonus: { approach: f.stunt.approach, action: f.stunt.action, value: 2 as const },
        },
      ]
    : [];
  const payload = {
    ...(base ?? {}),
    name: f.name.trim(),
    isNpc: true,
    approaches: f.approaches,
    stunts: [...firstStunt, ...(base?.stunts.slice(1) ?? [])],
    highConcept: f.highConcept.trim(),
    ...(f.trouble.trim() ? { trouble: f.trouble.trim() } : { trouble: undefined }),
    aspects: f.aspects.map((a) => a.trim()).filter(Boolean),
  };
  try {
    const cmd = parseCommand({ type: 'character.create', payload });
    return cmd.type === 'character.create' ? cmd.payload : null;
  } catch {
    return null;
  }
}

// ── JSON 내보내기 · 가져오기 ─────────────────────────────────

/** 시트 하나를 JSON으로: 방에 보낼 내용 + 태그·보관 표시. 키·저장 시각은 빼서 다른 계정에서도 새로 담긴다 */
function exportOne(e: ShelfEntry) {
  const { key: _k, savedAt: _s, tags: _t, archived: _a, ...payload } = e.sheet;
  return {
    ...payload,
    ...(e.tags.length ? { tags: e.tags } : {}),
    ...(e.archived ? { archived: true } : {}),
  };
}

export function shelfJson(list: readonly ShelfEntry[]): string {
  return JSON.stringify(
    {
      version: 2,
      characters: list.filter((e) => e.kind === 'pc').map(exportOne),
      npcs: list.filter((e) => e.kind === 'npc').map(exportOne),
    },
    null,
    2,
  );
}

export interface ImportedSheet {
  kind: ShelfKind;
  payload: NpcPayload;
  tags: string[];
  archived: boolean;
}

export const IMPORT_MAX = 300;

function readOne(raw: unknown, kind: ShelfKind | null): ImportedSheet | null {
  if (!raw || typeof raw !== 'object') return null;
  // GM 보관함 행처럼 { npc: {...}, tags } 로 감싼 것도 받는다
  const wrapped =
    'npc' in raw ? (raw as { npc: unknown; tags?: unknown; archived?: unknown }) : null;
  const o = (wrapped ? wrapped.npc : raw) as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const meta = wrapped ?? o;
  const { ownerId: _o, sourceKey: _s, key: _k, savedAt: _a, tags: _t, archived: _r, ...rest } = o;
  const isNpc = kind ? kind === 'npc' : wrapped ? true : rest.isNpc === true;
  try {
    const cmd = parseCommand({ type: 'character.create', payload: { ...rest, isNpc } });
    if (cmd.type !== 'character.create') return null;
    const tags = Array.isArray(meta.tags)
      ? parseTags(meta.tags.filter((t): t is string => typeof t === 'string').join(','))
      : [];
    return {
      kind: isNpc ? 'npc' : 'pc',
      payload: cmd.payload,
      tags,
      archived: meta.archived === true,
    };
  } catch {
    return null;
  }
}

/**
 * 내보낸 책장 JSON을 읽는다. { characters, npcs } 꼴, 옛 NPC 보관함 꼴({ npcs }),
 * 그냥 배열(isNpc로 가른다), 시트 하나만 든 객체도 받는다. 규칙에 맞지 않는 것은 건너뛴다.
 */
export function readShelf(data: unknown): { sheets: ImportedSheet[]; skipped: number } {
  const groups: Array<[unknown[], ShelfKind | null]> = [];
  if (Array.isArray(data)) groups.push([data, null]);
  else if (data && typeof data === 'object') {
    const o = data as { characters?: unknown; npcs?: unknown };
    if (Array.isArray(o.characters)) groups.push([o.characters, 'pc']);
    if (Array.isArray(o.npcs)) groups.push([o.npcs, 'npc']);
    if (groups.length === 0) groups.push([[data], null]);
  }
  const sheets: ImportedSheet[] = [];
  let skipped = 0;
  for (const [list, kind] of groups)
    for (const raw of list) {
      if (sheets.length >= IMPORT_MAX) {
        skipped++;
        continue;
      }
      const s = readOne(raw, kind);
      if (s) sheets.push(s);
      else skipped++;
    }
  return { sheets, skipped };
}

/** 이름과 하이 컨셉이 같은 시트가 이미 책장(같은 종류)에 있으면 또 담지 않는다 */
export function freshImports(
  have: readonly ShelfEntry[],
  got: readonly ImportedSheet[],
): ImportedSheet[] {
  const seen = new Set(
    have.map((e) => `${e.kind}\n${e.name.trim()}\n${e.sheet.highConcept.trim()}`),
  );
  const out: ImportedSheet[] = [];
  for (const s of got) {
    const id = `${s.kind}\n${s.payload.name.trim()}\n${s.payload.highConcept.trim()}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(s);
  }
  return out;
}
