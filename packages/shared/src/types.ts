/** 오브젝트 가시성 (기획서 §4.2) */
export type Visibility = 'public' | 'private' | 'gm_only' | 'hidden';

/** 룸 내 역할 (기획서 §4.1) */
export type Role = 'gm' | 'player';

/** 채널 유형 메타 태그 (기획서 §5.5) */
export type ChannelKind = 'info' | 'talk' | 'command';

/**
 * 맵 뷰 형식. GM이 룸 생성 시 결정하며 이후 변경 불가.
 * - top2d: 기존 2D 탑뷰(평면 배치)
 * - view45: 45도 고정 시점 3D 뷰 — 2D 이미지를 벽처럼 세우거나 GLB 3D 모델 배치 가능
 *   (TODO Phase 2+: 줌 레벨에 따라 카메라 각도가 동적으로 변하는 옵션)
 */
export type ViewMode = 'top2d' | 'view45';

export interface MemberInfo {
  /** 계정 userId 또는 게스트 id — 재접속 간 안정적 식별자 */
  memberId: string;
  nickname: string;
  /** 닉네임과 별개로 본인이 상시 변경 가능한 별명 (기본값: 닉네임) */
  alias?: string;
  /** 아바타 이미지 URL — 채팅/대사 창 표시 및 플레이어블 아바타(맵 토큰)로 사용 */
  avatarUrl?: string | null;
  role: Role;
  connected: boolean;
}

/** 줌 연동 카메라 각도 키프레임: 확대율(0~100%) → 각도(도). GM이 여러 개 설정 가능 */
export interface CameraCurvePoint {
  zoom: number;
  angle: number;
}

export interface MapObject {
  id: string;
  /**
   * token: 색상+라벨 토큰, image: 바닥에 놓는 업로드 이미지,
   * wall: 세워 놓는 2D 이미지(45도 뷰에서 벽), model: GLB/glTF 3D 모델(45도 뷰 전용)
   */
  type: 'token' | 'image' | 'wall' | 'model';
  label: string;
  color: string;
  assetUrl: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  zIndex: number;
  visibility: Visibility;
  /** visibility=private 일 때 열람 허용 memberId 목록 */
  allowedViewerIds: string[];
  /** 소유자(자기 토큰 조작 권한) */
  ownerId: string | null;
  /** true면 GM만 이동 가능 */
  locked: boolean;
}

export interface Channel {
  id: string;
  name: string;
  kind: ChannelKind;
  /** null = 전체 열람 가능, 배열 = 해당 memberId만 (GM은 항상 열람) */
  viewerIds: string[] | null;
  /** null = 열람 가능자 전원 발화 가능, 배열 = 해당 memberId만 (GM은 항상 발화) */
  posterIds: string[] | null;
  /** true면 이 채널의 채팅이 화면 중앙 하단 대사 창으로도 출력된다 */
  dialogueEnabled?: boolean;
  order: number;
}

export interface DiceRollDetail {
  count: number;
  sides: number;
  values: number[];
  isCoin: boolean;
  sign: 1 | -1;
}

export interface DiceResultPayload {
  expression: string;
  rolls: DiceRollDetail[];
  modifier: number;
  total: number;
  secret: boolean;
  requesterId: string;
  requesterName: string;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  senderId: string;
  /** 발화 시점의 별명 */
  senderName: string;
  /** 발화 시점의 아바타 이미지 (채팅/대사 창에 함께 표시) */
  senderAvatar?: string | null;
  kind: 'chat' | 'dice' | 'system';
  body: string;
  dice?: DiceResultPayload;
  createdAt: number;
}

export interface SnapshotMeta {
  id: string;
  name: string;
  createdAt: number;
}

/**
 * 스냅샷에 직렬화되는 룸 무대 상태 (기획서 §5.6).
 * viewMode를 포함해 맵 공유(스냅샷·맵 패키지 내보내기) 시 뷰 형식이 함께 전달된다.
 */
export interface StageState {
  viewMode?: ViewMode;
  /** 줌 연동 카메라 각도 구간표 — 맵 공유 시 함께 전달 */
  cameraCurve?: CameraCurvePoint[] | null;
  background: string | null;
  objects: MapObject[];
}

export interface RoomMeta {
  id: string;
  code: string;
  name: string;
  gmMemberId: string;
  viewMode: ViewMode;
}
