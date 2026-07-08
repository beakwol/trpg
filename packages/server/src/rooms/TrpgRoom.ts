import crypto from 'node:crypto';
import { Room, type Client } from 'colyseus';
import {
  C2S,
  S2C,
  canMoveObject,
  canPostChannel,
  canSeeObject,
  canViewChannel,
  buildDiceResult,
  parseDice,
  sanitizeCameraCurve,
  type CameraCurvePoint,
  type CameraSetCurveIntent,
  type Channel,
  type ChannelCreateIntent,
  type ChannelUpdateIntent,
  type ChatMessage,
  type ChatSendIntent,
  type DiceRollIntent,
  type MapObject,
  type MemberUpdateProfileIntent,
  type ObjectCreateIntent,
  type ObjectMoveIntent,
  type ObjectSetVisibilityIntent,
  type ObjectUpdateIntent,
  type Role,
  type RoomSyncPayload,
  type SnapshotSaveIntent,
  type ViewerCtx,
  type Visibility,
} from '@trpg/shared';
import { verifyToken } from '../auth.js';
import {
  newId,
  roomStateStore,
  roomStore,
  snapshotStore,
  type MemberProfileRec,
  type RoomRec,
  type SnapshotRec,
} from '../store.js';
import { PlayerState, TrpgRoomState } from './state.js';

const MAX_MESSAGES_PER_CHANNEL = 500;
const COORD_LIMIT = 100_000;
const VISIBILITIES: Visibility[] = ['public', 'private', 'gm_only', 'hidden'];
const CHANNEL_KINDS = ['info', 'talk', 'command'] as const;
const OBJECT_TYPES = ['token', 'image', 'wall', 'model'] as const;

interface JoinOptions {
  code?: string;
  token?: string;
  nickname?: string;
}

interface AuthCtx {
  memberId: string;
  name: string;
}

function clampCoord(n: unknown): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(-COORD_LIMIT, Math.min(COORD_LIMIT, Math.round(v * 100) / 100));
}

function clampSize(n: unknown, fallback = 80): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(8, Math.min(4000, Math.round(v)));
}

/**
 * 세션 = 룸 (기획서 §1.2). 모든 게임 상태의 단일 진실 공급원.
 * 클라이언트는 intent만 보내고, 서버가 권한 검증 후
 * 수신자별 가시성 필터링을 거쳐 브로드캐스트한다. (기획서 §3.3, §4)
 */
export class TrpgRoom extends Room<TrpgRoomState> {
  private meta!: RoomRec;
  private background: string | null = null;
  private objects = new Map<string, MapObject>();
  private channels = new Map<string, Channel>();
  private messages = new Map<string, ChatMessage[]>();
  private snapshots: SnapshotRec[] = [];
  /** memberId → 별명/아바타 (재접속 간 유지) */
  private profiles = new Map<string, MemberProfileRec>();
  /** 줌 연동 카메라 각도 구간표 (null = 45도 고정) */
  private cameraCurve: CameraCurvePoint[] | null = null;
  /** sessionId → memberId */
  private sessionMember = new Map<string, string>();

  onCreate(options: JoinOptions) {
    const rec = roomStore.findByCode(String(options.code ?? ''));
    if (!rec) throw new Error('room_not_found');
    this.meta = rec;
    this.setState(new TrpgRoomState());
    this.state.roomName = rec.name;
    this.snapshots = snapshotStore.list(rec.id);

    const persisted = roomStateStore.load(rec.id);
    if (persisted) {
      this.background = persisted.background;
      for (const o of persisted.objects) this.objects.set(o.id, o);
      for (const c of persisted.channels) this.channels.set(c.id, c);
      for (const [chId, msgs] of Object.entries(persisted.messages)) this.messages.set(chId, msgs);
      for (const [mid, prof] of Object.entries(persisted.profiles ?? {})) this.profiles.set(mid, prof);
      this.cameraCurve = persisted.cameraCurve ?? null;
    }
    if (this.channels.size === 0) {
      const main: Channel = { id: newId('ch'), name: '메인', kind: 'talk', viewerIds: null, posterIds: null, order: 0 };
      this.channels.set(main.id, main);
      this.messages.set(main.id, []);
      this.persist();
    }
    this.registerHandlers();
    this.registerSyncRequest();
  }

  onAuth(_client: Client, options: JoinOptions): AuthCtx {
    const t = verifyToken(String(options.token ?? ''));
    return { memberId: t.sub, name: t.name };
  }

