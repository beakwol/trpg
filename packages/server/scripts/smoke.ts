/**
 * MVP 수용 기준(부록 A) 엔드투엔드 스모크 테스트.
 * 실행 전 서버가 localhost:2567 에서 떠 있어야 한다: `npm run dev:server`
 */
import { Client, type Room } from 'colyseus.js';
import {
  C2S,
  S2C,
  type CameraCurvePoint,
  type ChatMessage,
  type Channel,
  type MapObject,
  type RoomSyncPayload,
  type SnapshotMeta,
} from '@trpg/shared';

const BASE = process.env.SMOKE_URL ?? 'http://localhost:2567';

async function post<T = Record<string, unknown>>(path: string, body: unknown, token?: string): Promise<T> {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return (await res.json()) as T;
}

interface Collected {
  sync: RoomSyncPayload | null;
  syncs: RoomSyncPayload[];
  upserts: MapObject[];
  removed: string[];
  messages: ChatMessage[];
  channels: Channel[];
  channelRemoved: string[];
  snapshotLists: SnapshotMeta[][];
  cameraCurves: (CameraCurvePoint[] | null)[];
  errors: unknown[];
}

function collect(room: Room): Collected {
  const c: Collected = {
    sync: null,
    syncs: [],
    upserts: [],
    removed: [],
    messages: [],
    channels: [],
    channelRemoved: [],
    snapshotLists: [],
    cameraCurves: [],
    errors: [],
  };
  room.onMessage(S2C.RoomSync, (p: RoomSyncPayload) => {
    c.sync = p;
    c.syncs.push(p);
  });
  room.onMessage(S2C.ObjectUpsert, (p: { object: MapObject }) => c.upserts.push(p.object));
  room.onMessage(S2C.ObjectRemoved, (p: { objectId: string }) => c.removed.push(p.objectId));
  room.onMessage(S2C.ChatMessage, (p: { message: ChatMessage }) => c.messages.push(p.message));
  room.onMessage(S2C.ChannelUpsert, (p: { channel: Channel }) => c.channels.push(p.channel));
  room.onMessage(S2C.ChannelRemoved, (p: { channelId: string }) => c.channelRemoved.push(p.channelId));
  room.onMessage(S2C.MapBackground, () => {});
  room.onMessage(S2C.SnapshotList, (p: { snapshots: SnapshotMeta[] }) => c.snapshotLists.push(p.snapshots));
  room.onMessage(S2C.CameraCurve, (p: { points: CameraCurvePoint[] | null }) => c.cameraCurves.push(p.points));
  room.onMessage(S2C.Error, (p: unknown) => c.errors.push(p));
  return c;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(fn: () => boolean, label: string, ms = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (fn()) return;
    await delay(50);
  }
  throw new Error(`timeout: ${label}`);
}

let passCount = 0;
function pass(name: string) {
  passCount++;
  console.log(`PASS ${name}`);
}

