/**
 * 파일 기반 영속 저장소.
 * 기획서 §3.1은 PostgreSQL을 목표로 하나, MVP는 동일 인터페이스의
 * JSON 파일 구현을 사용한다. (교체 지점: 이 모듈만 PG 구현으로 대체)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  CameraCurvePoint,
  Channel,
  ChatMessage,
  MapObject,
  SnapshotMeta,
  StageState,
  ViewMode,
} from '@trpg/shared';
import { DATA_DIR } from './config.js';

export interface UserRec {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string; // "<salt>:<scrypt-hex>"
  createdAt: number;
}

export interface RoomRec {
  id: string;
  code: string;
  name: string;
  gmMemberId: string;
  /** GM이 룸 생성 시 고정하는 맵 뷰 형식 (기존 레코드는 필드 없음 → top2d) */
  viewMode?: ViewMode;
  createdAt: number;
}

export interface MemberProfileRec {
  alias: string;
  avatarUrl: string | null;
}

export interface RoomStateRec {
  background: string | null;
  objects: MapObject[];
  channels: Channel[];
  messages: Record<string, ChatMessage[]>;
  /** memberId → 별명/아바타 (재접속·서버 재시작 간 유지) */
  profiles?: Record<string, MemberProfileRec>;
  /** 줌 연동 카메라 각도 구간표 (룸 전체 적용) */
  cameraCurve?: CameraCurvePoint[] | null;
}

export interface SnapshotRec extends SnapshotMeta {
  state: StageState;
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

const writeTimers = new Map<string, NodeJS.Timeout>();

function writeJsonDebounced(file: string, data: unknown, delayMs = 500) {
  const prev = writeTimers.get(file);
  if (prev) clearTimeout(prev);
  writeTimers.set(
    file,
    setTimeout(() => {
      writeTimers.delete(file);
      fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    }, delayMs),
  );
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

/* ── users ── */

const usersFile = path.join(DATA_DIR, 'users.json');
const users: UserRec[] = readJson(usersFile, []);

export const userStore = {
  findByEmail: (email: string) => users.find((u) => u.email === email.toLowerCase()),
  findById: (id: string) => users.find((u) => u.id === id),
  create(email: string, displayName: string, passwordHash: string): UserRec {
    const rec: UserRec = {
      id: newId('u'),
      email: email.toLowerCase(),
      displayName,
      passwordHash,
      createdAt: Date.now(),
    };
    users.push(rec);
    writeJsonDebounced(usersFile, users);
    return rec;
  },
};

/* ── rooms ── */

const roomsFile = path.join(DATA_DIR, 'rooms.json');
const rooms: RoomRec[] = readJson(roomsFile, []);

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateCode(): string {
  let code: string;
  do {
    code = Array.from({ length: 6 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
  } while (rooms.some((r) => r.code === code));
  return code;
}

export const roomStore = {
  findByCode: (code: string) => rooms.find((r) => r.code === code.toUpperCase()),
  findById: (id: string) => rooms.find((r) => r.id === id),
  listByGm: (gmMemberId: string) => rooms.filter((r) => r.gmMemberId === gmMemberId),
  create(name: string, gmMemberId: string, viewMode: ViewMode = 'top2d'): RoomRec {
    const rec: RoomRec = {
      id: newId('r'),
      code: generateCode(),
      name,
      gmMemberId,
      viewMode,
      createdAt: Date.now(),
    };
    rooms.push(rec);
    writeJsonDebounced(roomsFile, rooms);
    return rec;
  },
};

/* ── room live state (재접속/서버 재시작 복원용) ── */

function stateFile(roomId: string) {
  return path.join(DATA_DIR, 'state', `${roomId}.json`);
}

export const roomStateStore = {
  load: (roomId: string) => readJson<RoomStateRec | null>(stateFile(roomId), null),
  save: (roomId: string, state: RoomStateRec, immediate = false) => {
    if (immediate) fs.writeFileSync(stateFile(roomId), JSON.stringify(state, null, 2), 'utf8');
    else writeJsonDebounced(stateFile(roomId), state);
  },
};

/* ── snapshots (기획서 §5.6) ── */

function snapshotFile(roomId: string) {
  return path.join(DATA_DIR, 'snapshots', `${roomId}.json`);
}

export const snapshotStore = {
  list: (roomId: string) => readJson<SnapshotRec[]>(snapshotFile(roomId), []),
  saveAll: (roomId: string, snaps: SnapshotRec[]) => writeJsonDebounced(snapshotFile(roomId), snaps),
};