  onJoin(client: Client, options: JoinOptions, auth?: AuthCtx) {
    if (!auth) {
      client.leave();
      return;
    }
    const memberId = auth.memberId;
    this.sessionMember.set(client.sessionId, memberId);
    const nickname = String(options.nickname ?? '').trim().slice(0, 20) || auth.name;
    const role = this.roleOf(memberId);
    // 별명/아바타는 룸 상태에 영속 — 재접속해도 유지
    const profile = this.profiles.get(memberId) ?? { alias: nickname, avatarUrl: null };
    this.profiles.set(memberId, profile);
    const existing = this.state.players.get(memberId);
    if (existing) {
      existing.connected = true;
      existing.nickname = nickname;
      existing.alias = profile.alias;
      existing.avatarUrl = profile.avatarUrl ?? '';
    } else {
      this.state.players.set(
        memberId,
        new PlayerState(memberId, nickname, role, profile.alias, profile.avatarUrl ?? ''),
      );
    }
    client.send(S2C.RoomSync, this.buildSync({ memberId, role }));
  }

  async onLeave(client: Client, consented: boolean) {
    const memberId = this.sessionMember.get(client.sessionId);
    this.sessionMember.delete(client.sessionId);
    if (!memberId) return;

    const othersConnected = [...this.sessionMember.values()].includes(memberId);
    const player = this.state.players.get(memberId);
    if (player && !othersConnected) player.connected = false;

    if (consented) {
      if (!othersConnected) this.state.players.delete(memberId);
      return;
    }
    try {
      // 재접속 허용 (기획서 §5.2): 120초 내 복귀 시 상태 재전송
      await this.allowReconnection(client, 120);
      this.sessionMember.set(client.sessionId, memberId);
      const p = this.state.players.get(memberId);
      if (p) p.connected = true;
      client.send(S2C.RoomSync, this.buildSync({ memberId, role: this.roleOf(memberId) }));
    } catch {
      if (![...this.sessionMember.values()].includes(memberId)) this.state.players.delete(memberId);
    }
  }

  onDispose() {
    this.persist(true);
  }

  /* ── helpers ── */

  private roleOf(memberId: string): Role {
    return memberId === this.meta.gmMemberId ? 'gm' : 'player';
  }

  private viewerOfClient(client: Client): ViewerCtx | null {
    const memberId = this.sessionMember.get(client.sessionId);
    if (!memberId) return null;
    return { memberId, role: this.roleOf(memberId) };
  }

  private nicknameOf(memberId: string): string {
    return this.state.players.get(memberId)?.nickname ?? '?';
  }

  /** 발화자 표시명: 별명 우선 (기획서 §5.5 발화자 표시) */
  private aliasOf(memberId: string): string {
    return this.profiles.get(memberId)?.alias || this.nicknameOf(memberId);
  }

  private avatarOf(memberId: string): string | null {
    return this.profiles.get(memberId)?.avatarUrl ?? null;
  }

  /** 모든 전송 경로는 이 함수를 통해 수신자 권한을 검사한다 (기획서 §11 숨김 정보 누수 방지) */
  private sendToEligible(pred: (v: ViewerCtx) => boolean, type: string, payload: unknown) {
    for (const client of this.clients) {
      const v = this.viewerOfClient(client);
      if (v && pred(v)) client.send(type, payload);
    }
  }

  private buildSync(viewer: ViewerCtx): RoomSyncPayload {
    const channels = [...this.channels.values()]
      .filter((c) => canViewChannel(c, viewer))
      .sort((a, b) => a.order - b.order);
    const messages: Record<string, ChatMessage[]> = {};
    for (const ch of channels) {
      messages[ch.id] = (this.messages.get(ch.id) ?? []).filter(
        (m) => !m.dice?.secret || viewer.role === 'gm' || m.dice.requesterId === viewer.memberId,
      );
    }
    return {
      you: {
        memberId: viewer.memberId,
        nickname: this.nicknameOf(viewer.memberId),
        alias: this.aliasOf(viewer.memberId),
        avatarUrl: this.avatarOf(viewer.memberId),
        role: viewer.role,
        connected: true,
      },
      roomName: this.meta.name,
      viewMode: this.meta.viewMode ?? 'top2d',
      cameraCurve: this.cameraCurve,
      background: this.background,
      objects: [...this.objects.values()].filter((o) => canSeeObject(o, viewer)),
      channels,
      messages,
      snapshots: viewer.role === 'gm' ? this.snapshots.map(({ id, name, createdAt }) => ({ id, name, createdAt })) : [],
    };
  }