async function main() {
  const health = await fetch(`${BASE}/api/health`);
  if (!health.ok) throw new Error('health check failed');
  pass('헬스체크');

  const gmAuth = await post<{ token: string }>('/api/auth/guest', { nickname: 'GM' });
  const roomMeta = await post<{ code: string; viewMode: string }>(
    '/api/rooms',
    { name: '스모크 테스트 룸', viewMode: 'view45' },
    gmAuth.token,
  );
  if (roomMeta.viewMode !== 'view45') throw new Error('룸 생성 viewMode 저장 실패');
  const plAuth = await post<{ token: string }>('/api/auth/guest', { nickname: '플레이어A' });
  const pl2Auth = await post<{ token: string }>('/api/auth/guest', { nickname: '플레이어B' });
  pass('게스트 인증 + 룸 생성');

  const join = async (token: string, nickname: string) => {
    const client = new Client(BASE);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const room = await client.joinOrCreate<any>('trpg', { code: roomMeta.code, token, nickname });
    const col = collect(room);
    room.send(C2S.SyncRequest, {});
    await until(() => col.sync !== null, `${nickname} sync`);
    return { room, col };
  };

  const gm = await join(gmAuth.token, 'GM');
  const pl = await join(plAuth.token, '플레이어A');
  const pl2 = await join(pl2Auth.token, '플레이어B');
  if (gm.col.sync!.you.role !== 'gm') throw new Error('GM 역할 배정 실패');
  if (pl.col.sync!.you.role !== 'player') throw new Error('플레이어 역할 배정 실패');
  pass('2명 이상 동일 룸 코드 입장 + 역할 배정');

  // 프레즌스: GM 시점에서 3명 접속 확인
  await until(() => Object.keys(gm.room.state.toJSON().players ?? {}).length === 3, '프레즌스 3명');
  pass('프레즌스(접속자) 동기화');

  // 뷰 모드: 룸 생성 시 GM이 고정한 값이 전 참가자 sync에 포함
  if (gm.col.sync!.viewMode !== 'view45' || pl.col.sync!.viewMode !== 'view45')
    throw new Error('viewMode 동기화 실패');
  pass('뷰 모드(view45) 룸 생성 시 고정 + 동기화');

  // 벽(wall) 오브젝트 유형 보존 (45도 뷰: 2D 이미지를 벽처럼 세움)
  gm.room.send(C2S.ObjectCreate, { type: 'wall', label: '서재 벽', x: 0, y: 0, w: 200, h: 150 });
  await until(() => pl.col.upserts.some((o) => o.type === 'wall' && o.label === '서재 벽'), 'wall 업서트');
  pass('벽(wall) 오브젝트 유형 보존·동기화');

  const plMemberId = pl.col.sync!.you.memberId;
  const mainCh = gm.col.sync!.channels[0];

  // ── 가시성: gm_only 오브젝트는 플레이어에게 전송 자체가 없어야 한다 ──
  gm.room.send(C2S.ObjectCreate, { type: 'token', label: 'GM 메모', x: 10, y: 10, visibility: 'gm_only' });
  await until(() => gm.col.upserts.some((o) => o.label === 'GM 메모'), 'gm_only 업서트(GM)');
  await delay(700);
  if (pl.col.upserts.some((o) => o.label === 'GM 메모')) throw new Error('gm_only 오브젝트가 플레이어에게 전송됨!');
  pass('gm_only 오브젝트 데이터 미전송');

  // ── private 오브젝트: 지정 플레이어 A에게만 전송 ──
  gm.room.send(C2S.ObjectCreate, {
    type: 'token',
    label: '개인 단서',
    x: 100,
    y: 100,
    visibility: 'private',
    allowedViewerIds: [plMemberId],
  });
  await until(() => pl.col.upserts.some((o) => o.label === '개인 단서'), 'private 업서트(A)');
  await delay(700);
  if (pl2.col.upserts.some((o) => o.label === '개인 단서')) throw new Error('private 오브젝트가 B에게 전송됨!');
  pass('private 오브젝트: 지정 플레이어에게만 전송·표시 (수용 기준 §5.3)');

  const clueObj = pl.col.upserts.find((o) => o.label === '개인 단서')!;

  // ── 다이스: 서버 난수, 전원 동일 눈금 ──
  pl.room.send(C2S.DiceRoll, { expression: '2d6+3', channelId: mainCh.id, secret: false });
  await until(
    () =>
      [gm.col, pl.col, pl2.col].every((c) => c.messages.some((m) => m.kind === 'dice' && m.dice?.expression === '2d6+3')),
    '다이스 결과 3자 수신',
  );
  const diceOf = (c: Collected) => c.messages.find((m) => m.kind === 'dice' && m.dice?.expression === '2d6+3')!.dice!;
  const [dGm, dPl, dPl2] = [diceOf(gm.col), diceOf(pl.col), diceOf(pl2.col)];
  const values = JSON.stringify(dGm.rolls[0].values);
  if (JSON.stringify(dPl.rolls[0].values) !== values || JSON.stringify(dPl2.rolls[0].values) !== values)
    throw new Error('참가자별 다이스 눈금 불일치!');
  const expectedTotal = dGm.rolls[0].values.reduce((a, b) => a + b, 0) + 3;
  if (dGm.total !== expectedTotal) throw new Error('다이스 합계 오류');
  if (dGm.rolls[0].values.some((v) => v < 1 || v > 6)) throw new Error('다이스 눈금 범위 오류');
  pass('2d6+3 서버 난수: 전원 동일 눈금·합계 (수용 기준 §5.4)');

  // ── GM 비밀 굴림: GM에게만 ──
  gm.room.send(C2S.DiceRoll, { expression: '1d100', channelId: mainCh.id, secret: true });
  await until(() => gm.col.messages.some((m) => m.dice?.secret), 'GM 비밀 굴림 수신');
  await delay(700);
  if (pl.col.messages.some((m) => m.dice?.secret)) throw new Error('비밀 굴림이 플레이어에게 전송됨!');
  pass('GM 비밀 굴림은 GM에게만 (수용 기준 §5.4)');

  // ── 채널: 특정 플레이어 전용 정보 채널 ──
  gm.room.send(C2S.ChannelCreate, { name: '단서-A', kind: 'info', viewerIds: [plMemberId] });
  await until(() => pl.col.channels.some((c) => c.name === '단서-A'), '제한 채널 수신(A)');
  await delay(700);
  if (pl2.col.channels.some((c) => c.name === '단서-A')) throw new Error('제한 채널이 B에게 전송됨!');
  pass('제한 채널: 지정 플레이어 외 미표시 (수용 기준 §5.5)');

  // 채팅 메시지도 채널 권한을 따른다
  const clueCh = pl.col.channels.find((c) => c.name === '단서-A')!;
  gm.room.send(C2S.ChatSend, { channelId: clueCh.id, body: '첫 번째 단서: 서재의 열쇠' });
  await until(() => pl.col.messages.some((m) => m.body.includes('서재의 열쇠')), '제한 채널 메시지(A)');
  await delay(500);
  if (pl2.col.messages.some((m) => m.body.includes('서재의 열쇠'))) throw new Error('제한 채널 메시지가 B에게 전송됨!');
  pass('제한 채널 메시지 필터링');

  // ── 별명·아바타: 변경 후 채팅 발화자에 반영 ──
  pl.room.send(C2S.MemberUpdateProfile, { alias: '탐정A', avatarUrl: '/uploads/avatar-a.png' });
  await delay(300);
  pl.room.send(C2S.ChatSend, { channelId: mainCh.id, body: '단서를 찾았다' });
  await until(
    () => gm.col.messages.some((m) => m.senderName === '탐정A' && m.senderAvatar === '/uploads/avatar-a.png'),
    '별명/아바타 반영',
  );
  pass('별명·아바타: 상시 변경 + 채팅 발화자에 반영');

  // ── 카메라 각도 구간표: GM 설정 → 전 참가자 브로드캐스트 ──
  gm.room.send(C2S.CameraSetCurve, {
    points: [
      { zoom: 0, angle: 60 },
      { zoom: 50, angle: 45 },
      { zoom: 100, angle: 20 },
    ],
  });
  await until(() => pl.col.cameraCurves.some((c) => !!c && c.length === 3), '카메라 커브 수신');
  pass('줌 연동 카메라 각도 구간표: GM 설정 룸 전체 동기화');

  // ── 채널 대사 창 출력 설정 ──
  gm.room.send(C2S.ChannelUpdate, { channelId: mainCh.id, patch: { dialogueEnabled: true } });
  await until(
    () => pl.col.channels.some((c) => c.id === mainCh.id && c.dialogueEnabled === true),
    '대사 채널 설정 수신',
  );
  pass('채널별 대사 창 출력 설정 동기화');

  // ── 스냅샷: 저장 → 변경 → 복구 ──
  gm.room.send(C2S.SnapshotSave, { name: '도입부' });
  await until(() => gm.col.snapshotLists.some((l) => l.some((s) => s.name === '도입부')), '스냅샷 저장');
  const snap = gm.col.snapshotLists.at(-1)!.find((s) => s.name === '도입부')!;

  gm.room.send(C2S.ObjectMove, { objectId: clueObj.id, x: 500, y: 500 });
  await until(() => pl.col.upserts.some((o) => o.id === clueObj.id && o.x === 500), '이동 동기화(1초 내)');
  pass('오브젝트 이동 실시간 동기화 (수용 기준 §5.2)');

  const plSyncsBefore = pl.col.syncs.length;
  const pl2SyncsBefore = pl2.col.syncs.length;
  gm.room.send(C2S.SnapshotRestore, { snapshotId: snap.id });
  await until(
    () => pl.col.syncs.length > plSyncsBefore && pl2.col.syncs.length > pl2SyncsBefore,
    '복구 RoomSync 수신',
  );
  const plAfter = pl.col.syncs.at(-1)!;
  const restored = plAfter.objects.find((o) => o.id === clueObj.id);
  if (!restored || restored.x !== 100) throw new Error('스냅샷 복구 좌표 불일치');
  if (plAfter.objects.some((o) => o.label === 'GM 메모')) throw new Error('복구 sync에 gm_only 오브젝트 누수!');
  const pl2After = pl2.col.syncs.at(-1)!;
  if (pl2After.objects.some((o) => o.label === '개인 단서')) throw new Error('복구 sync에 private 오브젝트 누수(B)!');
  pass('스냅샷 저장·복구: 배치·가시성 정확 재현 (수용 기준 §5.6)');

  await gm.room.leave();
  await pl.room.leave();
  await pl2.room.leave();

  console.log(`\n✅ 스모크 테스트 통과 (${passCount}건)`);
  process.exit(0);
}

main().catch((e) => {
  console.error('\n❌ 스모크 테스트 실패:', e);
  process.exit(1);
});
