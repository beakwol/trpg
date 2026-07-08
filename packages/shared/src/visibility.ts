import type { Channel, MapObject, Role } from './types.js';

export interface ViewerCtx {
  memberId: string;
  role: Role;
}

/**
 * 오브젝트 가시성 판정 (기획서 §4.2).
 * 권한 없는 클라이언트에는 데이터 전송 자체를 하지 않기 위해
 * 서버의 모든 브로드캐스트 경로에서 이 함수를 통과시킨다.
 */
export function canSeeObject(obj: MapObject, viewer: ViewerCtx): boolean {
  if (viewer.role === 'gm') return true;
  switch (obj.visibility) {
    case 'public':
      return true;
    case 'private':
      return obj.allowedViewerIds.includes(viewer.memberId);
    case 'gm_only':
    case 'hidden':
      return false;
  }
}

/** 플레이어가 오브젝트를 이동/조작할 수 있는가 */
export function canMoveObject(obj: MapObject, viewer: ViewerCtx): boolean {
  if (viewer.role === 'gm') return true;
  if (!canSeeObject(obj, viewer)) return false;
  if (obj.locked) return false;
  if (obj.ownerId && obj.ownerId !== viewer.memberId) return false;
  return true;
}

/** 채널 열람 권한 (기획서 §4.3) */
export function canViewChannel(ch: Channel, viewer: ViewerCtx): boolean {
  if (viewer.role === 'gm') return true;
  return ch.viewerIds === null || ch.viewerIds.includes(viewer.memberId);
}

/** 채널 발화 권한 */
export function canPostChannel(ch: Channel, viewer: ViewerCtx): boolean {
  if (viewer.role === 'gm') return true;
  if (!canViewChannel(ch, viewer)) return false;
  return ch.posterIds === null || ch.posterIds.includes(viewer.memberId);
}