  private persist(immediate = false) {
    roomStateStore.save(
      this.meta.id,
      {
        background: this.background,
        objects: [...this.objects.values()],
        channels: [...this.channels.values()],
        messages: Object.fromEntries(this.messages),
        profiles: Object.fromEntries(this.profiles),
        cameraCurve: this.cameraCurve,
      },
      immediate,
    );
  }

  private pushMessage(msg: ChatMessage) {
    const list = this.messages.get(msg.channelId) ?? [];
    list.push(msg);
    if (list.length > MAX_MESSAGES_PER_CHANNEL) list.splice(0, list.length - MAX_MESSAGES_PER_CHANNEL);
    this.messages.set(msg.channelId, list);
  }

  private nextZ(): number {
    let max = 0;
    for (const o of this.objects.values()) max = Math.max(max, o.zIndex);
    return max + 1;
  }

  private handle<T>(type: string, fn: (client: Client, viewer: ViewerCtx, payload: T) => void) {
    this.onMessage<T>(type, (client, payload) => {
      const viewer = this.viewerOfClient(client);
      if (!viewer) return;
      try {
        fn(client, viewer, payload ?? ({} as T));
      } catch (e) {
        client.send(S2C.Error, { code: 'bad_request', message: e instanceof Error ? e.message : 'error' });
      }
    });
  }

  /* ── intent handlers ── */

