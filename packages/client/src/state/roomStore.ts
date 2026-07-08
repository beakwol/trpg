import { create } from 'zustand';
import { Client, type Room } from 'colyseus.js';
import {
  C2S,
  S2C,
  type CameraCurvePoint,
  type Channel,
  type ChatMessage,
  type MapObject,
  type MemberInfo,
  type RoomSyncPayload,
  type SnapshotMeta,
  type ViewMode,
} from '@trpg/shared';
import { SERVER_URL } from '../api';

type ConnectionState = 'idle' | 'connecting' | 'connected' | 'lost';

/**
 * GM 작업 모드 (GM 개인 화면 상태, 플레이어에게 영향 없음):
 * - builder: 맵 제작 — 오브젝트 생성 도구·전체 인스펙터·카메라 편집기 노출
 * - keeper: 진행 — 제작 도구를 숨기고 가시성 공개/스냅샷 복구 등 진행 도구만
 */
export type GmMode = 'builder' | 'keeper';

interface RoomStore {
  connection: ConnectionState;
  room: Room | null;
  you: MemberInfo | null;
  roomName: string;
  roomCode: string;
  /** 룸 생성 시 고정된 맵 뷰 형식 */
  viewMode: ViewMode;
  /** 줌 연동 카메라 각도 구간표 (룸 전체, GM 설정) */
  cameraCurve: CameraCurvePoint[] | null;
  /** 대사 창에 표시 중인 메시지 (dialogueEnabled 채널의 채팅) */
  dialogue: ChatMessage | null;
  players: MemberInfo[];
  background: string | null;
  objects: Record<string, MapObject>;
  channels: Channel[];
  messages: Record<string, ChatMessage[]>;
  snapshots: SnapshotMeta[];
  activeChannelId: string | null;
  unread: Record<string, number>;
  selectedObjectId: string | null;
  lastError: string | null;
  /** GM 작업 모드 — 수시 전환 가능, localStorage 유지 (initial 리셋 대상 아님) */
  gmMode: GmMode;

  connect: (code: string, token: string, nickname: string) => Promise<void>;
  setGmMode: (mode: GmMode) => void;
  disconnect: () => void;
  send: (type: string, payload: unknown) => void;
  setActiveChannel: (id: string) => void;
  selectObject: (id: string | null) => void;
  moveObjectLocal: (id: string, x: number, y: number) => void;
  clearError: () => void;
  clearDialogue: () => void;
}

const initial = {
  connection: 'idle' as ConnectionState,
  room: null,
  you: null,
  roomName: '',
  roomCode: '',
  viewMode: 'top2d' as ViewMode,
  cameraCurve: null as CameraCurvePoint[] | null,
  dialogue: null as ChatMessage | null,
  players: [],
  background: null,
  objects: {},
  channels: [],
  messages: {},
  snapshots: [],
  activeChannelId: null,
  unread: {},
  selectedObjectId: null,
  lastError: null,
};

