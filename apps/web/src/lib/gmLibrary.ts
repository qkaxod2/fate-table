// GM 보관함 (gm_library): 자주 쓰는 NPC와 미리 준비한 장면. 계정에 두고 어느 방에서나 꺼내 쓴다.
// 꺼내 쓰기는 평소 명령(character.create · scene.start · scene.mood · gm.note)을 차례로 보내는 것이다.
import type {
  Aspect,
  Backdrop,
  Character,
  Command,
  Music,
  RoomEvent,
  RoomState,
  SceneCondition,
  SceneSound,
  SceneTime,
  SceneWeather,
} from '@fate/rules-engine';
import { ensureSession, getSupabase } from './supabase';

export type NpcPayload = Extract<Command, { type: 'character.create' }>['payload'];

export interface SavedNpc {
  key: string;
  savedAt: string;
  npc: NpcPayload;
  /** 책장 정리용 태그. 방에 부를 때는 보내지 않는다 */
  tags?: string[];
  /** 책장의 보관함으로 치운 NPC. 방의 NPC 보관함 목록에서 숨긴다 */
  archived?: boolean;
}

export interface ScenePreset {
  key: string;
  savedAt: string;
  name: string;
  aspects: Array<{ text: string; hidden: boolean }>;
  mood?: {
    backdrop?: Backdrop | null;
    time?: SceneTime;
    weather?: SceneWeather;
    conditions?: SceneCondition[];
    sound?: SceneSound | null;
  };
  npcs: NpcPayload[];
  /** 열 때 틀 음악 (없으면 흐르던 음악을 그대로 둔다) */
  music?: Music;
  /** 강요 아이디어 · 진행 메모 (꺼낼 때 GM 메모로 남는다) */
  memo?: string;
}

/** 직접 올린 배경 그림 (주소는 portraits 버킷 uploads/<내 id>/ 아래) */
export interface SavedBackdrop {
  key: string;
  savedAt: string;
  name: string;
  url: string;
}

/** 자료(핸드아웃): 플레이어에게 띄워 줄 단서 · 편지 · 지도. gmNotes는 GM만 본다 (방에 보내지 않는다) */
export interface SavedHandout {
  key: string;
  savedAt: string;
  title: string;
  body: string;
  imageUrl?: string;
  gmNotes: string;
}

type Kind = 'npc' | 'scene' | 'backdrop' | 'handout';

async function client() {
  const sb = getSupabase();
  if (!sb) throw new Error('OFFLINE');
  await ensureSession(sb);
  const { data } = await sb.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) throw new Error('NOT_SIGNED_IN');
  return { sb, uid };
}

async function list<T>(kind: Kind): Promise<T[]> {
  const { sb } = await client();
  const { data, error } = await sb
    .from('gm_library')
    .select('data')
    .eq('kind', kind)
    .order('saved_at', { ascending: false })
    .limit(500);
  if (error) throw error;
  return data.map((r) => r.data as T);
}

async function save(kind: Kind, key: string, item: { savedAt: string }): Promise<void> {
  const { sb, uid } = await client();
  const { error } = await sb
    .from('gm_library')
    .upsert({ user_id: uid, kind, key, data: item, saved_at: item.savedAt });
  if (error) throw error;
}

async function saveMany(kind: Kind, items: Array<{ key: string; savedAt: string }>) {
  if (items.length === 0) return;
  const { sb, uid } = await client();
  const { error } = await sb
    .from('gm_library')
    .upsert(items.map((x) => ({ user_id: uid, kind, key: x.key, data: x, saved_at: x.savedAt })));
  if (error) throw error;
}

async function remove(kind: Kind, key: string): Promise<void> {
  const { sb } = await client();
  const { error } = await sb.from('gm_library').delete().eq('kind', kind).eq('key', key);
  if (error) throw error;
}

async function removeMany(kind: Kind, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const { sb } = await client();
  const { error } = await sb.from('gm_library').delete().eq('kind', kind).in('key', keys);
  if (error) throw error;
}

export const listNpcs = () => list<SavedNpc>('npc');
export const listScenes = () => list<ScenePreset>('scene');
export const deleteNpc = (key: string) => remove('npc', key);
export const deleteNpcs = (keys: string[]) => removeMany('npc', keys);
/** 태그·보관 표시까지 그대로 여러 NPC를 저장한다 (savedAt은 부른 쪽이 정한다) */
export const saveNpcItems = (items: SavedNpc[]) => saveMany('npc', items);
export const deleteScene = (key: string) => remove('scene', key);

export const listBackdrops = () => list<SavedBackdrop>('backdrop');
export const deleteBackdrop = (key: string) => remove('backdrop', key);

export function saveBackdrop(name: string, url: string): Promise<SavedBackdrop> {
  const item: SavedBackdrop = {
    key: crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    name: name.trim().slice(0, 40) || '내 배경',
    url,
  };
  return save('backdrop', item.key, item).then(() => item);
}

export const listHandouts = () => list<SavedHandout>('handout');
export const deleteHandout = (key: string) => remove('handout', key);