  private registerHandlers() {
    this.handle<ObjectCreateIntent>(C2S.ObjectCreate, (_c, viewer, p) => {
      const isGm = viewer.role === 'gm';
      const visibility: Visibility =
        isGm && VISIBILITIES.includes(p.visibility as Visibility) ? (p.visibility as Visibility) : 'public';
      const obj: MapObject = {
        id: newId('obj'),
        type: OBJECT_TYPES.includes(p.type) ? p.type : 'token',
        label: String(p.label ?? '').slice(0, 50),
        color: typeof p.color === 'string' ? p.color.slice(0, 20) : '#4f8cff',
        assetUrl: typeof p.assetUrl === 'string' ? p.assetUrl.slice(0, 500) : null,
        x: clampCoord(p.x),
        y: clampCoord(p.y),
        w: clampSize(p.w),
        h: clampSize(p.h),
        rotation: 0,
        zIndex: this.nextZ(),
        visibility,
        allowedViewerIds: isGm && Array.isArray(p.allowedViewerIds) ? p.allowedViewerIds.map(String) : [],
        ownerId: isGm ? (typeof p.ownerId === 'string' ? p.ownerId : null) : viewer.memberId,
        locked: false,
      };
      this.objects.set(obj.id, obj);
      this.sendToEligible((v) => canSeeObject(obj, v), S2C.ObjectUpsert, { object: obj });
      this.persist();
    });

    this.handle<ObjectMoveIntent>(C2S.ObjectMove, (_c, viewer, p) => {
      const obj = this.objects.get(String(p.objectId));
      if (!obj || !canMoveObject(obj, viewer)) return;
      obj.x = clampCoord(p.x);
      obj.y = clampCoord(p.y);
      this.sendToEligible((v) => canSeeObject(obj, v), S2C.ObjectUpsert, { object: obj });
      this.persist();
    });

    this.handle<ObjectUpdateIntent>(C2S.ObjectUpdate, (_c, viewer, p) => {
      const obj = this.objects.get(String(p.objectId));
      if (!obj) return;
      const isGm = viewer.role === 'gm';
      if (!isGm && obj.ownerId !== viewer.memberId) return;
      const patch = p.patch ?? {};
      if (typeof patch.label === 'string') obj.label = patch.label.slice(0, 50);
      if (typeof patch.color === 'string') obj.color = patch.color.slice(0, 20);
      if (patch.w !== undefined) obj.w = clampSize(patch.w, obj.w);
      if (patch.h !== undefined) obj.h = clampSize(patch.h, obj.h);
      if (patch.rotation !== undefined && Number.isFinite(Number(patch.rotation)))
        obj.rotation = Number(patch.rotation) % 360;
      if (patch.zIndex !== undefined && Number.isFinite(Number(patch.zIndex))) obj.zIndex = Number(patch.zIndex);
      if (isGm && typeof patch.locked === 'boolean') obj.locked = patch.locked;
      if (isGm && (typeof patch.ownerId === 'string' || patch.ownerId === null)) obj.ownerId = patch.ownerId;
      this.sendToEligible((v) => canSeeObject(obj, v), S2C.ObjectUpsert, { object: obj });
      this.persist();
    });

    this.handle<ObjectSetVisibilityIntent>(C2S.ObjectSetVisibility, (_c, viewer, p) => {
      if (viewer.role !== 'gm') return;
      const obj = this.objects.get(String(p.objectId));
      if (!obj || !VISIBILITIES.includes(p.visibility)) return;
      // 변경 전 가시성을 기억해, 잃은 클라이언트에는 제거 이벤트만 보낸다 (데이터 미전송 원칙)
      const before = new Map<Client, boolean>();
      for (const cl of this.clients) {
        const v = this.viewerOfClient(cl);
        before.set(cl, !!v && canSeeObject(obj, v));
      }
      obj.visibility = p.visibility;
      obj.allowedViewerIds = Array.isArray(p.allowedViewerIds) ? p.allowedViewerIds.map(String) : [];
      for (const cl of this.clients) {
        const v = this.viewerOfClient(cl);
        if (!v) continue;
        if (canSeeObject(obj, v)) cl.send(S2C.ObjectUpsert, { object: obj });
        else if (before.get(cl)) cl.send(S2C.ObjectRemoved, { objectId: obj.id });
      }
      this.persist();
    });

    this.handle<{ objectId: string }>(C2S.ObjectDelete, (_c, viewer, p) => {
      const obj = this.objects.get(String(p.objectId));
      if (!obj) return;
      if (viewer.role !== 'gm' && obj.ownerId !== viewer.memberId) return;
      const couldSee = new Map<Client, boolean>();
      for (const cl of this.clients) {
        const v = this.viewerOfClient(cl);
        couldSee.set(cl, !!v && canSeeObject(obj, v));
      }
      this.objects.delete(obj.id);
      for (const cl of this.clients) if (couldSee.get(cl)) cl.send(S2C.ObjectRemoved, { objectId: obj.id });
      this.persist();
    });

    this.handle<{ url: string | null }>(C2S.MapSetBackground, (_c, viewer, p) => {
      if (viewer.role !== 'gm') return;
      this.background = typeof p.url === 'string' ? p.url.slice(0, 500) : null;
      this.broadcast(S2C.MapBackground, { background: this.background });
      this.persist();
    });

    this.handle<ChatSendIntent>(C2S.ChatSend, (client, viewer, p) => {
      const ch = this.channels.get(String(p.channelId));
      if (!ch) return;
      if (!canPostChannel(ch, viewer)) {
        client.send(S2C.Error, { code: 'forbidden', message: 'no_post_permission' });
        return;
      }
      const body = String(p.body ?? '').trim().slice(0, 2000);
      if (!body) return;
      const msg: ChatMessage = {
        id: newId('msg'),
        channelId: ch.id,
        senderId: viewer.memberId,
        senderName: this.aliasOf(viewer.memberId),
        senderAvatar: this.avatarOf(viewer.memberId),
        kind: 'chat',
        body,
        createdAt: Date.now(),
      };
      this.pushMessage(msg);
      this.sendToEligible((v) => canViewChannel(ch, v), S2C.ChatMessage, { message: msg });
      this.persist();
    });

    this.handle<ChannelCreateIntent>(C2S.ChannelCreate, (_c, viewer, p) => {
      const isGm = viewer.role === 'gm';
      let order = 0;
      for (const c of this.channels.values()) order = Math.max(order, c.order + 1);
      const ch: Channel = {
        id: newId('ch'),
        name: String(p.name ?? '').trim().slice(0, 30) || 'channel',
        kind: CHANNEL_KINDS.includes(p.kind) ? p.kind : 'talk',
        // 채널 권한 설정은 GM 전용 (기획서 §5.5); 플레이어 생성 채널은 전체 공개
        viewerIds: isGm && Array.isArray(p.viewerIds) ? p.viewerIds.map(String) : null,
        posterIds: isGm && Array.isArray(p.posterIds) ? p.posterIds.map(String) : null,
        // 대사 창 출력 여부는 채널 설정 (기능이 켜진 채널의 채팅만 대사 창으로)
        dialogueEnabled: !!p.dialogueEnabled,
        order,
      };
      this.channels.set(ch.id, ch);
      this.messages.set(ch.id, []);
      this.sendToEligible((v) => canViewChannel(ch, v), S2C.ChannelUpsert, { channel: ch, messages: [] });
      this.persist();
    });

    this.handle<ChannelUpdateIntent>(C2S.ChannelUpdate, (_c, viewer, p) => {
      if (viewer.role !== 'gm') return;
      const ch = this.channels.get(String(p.channelId));
      if (!ch) return;
      const before = new Map<Client, boolean>();
      for (const cl of this.clients) {
        const v = this.viewerOfClient(cl);
        before.set(cl, !!v && canViewChannel(ch, v));
      }
      const patch = p.patch ?? {};
      if (typeof patch.name === 'string' && patch.name.trim()) ch.name = patch.name.trim().slice(0, 30);
      if (patch.kind !== undefined && CHANNEL_KINDS.includes(patch.kind)) ch.kind = patch.kind;
      if (patch.viewerIds !== undefined)
        ch.viewerIds = Array.isArray(patch.viewerIds) ? patch.viewerIds.map(String) : null;
      if (patch.posterIds !== undefined)
        ch.posterIds = Array.isArray(patch.posterIds) ? patch.posterIds.map(String) : null;
      if (typeof patch.dialogueEnabled === 'boolean') ch.dialogueEnabled = patch.dialogueEnabled;
      if (patch.order !== undefined && Number.isFinite(Number(patch.order))) ch.order = Number(patch.order);

      for (const cl of this.clients) {
        const v = this.viewerOfClient(cl);
        if (!v) continue;
        const now = canViewChannel(ch, v);
        const was = before.get(cl) ?? false;
        if (now && !was) {
          // 새로 열람 권한을 얻은 클라이언트에는 채널과 과거 메시지를 함께 전달
          const msgs = (this.messages.get(ch.id) ?? []).filter(
            (m) => !m.dice?.secret || v.role === 'gm' || m.dice.requesterId === v.memberId,
          );
          cl.send(S2C.ChannelUpsert, { channel: ch, messages: msgs });
        } else if (now) {
          cl.send(S2C.ChannelUpsert, { channel: ch });
        } else if (was) {
          cl.send(S2C.ChannelRemoved, { channelId: ch.id });
        }
      }
      this.persist();
    });

    this.handle<{ channelId: string }>(C2S.ChannelDelete, (_c, viewer, p) => {
      if (viewer.role !== 'gm') return;
      if (this.channels.size <= 1) return; // 마지막 채널은 삭제 불가
      const ch = this.channels.get(String(p.channelId));
      if (!ch) return;
      const couldView = new Map<Client, boolean>();
      for (const cl of this.clients) {
        const v = this.viewerOfClient(cl);
        couldView.set(cl, !!v && canViewChannel(ch, v));
      }
      this.channels.delete(ch.id);
      this.messages.delete(ch.id);
      for (const cl of this.clients) if (couldView.get(cl)) cl.send(S2C.ChannelRemoved, { channelId: ch.id });
      this.persist();
    });

    this.handle<DiceRollIntent>(C2S.DiceRoll, (client, viewer, p) => {
      const ch = this.channels.get(String(p.channelId));
      if (!ch || !canPostChannel(ch, viewer)) return;
      const parsed = parseDice(String(p.expression ?? ''));
      if (!parsed) {
        client.send(S2C.Error, { code: 'invalid_expression', message: String(p.expression ?? '') });
        return;
      }
      // 비밀 굴림은 GM 전용 (기획서 §5.4)
      const secret = !!p.secret && viewer.role === 'gm';
      // 서버 권위 난수 (기획서 §3.3): CSPRNG로 각 눈금 생성
      const rng = (sides: number) => crypto.randomInt(1, sides + 1);
      const result = buildDiceResult(
        String(p.expression),
        parsed,
        rng,
        viewer.memberId,
        this.aliasOf(viewer.memberId),
        secret,
      );
      const msg: ChatMessage = {
        id: newId('msg'),
        channelId: ch.id,
        senderId: viewer.memberId,
        senderName: result.requesterName,
        senderAvatar: this.avatarOf(viewer.memberId),
        kind: 'dice',
        body: result.expression,
        dice: result,
        createdAt: Date.now(),
      };
      this.pushMessage(msg);
      this.sendToEligible(
        (v) => canViewChannel(ch, v) && (!secret || v.role === 'gm' || v.memberId === viewer.memberId),
        S2C.ChatMessage,
        { message: msg },
      );
      this.persist();
    });

    this.handle<SnapshotSaveIntent>(C2S.SnapshotSave, (_c, viewer, p) => {
      if (viewer.role !== 'gm') return;
      const snap: SnapshotRec = {
        id: newId('snap'),
        name: String(p.name ?? '').trim().slice(0, 50) || `snapshot-${this.snapshots.length + 1}`,
        createdAt: Date.now(),
        // viewMode·cameraCurve 포함: 맵 공유(스냅샷/맵 패키지) 시 뷰 형식·카메라 설정이 함께 전달된다
        state: {
          viewMode: this.meta.viewMode ?? 'top2d',
          cameraCurve: this.cameraCurve ? structuredClone(this.cameraCurve) : null,
          background: this.background,
          objects: structuredClone([...this.objects.values()]),
        },
      };
      this.snapshots.push(snap);
      snapshotStore.saveAll(this.meta.id, this.snapshots);
      this.sendSnapshotList();
    });

    this.handle<{ snapshotId: string }>(C2S.SnapshotRestore, (_c, viewer, p) => {
      if (viewer.role !== 'gm') return;
      const snap = this.snapshots.find((s) => s.id === String(p.snapshotId));
      if (!snap) return;
      this.background = snap.state.background;
      this.cameraCurve = snap.state.cameraCurve ? structuredClone(snap.state.cameraCurve) : null;
      this.objects = new Map(structuredClone(snap.state.objects).map((o) => [o.id, o]));
      // 배치·가시성이 통째로 바뀌므로 전 클라이언트에 필터링된 전체 상태를 재전송
      for (const cl of this.clients) {
        const v = this.viewerOfClient(cl);
        if (v) cl.send(S2C.RoomSync, this.buildSync(v));
      }
      this.persist();
    });

    // 별명·아바타 변경 (본인, 상시 가능)
    this.handle<MemberUpdateProfileIntent>(C2S.MemberUpdateProfile, (_c, viewer, p) => {
      const profile = this.profiles.get(viewer.memberId) ?? {
        alias: this.nicknameOf(viewer.memberId),
        avatarUrl: null,
      };
      if (typeof p.alias === 'string' && p.alias.trim()) profile.alias = p.alias.trim().slice(0, 20);
      if (p.avatarUrl === null) profile.avatarUrl = null;
      else if (typeof p.avatarUrl === 'string') profile.avatarUrl = p.avatarUrl.slice(0, 500);
      this.profiles.set(viewer.memberId, profile);
      const player = this.state.players.get(viewer.memberId);
      if (player) {
        player.alias = profile.alias;
        player.avatarUrl = profile.avatarUrl ?? '';
      }
      this.persist();
    });

    // 줌 연동 카메라 각도 구간표 설정 (GM 전용, 룸 전체 적용)
    this.handle<CameraSetCurveIntent>(C2S.CameraSetCurve, (_c, viewer, p) => {
      if (viewer.role !== 'gm') return;
      this.cameraCurve = p.points === null ? null : sanitizeCameraCurve(p.points);
      this.broadcast(S2C.CameraCurve, { points: this.cameraCurve });
      this.persist();
    });

    this.handle<{ snapshotId: string }>(C2S.SnapshotDelete, (_c, viewer, p) => {
      if (viewer.role !== 'gm') return;
      const idx = this.snapshots.findIndex((s) => s.id === String(p.snapshotId));
      if (idx === -1) return;
      this.snapshots.splice(idx, 1);
      snapshotStore.saveAll(this.meta.id, this.snapshots);
      this.sendSnapshotList();
    });
  }

  private registerSyncRequest() {
    // 클라이언트가 핸들러 등록을 마친 뒤 명시적으로 전체 상태를 요청 (onJoin 직후 수신 경쟁 방지)
    this.handle<Record<string, never>>(C2S.SyncRequest, (client, viewer) => {
      client.send(S2C.RoomSync, this.buildSync(viewer));
    });
  }

  private sendSnapshotList() {
    this.sendToEligible((v) => v.role === 'gm', S2C.SnapshotList, {
      snapshots: this.snapshots.map(({ id, name, createdAt }) => ({ id, name, createdAt })),
    });
  }
}
