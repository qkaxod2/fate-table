import { z } from 'zod';
import {
  ACTIONS,
  APPROACHES,
  BACKDROPS,
  CONSEQUENCE_SLOTS,
  MUSIC_TRACKS,
  SCENE_CONDITIONS,
  SCENE_SOUNDS,
  SCENE_TIMES,
  SCENE_WEATHERS,
  STAGE_FX,
} from './types';

const id = z.string().min(1).max(64);

/** 공백·폭 0 공백·한글 채움문자·방향 제어처럼 화면에 아무것도 안 보이는 글자 */
const INVISIBLE =
  /[\s\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u206A-\u206F\u3164\uFEFF\uFFA0]/gu;
/** 눈에 보이는 글자가 하나라도 있는지 (이름·채팅이 빈칸처럼 보이지 않게) */
export const hasVisibleText = (s: string) => s.replace(INVISIBLE, '').length > 0;

const visible = (max: number) =>
  z.string().trim().min(1).max(max).refine(hasVisibleText, { message: 'empty' });
const text = visible(200);
/** 지나온 이야기 (자유 서술). 비우면 지운 것으로 본다 */
const backstory = z.string().trim().max(4000);
const approach = z.enum(APPROACHES);
const action = z.enum(ACTIONS);
const slot = z.enum(CONSEQUENCE_SLOTS);
const side = z.enum(['active', 'defense']);
const approaches = z.object(
  Object.fromEntries(APPROACHES.map((a) => [a, z.number().int().min(-2).max(8)])) as Record<
    (typeof APPROACHES)[number],
    z.ZodNumber
  >,
);
const stunt = z.object({
  id,
  text,
  kind: z.enum(['bonus', 'once_per_session']),
  bonus: z.object({ approach, action, value: z.literal(2) }).optional(),
});
/** 지도 좌표는 0~100 (%) */
const coord = z.number().min(0).max(100);
const zone = z.object({ name: text, x: coord, y: coord });

function cmd<T extends string, P extends z.ZodRawShape>(type: T, payload: P) {
  return z.object({ type: z.literal(type), payload: z.object(payload) });
}