export function saveHandout(
  h: Omit<SavedHandout, 'key' | 'savedAt'> & { key?: string },
): Promise<SavedHandout> {
  const item: SavedHandout = {
    key: h.key ?? crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    title: h.title.trim().slice(0, 60),
    body: h.body.trim().slice(0, 4000),
    ...(h.imageUrl ? { imageUrl: h.imageUrl } : {}),
    gmNotes: h.gmNotes.trim().slice(0, 4000),
  };
  return save('handout', item.key, item).then(() => item);
}

/** 보관한 자료를 방에 보여 주는 명령 (GM 메모는 뺀다). to가 비면 모두에게 */
export function showHandoutCommand(h: SavedHandout, to: string[]): Command {
  return {
    type: 'handout.show',
    payload: {
      handoutId: h.key,
      title: h.title,
      ...(h.body ? { body: h.body } : {}),
      ...(h.imageUrl ? { imageUrl: h.imageUrl } : {}),
      to,
    },
  };
}

/** 파일 이름에서 배경 이름을 뽑는다: 확장자·앞 번호·밑줄을 덜어낸다 */
export function backdropName(file: string): string {
  return file
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/^\d+[-_.\s]+/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
}

export function saveNpc(
  npc: NpcPayload,
  key: string = crypto.randomUUID(),
  meta: Pick<SavedNpc, 'tags' | 'archived'> = {},
): Promise<void> {
  const item: SavedNpc = { key, savedAt: new Date().toISOString(), npc, ...meta };
  return save('npc', key, item);
}

export function saveScene(p: Omit<ScenePreset, 'key' | 'savedAt'> & { key?: string }) {
  const item: ScenePreset = {
    ...p,
    key: p.key ?? crypto.randomUUID(),
    savedAt: new Date().toISOString(),
  };
  return save('scene', item.key, item).then(() => item);
}

/** 방에 있는 캐릭터를 다시 만들 수 있는 명령 내용으로 (상처·운명점 같은 이번 판 상태는 뺀다) */
export function npcFromCharacter(c: Character, aspects: readonly Aspect[]): NpcPayload {
  const own = aspects.filter((a) => a.ownerType === 'character' && a.ownerId === c.id);
  const high = own.find((a) => a.kind === 'high')?.text ?? c.name;
  const trouble = own.find((a) => a.kind === 'trouble')?.text;
  const rest = own
    .filter((a) => a.kind === 'normal')
    .map((a) => a.text)
    .slice(0, 3);
  return {
    name: c.name,
    isNpc: true,
    approaches: c.approaches,
    stunts: c.stunts.map(({ usedThisSession: _u, ...s }) => s),
    highConcept: high,
    ...(trouble ? { trouble } : {}),
    aspects: rest,
    ...(c.backstory ? { backstory: c.backstory } : {}),
    ...(c.portraitUrl ? { portraitUrl: c.portraitUrl } : {}),
  };
}

/** 지금 장면을 준비함 한 칸으로 (장면 특성·분위기·무대에 선 NPC) */
export function presetFromScene(state: RoomState): Omit<ScenePreset, 'key' | 'savedAt'> | null {
  const scene = state.scene;
  if (!scene) return null;
  const aspects = Object.values(state.aspects)
    .filter((a) => a.ownerType === 'scene' && a.kind !== 'boost')
    .slice(0, 8)
    .map((a) => ({ text: a.text, hidden: a.hidden }));
  const npcs = Object.values(state.characters)
    .filter((c) => c.isNpc && !c.takenOut)
    .map((c) => npcFromCharacter(c, Object.values(state.aspects)));
  return {
    name: scene.name,
    aspects,
    mood: {
      ...(scene.backdrop ? { backdrop: scene.backdrop } : {}),
      ...(scene.ambience
        ? {
            time: scene.ambience.time,
            weather: scene.ambience.weather,
            conditions: scene.ambience.conditions,
          }
        : {}),
      ...(scene.sound ? { sound: scene.sound } : {}),
    },
    npcs,
    ...(state.music ? { music: state.music } : {}),
  };
}

/** 준비한 장면을 연다: (세션이 없으면 세션 시작) → 장면 → 분위기 → NPC → 메모. 하나라도 실패하면 거기서 멈춘다 */
export async function openPreset(
  p: ScenePreset,
  state: RoomState,
  run: (cmd: Command) => Promise<RoomEvent[]>,
): Promise<boolean> {
  if (!state.session && !(await run({ type: 'session.start', payload: {} })).length) return false;
  const started = await run({
    type: 'scene.start',
    payload: { name: p.name, aspects: p.aspects.slice(0, 8) },
  });
  if (!started.length) return false;
  if (p.mood && Object.keys(p.mood).length > 0) await run({ type: 'scene.mood', payload: p.mood });
  if (p.music) await run({ type: 'music.set', payload: p.music });
  // 이미 같은 이름의 NPC가 무대에 있으면 또 만들지 않는다
  const here = new Set(
    Object.values(state.characters)
      .filter((c) => c.isNpc && !c.takenOut)
      .map((c) => c.name),
  );
  for (const npc of p.npcs) {
    if (here.has(npc.name)) continue;
    await run({ type: 'character.create', payload: { ...npc, isNpc: true } });
  }
  if (p.memo?.trim())
    await run({ type: 'gm.note', payload: { text: `[${p.name}] ${p.memo.trim()}` } });
  return true;
}
