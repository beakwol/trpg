import { Schema, MapSchema, defineTypes } from '@colyseus/schema';

/**
 * Colyseus 자동 동기화 스키마에는 "모두에게 공개해도 되는" 정보만 담는다.
 * 오브젝트/채널/메시지는 가시성 필터링이 필요하므로 스키마가 아닌
 * 서버 내부 상태 + 수신자별 필터링 메시지(S2C)로 동기화한다. (기획서 §3.3, §4.2)
 */
export class PlayerState extends Schema {
  declare memberId: string;
  declare nickname: string;
  /** 닉네임과 별개로 본인이 상시 변경 가능한 별명 */
  declare alias: string;
  /** 아바타 이미지 URL ('' = 미설정) — 공개 정보 */
  declare avatarUrl: string;
  declare role: string;
  declare connected: boolean;

  constructor(memberId = '', nickname = '', role = 'player', alias = '', avatarUrl = '') {
    super();
    this.memberId = memberId;
    this.nickname = nickname;
    this.alias = alias || nickname;
    this.avatarUrl = avatarUrl;
    this.role = role;
    this.connected = true;
  }
}
defineTypes(PlayerState, {
  memberId: 'string',
  nickname: 'string',
  alias: 'string',
  avatarUrl: 'string',
  role: 'string',
  connected: 'boolean',
});

export class TrpgRoomState extends Schema {
  declare roomName: string;
  declare players: MapSchema<PlayerState>;

  constructor() {
    super();
    this.roomName = '';
    this.players = new MapSchema<PlayerState>();
  }
}
defineTypes(TrpgRoomState, {
  roomName: 'string',
  players: { map: PlayerState },
});
