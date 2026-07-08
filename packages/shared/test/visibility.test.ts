import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canSeeObject, canMoveObject, canViewChannel, canPostChannel } from '../src/visibility.js';
import type { Channel, MapObject } from '../src/types.js';

const baseObj: MapObject = {
  id: 'obj_1',
  type: 'token',
  label: '단서',
  color: '#ff0000',
  assetUrl: null,
  x: 0,
  y: 0,
  w: 64,
  h: 64,
  rotation: 0,
  zIndex: 0,
  visibility: 'public',
  allowedViewerIds: [],
  ownerId: null,
  locked: false,
};

const gm = { memberId: 'm_gm', role: 'gm' as const };
const plA = { memberId: 'm_a', role: 'player' as const };
const plB = { memberId: 'm_b', role: 'player' as const };

test('public 오브젝트는 모두에게 보인다', () => {
  assert.ok(canSeeObject(baseObj, gm));
  assert.ok(canSeeObject(baseObj, plA));
});

test('private 오브젝트는 지정 플레이어와 GM에게만 보인다', () => {
  const obj = { ...baseObj, visibility: 'private' as const, allowedViewerIds: ['m_a'] };
  assert.ok(canSeeObject(obj, gm));
  assert.ok(canSeeObject(obj, plA));
  assert.ok(!canSeeObject(obj, plB));
});

test('gm_only / hidden 은 GM에게만 보인다', () => {
  for (const v of ['gm_only', 'hidden'] as const) {
    const obj = { ...baseObj, visibility: v };
    assert.ok(canSeeObject(obj, gm));
    assert.ok(!canSeeObject(obj, plA));
  }
});

test('잠긴 오브젝트는 플레이어가 이동 불가, GM은 가능', () => {
  const obj = { ...baseObj, locked: true };
  assert.ok(canMoveObject(obj, gm));
  assert.ok(!canMoveObject(obj, plA));
});

test('소유자가 있는 오브젝트는 소유자만 이동', () => {
  const obj = { ...baseObj, ownerId: 'm_a' };
  assert.ok(canMoveObject(obj, plA));
  assert.ok(!canMoveObject(obj, plB));
});

const baseCh: Channel = {
  id: 'ch_1',
  name: '메인',
  kind: 'talk',
  viewerIds: null,
  posterIds: null,
  order: 0,
};

test('viewerIds=null 채널은 전체 열람', () => {
  assert.ok(canViewChannel(baseCh, plA));
});

test('제한 채널은 지정 멤버와 GM만 열람', () => {
  const ch = { ...baseCh, viewerIds: ['m_a'] };
  assert.ok(canViewChannel(ch, gm));
  assert.ok(canViewChannel(ch, plA));
  assert.ok(!canViewChannel(ch, plB));
});

test('발화 권한은 열람 권한을 전제한다', () => {
  const ch = { ...baseCh, viewerIds: ['m_a'], posterIds: null };
  assert.ok(canPostChannel(ch, plA));
  assert.ok(!canPostChannel(ch, plB));
  const chPost = { ...baseCh, posterIds: ['m_b'] };
  assert.ok(!canPostChannel(chPost, plA));
  assert.ok(canPostChannel(chPost, plB));
});
