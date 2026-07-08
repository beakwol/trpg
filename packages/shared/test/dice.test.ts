import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDice, rollParsed, extractRollCommand } from '../src/dice.js';

test('2d6+3 파싱', () => {
  const p = parseDice('2d6+3');
  assert.ok(p);
  assert.equal(p.terms.length, 1);
  assert.deepEqual(p.terms[0], { sign: 1, count: 2, sides: 6, isCoin: false });
  assert.equal(p.modifier, 3);
  assert.equal(p.normalized, '2d6+3');
});

test('1d100, d20, 대소문자/공백 허용', () => {
  assert.ok(parseDice('1d100'));
  const p = parseDice(' D20 ');
  assert.ok(p);
  assert.equal(p.terms[0].sides, 20);
});

test('coin(2면) 지원', () => {
  const p = parseDice('coin');
  assert.ok(p);
  assert.equal(p.terms[0].sides, 2);
  assert.equal(p.terms[0].isCoin, true);
});

test('복합식 2d10+1d6-2', () => {
  const p = parseDice('2d10+1d6-2');
  assert.ok(p);
  assert.equal(p.terms.length, 2);
  assert.equal(p.modifier, -2);
});

test('잘못된 식은 null', () => {
  assert.equal(parseDice(''), null);
  assert.equal(parseDice('abc'), null);
  assert.equal(parseDice('5'), null); // 주사위 없는 상수만은 불가
  assert.equal(parseDice('0d6'), null);
  assert.equal(parseDice('d1'), null);
  assert.equal(parseDice('999d6'), null);
  assert.equal(parseDice('2d6++3'), null);
});

test('rollParsed 는 rng 결과를 합산한다', () => {
  const p = parseDice('2d6+3');
  assert.ok(p);
  const { rolls, total } = rollParsed(p, () => 4);
  assert.deepEqual(rolls[0].values, [4, 4]);
  assert.equal(total, 11);
});

test('rng 범위 준수 (1..sides)', () => {
  const p = parseDice('100d6');
  assert.ok(p);
  const { rolls } = rollParsed(p, (s) => 1 + Math.floor(Math.random() * s));
  for (const v of rolls[0].values) assert.ok(v >= 1 && v <= 6);
});

test('/r, /roll 명령 추출', () => {
  assert.equal(extractRollCommand('/r 2d6+3'), '2d6+3');
  assert.equal(extractRollCommand('/roll d20'), 'd20');
  assert.equal(extractRollCommand('안녕하세요'), null);
});