export const useRoomStore = create<RoomStore>((set, get) => ({
  ...initial,
  gmMode: (localStorage.getItem('trpg.gmMode') === 'keeper' ? 'keeper' : 'builder') as GmMode,

  setGmMode(mode) {
    localStorage.setItem('trpg.gmMode', mode);
    set({ gmMode: mode });
  },

  async connect(code, token, nickname) {
    if (get().connection === 'connecting' || get().connection === 'connected') return;
    set({ ...initial, connection: 'connecting', roomCode: code });

    const client = new Client(SERVER_URL);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const room = await client.joinOrCreate<any>('trpg', { code, token, nickname });

    room.onMessage(S2C.RoomSync, (p: RoomSyncPayload) => {
      set((s) => ({
        connection: 'connected',
        you: p.you,
        roomName: p.roomName,
        viewMode: p.viewMode ?? 'top2d',
        cameraCurve: p.cameraCurve ?? null,
        background: p.background,
        objects: Object.fromEntries(p.objects.map((o) => [o.id, o])),
        channels: p.channels,
        messages: p.messages,
        snapshots: p.snapshots,
        activeChannelId:
          s.activeChannelId && p.channels.some((c) => c.id === s.activeChannelId)
            ? s.activeChannelId
            : (p.channels[0]?.id ?? null),
      }));
    });

    room.onMessage(S2C.ObjectUpsert, (p: { object: MapObject }) =>
      set((s) => ({ objects: { ...s.objects, [p.object.id]: p.object } })),
    );

    room.onMessage(S2C.ObjectRemoved, (p: { objectId: string }) =>
      set((s) => {
        const objects = { ...s.objects };
        delete objects[p.objectId];
        return {
          objects,
          selectedObjectId: s.selectedObjectId === p.objectId ? null : s.selectedObjectId,
        };
      }),
    );

    room.onMessage(S2C.MapBackground, (p: { background: string | null }) => set({ background: p.background }));

    room.onMessage(S2C.ChatMessage, (p: { message: ChatMessage }) =>
      set((s) => {
        const m = p.message;
        const list = [...(s.messages[m.channelId] ?? []), m];
        const unread = { ...s.unread };
        if (s.activeChannelId !== m.channelId) unread[m.channelId] = (unread[m.channelId] ?? 0) + 1;
        // 대사 창: 기능이 켜진 채널의 일반 채팅만 화면 중앙 하단에 출력
        const channel = s.channels.find((c) => c.id === m.channelId);
        const dialogue = m.kind === 'chat' && channel?.dialogueEnabled ? m : s.dialogue;
        return { messages: { ...s.messages, [m.channelId]: list }, unread, dialogue };
      }),
    );

    room.onMessage(S2C.CameraCurve, (p: { points: CameraCurvePoint[] | null }) =>
      set({ cameraCurve: p.points ?? null }),
    );

    room.onMessage(S2C.ChannelUpsert, (p: { channel: Channel; messages?: ChatMessage[] }) =>
      set((s) => {
        const channels = [...s.channels.filter((c) => c.id !== p.channel.id), p.channel].sort(
          (a, b) => a.order - b.order,
        );
        return {
          channels,
          messages: p.messages ? { ...s.messages, [p.channel.id]: p.messages } : s.messages,
          activeChannelId: s.activeChannelId ?? p.channel.id,
        };
      }),
    );

    room.onMessage(S2C.ChannelRemoved, (p: { channelId: string }) =>
      set((s) => {
        const channels = s.channels.filter((c) => c.id !== p.channelId);
        const messages = { ...s.messages };
        delete messages[p.channelId];
        return {
          channels,
          messages,
          activeChannelId: s.activeChannelId === p.channelId ? (channels[0]?.id ?? null) : s.activeChannelId,
        };
      }),
    );

    room.onMessage(S2C.SnapshotList, (p: { snapshots: SnapshotMeta[] }) => set({ snapshots: p.snapshots }));

    room.onMessage(S2C.Error, (p: { code: string }) => set({ lastError: p.code }));

    room.onStateChange((state) => {
      const json = state.toJSON() as { players?: Record<string, MemberInfo> };
      const players = Object.values(json.players ?? {});
      players.sort(
        (a, b) => (a.role === 'gm' ? -1 : 1) - (b.role === 'gm' ? -1 : 1) || a.nickname.localeCompare(b.nickname),
      );
      set({ players });
    });

    room.onLeave(() => {
      if (get().room === room) set({ connection: 'lost', room: null });
    });

    set({ room });
    // 핸들러 등록 완료 후 전체 상태 요청 (수신 경쟁 방지)
    room.send(C2S.SyncRequest, {});
  },

  disconnect() {
    const room = get().room;
    set({ ...initial });
    room?.leave(true).catch(() => {});
  },

  send(type, payload) {
    get().room?.send(type, payload);
  },

  setActiveChannel(id) {
    set((s) => ({ activeChannelId: id, unread: { ...s.unread, [id]: 0 } }));
  },

  selectObject(id) {
    set({ selectedObjectId: id });
  },

  moveObjectLocal(id, x, y) {
    set((s) => {
      const obj = s.objects[id];
      if (!obj) return s;
      return { objects: { ...s.objects, [id]: { ...obj, x, y } } };
    });
  },

  clearError() {
    set({ lastError: null });
  },

  clearDialogue() {
    set({ dialogue: null });
  },
}));
