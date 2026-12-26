// Battle lines. Feel free to change them or add more.

const pickLine = (list, n) => list[n % list.length];

const GO = [
  (n) => `Go! ${n}!`,
  (n) => `${n}, I choose you!`,
  (n) => `Come on out, ${n}!`,
  (n) => `You're up, ${n}!`,
  (n) => `I'm counting on you, ${n}!`,
];
const HIT = [
  (n) => `${n} attacks!`,
  (n) => `${n} charges in!`,
  (n) => `Now, ${n}!`,
  (n) => `${n}, let it rip!`,
];
const BIG = [
  (n) => `A massive hit from ${n}!`,
  (n) => `${n} goes all out!`,
];
const DOWN = [
  (n) => `${n} fainted!`,
  (n) => `${n} can't battle anymore!`,
  (n) => `Oh no! ${n} is down!`,
];

// The first card always starts with "Go! Charizard!".
export const goLine = (name, count) => pickLine(GO, count)(name);
export const hitLine = (name, big, seq) => pickLine(big ? BIG : HIT, seq)(name);
export const downLine = (name, seq) => pickLine(DOWN, seq)(name);
export const bothDownLine = () => 'Double knockout!';
export const lastCardLine = (name) => `Last card! Go, ${name}!`;
