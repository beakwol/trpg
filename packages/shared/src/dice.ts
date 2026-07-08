import type { DiceRollDetail, DiceResultPayload } from './types.js';

export const MAX_DICE_COUNT = 100;
export const MAX_DICE_SIDES = 1000;

export interface DiceTerm {
  sign: 1 | -1;
  count: number;
  sides: number;
  isCoin: boolean;
}

export interface ParsedDice {
  terms: DiceTerm[];
  modifier: number;
  normalized: string;
}

/**
 * `NdX` 다이스 표기 파서 (기획서 §5.4).
 * 지원: `2d6+3`, `1d100`, `d20`, `coin`, `2d10+1d6-2` 등.
 * 유효하지 않으면 null.
 */
export function parseDice(input: string): ParsedDice | null {
  const src = input.trim().toLowerCase().replace(/\s+/g, '');
  if (!src) return null;

  const tokenRe = /([+-]?)(?:(\d*)d(\d+)|(coin)|(\d+))/gy;
  const terms: DiceTerm[] = [];
  let modifier = 0;
  let pos = 0;

  while (pos < src.length) {
    tokenRe.lastIndex = pos;
    const m = tokenRe.exec(src);
    if (!m || m.index !== pos) return null;
    const sign: 1 | -1 = m[1] === '-' ? -1 : 1;
    if (pos > 0 && m[1] === '') return null; // 두 번째 항부터는 +/- 필수

    if (m[3] !== undefined) {
      const count = m[2] === '' || m[2] === undefined ? 1 : parseInt(m[2], 10);
      const sides = parseInt(m[3], 10);
      if (count < 1 || count > MAX_DICE_COUNT) return null;
      if (sides < 2 || sides > MAX_DICE_SIDES) return null;
      terms.push({ sign, count, sides, isCoin: false });
    } else if (m[4] !== undefined) {
      terms.push({ sign, count: 1, sides: 2, isCoin: true });
    } else {
      modifier += sign * parseInt(m[5], 10);
    }
    pos = tokenRe.lastIndex;
  }

  if (terms.length === 0) return null; // 최소 1개의 주사위/동전 필요

  const normalized =
    terms
      .map((t, i) => {
        const body = t.isCoin ? 'coin' : `${t.count}d${t.sides}`;
        if (i === 0) return (t.sign === -1 ? '-' : '') + body;
        return (t.sign === -1 ? '-' : '+') + body;
      })
      .join('') + (modifier !== 0 ? (modifier > 0 ? `+${modifier}` : `${modifier}`) : '');

  return { terms, modifier, normalized };
}

/** rng(sides) => 1..sides 정수. 서버에서는 crypto 기반 rng를 주입한다(서버 권위 난수). */
export function rollParsed(
  parsed: ParsedDice,
  rng: (sides: number) => number,
): { rolls: DiceRollDetail[]; total: number } {
  const rolls: DiceRollDetail[] = [];
  let total = parsed.modifier;
  for (const term of parsed.terms) {
    const values: number[] = [];
    for (let i = 0; i < term.count; i++) values.push(rng(term.sides));
    total += term.sign * values.reduce((a, b) => a + b, 0);
    rolls.push({ count: term.count, sides: term.sides, values, isCoin: term.isCoin, sign: term.sign });
  }
  return { rolls, total };
}

/** 채팅 입력에서 다이스 명령 추출: `/r 2d6+3`, `/roll d20` */
export function extractRollCommand(text: string): string | null {
  const m = text.trim().match(/^\/(?:r|roll)\s+(.+)$/i);
  return m ? m[1] : null;
}

export function buildDiceResult(
  expression: string,
  parsed: ParsedDice,
  rng: (sides: number) => number,
  requesterId: string,
  requesterName: string,
  secret: boolean,
): DiceResultPayload {
  const { rolls, total } = rollParsed(parsed, rng);
  return {
    expression: parsed.normalized,
    rolls,
    modifier: parsed.modifier,
    total,
    secret,
    requesterId,
    requesterName,
  };
}
