import { test } from 'node:test';
import assert from 'node:assert/strict';
import { angleForZoom, sanitizeCameraCurve, DEFAULT_CAMERA_ANGLE } from '../src/camera.js';

test('커브 미설정 시 기본 45도', () => {
  assert.equal(angleForZoom(null, 50), DEFAULT_CAMERA_ANGLE);
  assert.equal(angleForZoom([], 0), DEFAULT_CAMERA_ANGLE);
});

test('단일 포인트는 상수 각도', () => {
  assert.equal(angleForZoom([{ zoom: 30, angle: 60 }], 0), 60);
  assert.equal(angleForZoom([{ zoom: 30, angle: 60 }], 100), 60);
});

test('양 끝점 값 정확 통과 + 범위 밖 클램프', () => {
  const curve = [
    { zoom: 0, angle: 60 },
    { zoom: 100, angle: 20 },
  ];
  assert.equal(angleForZoom(curve, 0), 60);
  assert.equal(angleForZoom(curve, 100), 20);
  assert.equal(angleForZoom(curve, -10), 60);
  assert.equal(angleForZoom(curve, 150), 20);
});

test('중간 키프레임 정확 통과 (구간 세분)', () => {
  const curve = [
    { zoom: 0, angle: 60 },
    { zoom: 40, angle: 50 },
    { zoom: 100, angle: 15 },
  ];
  assert.equal(Math.round(angleForZoom(curve, 40)), 50);
});

test('단조 감소 커브는 중간에서 오버슈트 없이 감소', () => {
  const curve = [
    { zoom: 0, angle: 60 },
    { zoom: 50, angle: 40 },
    { zoom: 100, angle: 20 },
  ];
  let prev = angleForZoom(curve, 0);
  for (let z = 5; z <= 100; z += 5) {
    const a = angleForZoom(curve, z);
    assert.ok(a <= prev + 1e-9, `z=${z}에서 증가함`);
    assert.ok(a >= 20 - 1e-9 && a <= 60 + 1e-9, '범위 이탈');
    prev = a;
  }
});

test('점진적 변화: 인접 확대율의 각도 차이가 급격하지 않다', () => {
  const curve = [
    { zoom: 0, angle: 70 },
    { zoom: 100, angle: 10 },
  ];
  for (let z = 0; z < 100; z += 1) {
    const diff = Math.abs(angleForZoom(curve, z + 1) - angleForZoom(curve, z));
    assert.ok(diff < 2, `z=${z}에서 급변(${diff})`);
  }
});

test('sanitize: 클램프/정렬/중복제거/비정상 입력', () => {
  assert.equal(sanitizeCameraCurve('x'), null);
  assert.equal(sanitizeCameraCurve([]), null);
  assert.equal(sanitizeCameraCurve([{ zoom: NaN, angle: 1 }]), null);
  const out = sanitizeCameraCurve([
    { zoom: 120, angle: 200 },
    { zoom: -5, angle: 0 },
    { zoom: 50, angle: 30 },
    { zoom: 50, angle: 35 },
  ]);
  assert.ok(out);
  assert.deepEqual(
    out.map((p) => p.zoom),
    [0, 50, 100],
  );
  assert.equal(out[0].angle, 5); // MIN 클램프
  assert.equal(out[2].angle, 85); // MAX 클램프
  assert.equal(out[1].angle, 35); // 중복 확대율은 마지막 값
});
