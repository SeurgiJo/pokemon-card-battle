// 대결 중에 나오는 문구. 마음대로 바꾸거나 더 추가해도 됩니다.

// 받침에 따라 이/가, 을/를, 은/는을 골라 붙입니다.
export function josa(word, pair) {
  const [withFinal, without] = pair.split('/');
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const hangul = code >= 0 && code < 11172;
  return word + (hangul && code % 28 > 0 ? withFinal : without);
}

const pickLine = (list, n) => list[n % list.length];

const GO = [
  (n) => `가라! ${n}!`,
  (n) => `너로 정했다! ${n}!`,
  (n) => `나와라! ${n}!`,
  (n) => `부탁한다! ${n}!`,
  (n) => `믿는다! ${n}!`,
];
const HIT = [
  (n) => `${n}의 공격!`,
  (n) => `${n}, 돌진!`,
  (n) => `지금이다, ${n}!`,
  (n) => `${n}, 힘껏 날려 버려!`,
];
const BIG = [
  (n) => `${n}의 엄청난 한 방!`,
  (n) => `${n}, 전력을 다해!`,
];
const DOWN = [
  (n) => `${josa(n, '이/가')} 쓰러졌다!`,
  (n) => `${n}, 더는 싸울 수 없다!`,
  (n) => `으악! ${josa(n, '이/가')} 나가떨어졌다!`,
];

// 첫 카드는 언제나 "가라! 리자몽!"으로 시작합니다.
export const goLine = (name, count) => pickLine(GO, count)(name);
export const hitLine = (name, big, seq) => pickLine(big ? BIG : HIT, seq)(name);
export const downLine = (name, seq) => pickLine(DOWN, seq)(name);
export const bothDownLine = () => '동시에 쓰러졌다! 무승부 한 판!';
export const lastCardLine = (name) => `마지막 카드다! ${name}, 부탁해!`;
