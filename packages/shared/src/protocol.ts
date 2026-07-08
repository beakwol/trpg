import type {
  CameraCurvePoint,
  Channel,
  ChatMessage,
  DiceResultPayload,
  MapObject,
  MemberInfo,
  SnapshotMeta,
  ViewMode,
  Visibility,
} from './types.js';

/* ── 클라이언트 → 서버 (intent, 기획서 §10) ── */

export const C2S = {
  ObjectCreate: 'object.create',
  ObjectMove: 'object.move',
  ObjectUpdate: 'object.update',
  ObjectSetVisibility: 'object.setVisibility',
  ObjectDelete: 'object.delete',
  MapSetBackground: 'map.setBackground',
  ChatSend: 'chat.send',
  ChannelCreate: 'channel.create',
  ChannelUpdate: 'channel.update',
  ChannelDelete: 'channel.delete',
  DiceRoll: 'dice.roll',
  SnapshotSave: 'snapshot.save',
  SnapshotRestore: 'snapshot.restore',
  SnapshotDelete: 'snapshot.delete',
  SyncRequest: 'sync.request',
  MemberUpdateProfile: 'member.updateProfile',
  CameraSetCurve: 'camera.setCurve',
} as const;

/** 별명·아바타 변경 (본인, 상시 가능) */
export interface MemberUpdateProfileIntent {
  alias?: string;
  avatarUrl?: string | null;
}

/** 줌 연동 카메라 각도 구간표 설정 (GM 전용, null = 45도 고정) */
export interface CameraSetCurveIntent {
  points: CameraCurvePoint[] | null;
}

export interface ObjectCreateIntent {
  type: 'token' | 'image' | 'wall' | 'model';
  label: string;
  color?: string;
  assetUrl?: string | null;
  x: number;
  y: number;
  w?: number;
  h?: number;
  visibility?: Visibility;
  allowedViewerIds?: string[];
  ownerId?: string | null;
}

export interface ObjectMoveIntent {
  objectId: string;
  x: number;
  y: number;
}

export interface ObjectUpdateIntent {
  objectId: string;
  patch: Partial<Pick<MapObject, 'label' | 'color' | 'w' | 'h' | 'rotation' | 'zIndex' | 'locked' | 'ownerId'>>;
}

export interface ObjectSetVisibilityIntent {
  objectId: string;
  visibility: Visibility;
  allowedViewerIds?: string[];
}

export interface ChatSendIntent {
  channelId: string;
  body: string;
}

export interface ChannelCreateIntent {
  name: string;
  kind: Channel['kind'];
  viewerIds?: string[] | null;
  posterIds?: string[] | null;
  dialogueEnabled?: boolean;
}

export interface ChannelUpdateIntent {
  channelId: string;
  patch: Partial<Pick<Channel, 'name' | 'kind' | 'viewerIds' | 'posterIds' | 'order' | 'dialogueEnabled'>>;
}

export interface DiceRollIntent {
  expression: string;
  channelId: string;
  secret: boolean;
}

export interface SnapshotSaveIntent {
  name: string;
}

/* ── 서버 → 클라이언트 (가시성 필터링 후 전송) ── */

export const S2C = {
  RoomSync: 'room.sync',
  ObjectUpsert: 'object.upsert',
  ObjectRemoved: 'object.removed',
  MapBackground: 'map.background',
  ChannelUpsert: 'channel.upsert',
  ChannelRemoved: 'channel.removed',
  ChatMessage: 'chat.message',
  DiceResult: 'dice.result',
  SnapshotList: 'snapshot.list',
  CameraCurve: 'camera.curve',
  Error: 'error',
} as const;

/** 입장/재접속/스냅샷 복구 시 수신자 권한에 맞게 필터링된 전체 상태 */
export interface RoomSyncPayload {
  you: MemberInfo;
  roomName: string;
  /** 룸 생성 시 GM이 고정한 맵 뷰 형식 */
  viewMode: ViewMode;
  /** 줌 연동 카메라 각도 구간표 (룸 전체 적용, null = 45도 고정) */
  cameraCurve: CameraCurvePoint[] | null;
  background: string | null;
  objects: MapObject[];
  channels: Channel[];
  /** channelId → 최근 메시지 */
  messages: Record<string, ChatMessage[]>;
  snapshots: SnapshotMeta[];
}

export interface ErrorPayload {
  code: string;
  message: string;
}

export type { Channel, ChatMessage, DiceResultPayload, MapObject, MemberInfo, SnapshotMeta };