/** 클라이언트 → 서버 명령. 서버와 클라이언트가 같은 스키마를 쓴다. */
export const CommandSchema = z.discriminatedUnion('type', [
  cmd('session.start', { title: text.optional() }),
  cmd('session.end', { summary: z.string().max(4000).optional() }),
  cmd('scene.start', {
    name: text,
    pcIds: z.array(id).optional(),
    zones: z.array(zone).max(12).optional(),
    aspects: z
      .array(z.object({ text, hidden: z.boolean().default(false) }))
      .max(8)
      .optional(),
  }),
  cmd('scene.end', {}),
  /** 지금 장면의 기본 배경과 분위기. 빠진 것은 그대로 둔다 */
  cmd('scene.mood', {
    backdrop: z.enum(BACKDROPS).nullable().optional(),
    time: z.enum(SCENE_TIMES).optional(),
    weather: z.enum(SCENE_WEATHERS).optional(),
    conditions: z.array(z.enum(SCENE_CONDITIONS)).max(SCENE_CONDITIONS.length).optional(),
    sound: z.enum(SCENE_SOUNDS).nullable().optional(),
  }),

  cmd('character.create', {
    name: text,
    isNpc: z.boolean().default(false),
    ownerId: id.nullable().optional(),
    approaches,
    stunts: z.array(stunt).max(5).default([]),
    highConcept: text,
    trouble: text.optional(),
    aspects: z.array(text).max(3).default([]),
    backstory: backstory.optional(),
    /** 캐릭터 만들기에서 그린 초상화 (공개 Storage URL) */
    portraitUrl: z.string().url().max(500).optional(),
    /** 캐릭터 만들기에서 저장한 초안의 키. 같은 초안을 두 번 데려오지 않게 한다 */
    sourceKey: id.optional(),
  }),
  cmd('character.update', {
    id,
    patch: z.object({
      name: text.optional(),
      approaches: approaches.optional(),
      stunts: z.array(stunt).max(5).optional(),
      backstory: backstory.optional(),
    }),
  }),
  /** GM이 불러온 NPC를 방에서 내보낸다 (보관함 사본은 그대로) */
  cmd('character.dismiss', { id }),
  cmd('milestone.grant', {
    characterIds: z.array(id).min(1),
    size: z.enum(['minor', 'significant', 'major']),
  }),

  cmd('aspect.add', {
    ownerType: z.enum(['character', 'scene', 'zone']),
    ownerId: id,
    kind: z.enum(['normal', 'situation', 'boost']),
    text,
    freeInvokes: z.number().int().min(0).max(2).default(0),
    hidden: z.boolean().default(false),
  }),
  cmd('aspect.reveal', { aspectId: id }),
  cmd('aspect.update', { aspectId: id, text }),
  cmd('aspect.remove', { aspectId: id }),

  cmd('roll.request', {
    characterId: id,
    action,
    approach,
    difficulty: z.number().int().min(-2).max(10).optional(),
    /** 대상이 있으면 반대 굴림(방어자가 굴려 동시에 공개) */
    targetId: id.optional(),
  }),
  cmd('roll.defend', { rollId: id, approach }),
  cmd('invoke.apply', {
    rollId: id,
    side: side.default('active'),
    aspectId: id,
    mode: z.enum(['bonus', 'reroll']),
    paidWith: z.enum(['fate_point', 'free_invoke']),
  }),
  /** 확정 전에 +2로 낸 특성을 다시 뺀다. 운명점·무료 발동·부스트를 돌려받는다 */
  cmd('invoke.revoke', { rollId: id, side: side.default('active'), aspectId: id }),
  cmd('stunt.apply', { rollId: id, side: side.default('active'), stuntId: id }),
  /** 도움 주기: 판정 당사자가 아닌 아군이 +1을 보탠다 */
  cmd('roll.help', { rollId: id, side: side.default('active'), helperId: id }),
  cmd('roll.defense_ready', { rollId: id }),
  cmd('roll.finalize', { rollId: id, reduceForBoost: z.boolean().default(false) }),

  cmd('fate.adjust', { target: id, delta: z.number().int().min(-10).max(10) }),
  cmd('compel.offer', { aspectId: id, targetId: id, text }),
  cmd('compel.respond', { compelId: id, accept: z.boolean() }),
  cmd('compel.withdraw', { compelId: id }),
  /** 자발적 강요: 플레이어가 자기 캐릭터의 특성으로 꼬이는 상황을 GM에게 제안한다 */
  cmd('compel.propose', { aspectId: id, characterId: id, text }),
  /** GM이 자발적 강요 제안을 받아들이거나(운명점 +1) 거절한다 */
  cmd('compel.decide', { compelId: id, accept: z.boolean() }),

  cmd('conflict.start', {
    kind: z.enum(['physical', 'mental']),
    participantIds: z.array(id).min(2),
  }),
  cmd('conflict.next', {}),
  cmd('conflict.end', {}),
  cmd('damage.absorb', {
    rollId: id,
    takeOut: z.boolean().default(false),
    stressBox: z
      .union([z.literal(1), z.literal(2), z.literal(3)])
      .nullable()
      .default(null),
    consequences: z.array(z.object({ slot, text })).max(3).default([]),
  }),
  cmd('character.concede', { characterId: id }),
  cmd('consequence.startRecovery', { characterId: id, slot }),
  cmd('consequence.clear', { characterId: id, slot }),
  /** GM이 스트레스 칸을 손으로 체크하거나 비운다 */
  cmd('stress.set', {
    characterId: id,
    box: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    used: z.boolean(),
  }),
  /** GM이 후유증을 손으로 적어 넣거나 고친다 (빈 칸이면 새로, 있으면 글만 고친다) */
  cmd('consequence.set', { characterId: id, slot, text }),

  cmd('contest.start', { sides: z.array(id).length(2) }),
  cmd('contest.exchange', {
    winnerId: id.nullable(),
    victories: z.union([z.literal(1), z.literal(2)]).default(1),
  }),
  cmd('contest.end', {}),
  cmd('challenge.start', { title: text, steps: z.array(text).min(1).max(8) }),
  cmd('challenge.step', {
    index: z.number().int().min(0),
    outcome: z.enum(['fail', 'tie', 'success', 'style']),
  }),
  cmd('challenge.end', {}),

  cmd('zone.add', zone.shape),
  cmd('zone.link', { from: id, to: id }),
  cmd('zone.unlink', { from: id, to: id }),
  cmd('zone.update', {
    zoneId: id,
    name: text.optional(),
    x: coord.optional(),
    y: coord.optional(),
  }),
  cmd('zone.remove', { zoneId: id }),
  cmd('token.move', { characterId: id, zoneId: id.nullable() }),

  cmd('media.attach', {
    kind: z.enum(['portrait', 'standing', 'scene']),
    /** 캐릭터 id 또는 장면 id */
    target: id,
    url: z.string().url().max(500),
    /** 스탠딩일 때 어떤 표정인지 (없으면 기본) */
    expression: z.string().min(1).max(24).optional(),
    meta: z
      .object({
        presetId: z.string().min(1).max(24),
        prompt: z.string().max(1000),
        seed: z.number().int().min(0).max(4294967295),
      })
      .optional(),
  }),
  cmd('character.expression', {
    characterId: id,
    expression: z.string().min(1).max(24).nullable(),
  }),

  cmd('chat.post', {
    text: visible(2000),
    as: text.optional(),
    /** 귓속말: GM이면 받을 참가자 userId, 플레이어면 GM에게 (값은 무엇이든 GM에게만 간다) */
    whisper: id.optional(),
    /** 캐릭터 밖 잡담 (OOC) */
    ooc: z.boolean().optional(),
  }),
  /** GM 비밀 굴림: GM만 보는 주사위 4개 (상태와 상관없다) */
  cmd('dice.secret', {
    modifier: z.number().int().min(-10).max(10).default(0),
    label: text.optional(),
  }),
  /** 배경 음악: 기본 곡(track), 음악 파일 주소(url), 유튜브 영상 id(youtube). 모두 없으면 끈다 */
  cmd('music.set', {
    track: z.enum(MUSIC_TRACKS).optional(),
    youtube: z
      .string()
      .regex(/^[\w-]{11}$/)
      .optional(),
    url: z
      .string()
      .url()
      .max(500)
      .refine((u) => u.startsWith('https://'), { message: 'https' })
      .optional(),
    title: visible(80).optional(),
  }),
  /** 유튜브 음악을 모두에게 잠시 멈추거나 다시 튼다 */
  cmd('music.pause', { paused: z.boolean() }),
  /** 이야기 속 시계를 맞춘다 (며칠째, 그날의 분) */
  cmd('clock.set', {
    day: z.number().int().min(1).max(9999),
    minute: z.number().int().min(0).max(1439),
  }),
  /** 시계를 앞뒤로 돌린다 (분). 여러 번 눌러도 서버의 시각에 차례로 더해진다 */
  cmd('clock.advance', {
    minutes: z
      .number()
      .int()
      .min(-7 * 1440)
      .max(7 * 1440)
      .refine((m) => m !== 0, { message: 'zero' }),
  }),
  /** 시계를 치운다 */
  cmd('clock.clear', {}),
  cmd('gm.note', { text: visible(4000) }),
  /** 자료(핸드아웃) 보여 주기: to가 비면 모두에게, 있으면 그 참가자들에게만. 같은 id로 다시 보내면 고친 내용으로 바뀐다 */
  cmd('handout.show', {
    handoutId: id,
    title: visible(60),
    body: z.string().trim().max(4000).optional(),
    imageUrl: z
      .string()
      .url()
      .max(500)
      .refine((u) => u.startsWith('https://'), { message: 'https' })
      .optional(),
    to: z.array(id).max(12).default([]),
  }),
  /** 보여 준 자료를 거둔다 (모두의 자료함에서 빠진다) */
  cmd('handout.hide', { handoutId: id }),
  cmd('narration.post', { text: visible(4000) }),
  cmd('sfx.play', { assetId: id }),
  cmd('stage.fx', { kind: z.enum(STAGE_FX), characterId: id.optional() }),
  cmd('event.undo', { targetSeq: z.number().int().min(1), reason: text.optional() }),
]);

export type Command = z.infer<typeof CommandSchema>;
export type CommandType = Command['type'];
export type CommandOf<T extends CommandType> = Extract<Command, { type: T }>;

export function parseCommand(input: unknown): Command {
  return CommandSchema.parse(input);
}
