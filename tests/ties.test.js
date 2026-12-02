'use strict';
// Симуляция ничьих: насколько вероятно, что команды закончат игру с одинаковым счётом.
// Правила повторяют js/rules.js: раунд 1 — номиналы 300/500/700/1000, «кот в мешке» отвечает одна команда;
// финал — ставка от 1 до min(счёт, потолок), верный ответ даёт ставку × множитель, ошибка отнимает ставку.
// Запуск: node --test tests
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = ['questions.js', 'session-files.js'].map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
const { demoBank } = vm.runInNewContext(`${source}\n({ demoBank })`, {});

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// stakeMode: 'free' — любая ставка от 1 до лимита; 'preset' — только кнопки 25% / 50% / ва-банк.
function playGame({ teams, multiplier = 2, stakeMode = 'free', random }) {
  const cards = demoBank.round1.flatMap(topic => topic.questions.map(q => ({ points: q.points, cat: q.isCatInBag })));
  const score = Array(teams).fill(0);
  const skill = Array.from({ length: teams }, () => 0.35 + random() * 0.45);
  const pick = n => Math.floor(random() * n);
  let chooser = pick(teams);
  for (const card of cards.sort(() => random() - 0.5)) {
    const order = [...Array(teams).keys()].sort(() => random() - 0.5);
    if (card.cat) {
      const recipient = order.find(id => id !== chooser);
      score[recipient] += random() < skill[recipient] ? card.points : -card.points;
      continue;
    }
    let answered = false;
    for (const id of order) {
      if (random() < 0.25) continue; // команда промолчала
      if (random() < skill[id]) { score[id] += card.points; chooser = id; answered = true; break; }
      score[id] -= card.points;
    }
    if (!answered && order.every(() => random() < 0.25)) score[chooser] -= card.points; // время вышло
  }
  const bettors = () => score.filter(value => value > 0).length;
  const cap = Math.max(1, ...score);
  for (let q = 0; q < teams * 3 && bettors() > 1; q++) {
    const stakes = score.map(value => {
      if (value <= 0) return 0;
      const limit = Math.min(value, cap);
      if (stakeMode === 'free') return 1 + pick(limit);
      return Math.max(1, Math.floor(limit * [0.25, 0.5, 1][pick(3)]));
    });
    stakes.forEach((stake, id) => {
      if (!stake) return;
      score[id] += random() < skill[id] ? stake * multiplier : -stake;
    });
  }
  return score;
}

function stats(options, games = 20000, seed = 1) {
  const random = rng(seed);
  const result = { allEqual: 0, firstTied: 0, sole: 0 };
  for (let i = 0; i < games; i++) {
    const score = playGame({ ...options, random });
    const top = Math.max(...score);
    const leaders = score.filter(value => value === top).length;
    if (new Set(score).size === 1) result.allEqual++;
    if (leaders > 1) result.firstTied++; else result.sole++;
  }
  return Object.fromEntries(Object.entries(result).map(([key, value]) => [key, value / games]));
}

test('номиналы первого раунда: 4 вопроса на тему, 300/500/700/1000', () => {
  for (const topic of demoBank.round1) assert.equal(topic.questions.map(q => q.points).join(), '300,500,700,1000', topic.title);
  assert.equal(demoBank.round1.flatMap(topic => topic.questions).filter(q => q.isCatInBag).length, 3);
});

// Полностью исключить ничью нельзя: все команды могут уйти в ноль (ва-банк у всех проигран) или игра закончится
// без финала при равных отрицательных счётах. Тест следит, чтобы такое оставалось редкостью.
test('симуляция: одинаковый счёт у всех команд остаётся редким случаем', () => {
  const report = [];
  for (const teams of [2, 3, 4, 5, 6, 8, 10]) {
    for (const stakeMode of ['free', 'preset']) {
      const s = stats({ teams, stakeMode });
      report.push(`${teams} команд, ставки ${stakeMode}: все равны ${(s.allEqual * 100).toFixed(3)}%, ничья за 1-е место ${(s.firstTied * 100).toFixed(2)}%`);
      assert.ok(s.allEqual < 0.02, report.at(-1));
    }
  }
  if (process.env.TIES_REPORT) console.log(report.join('\n'));
});
