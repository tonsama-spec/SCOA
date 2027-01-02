// js/core.js と問題データの自己点検。
// 使いかた:  node test/core-test.js      （SCOAフォルダで実行）
// 問題を足したあとは、これを1回走らせてから公開すると事故がない。

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// データファイルはブラウザ用（const 宣言だけ）なので、まとめて eval して取り出す
const dataSrc = ['gengo', 'suuri', 'ronri', 'joshiki', 'eigo']
  .map((f) => read(`js/data/${f}.js`))
  .join('\n');
const DATASETS = eval(`${dataSrc}\n;[GENGO_DATA, SUURI_DATA, RONRI_DATA, JOSHIKI_DATA, EIGO_DATA]`);
const CORE = require(path.join(ROOT, 'js/core.js'));

let ng = 0;
const ok = (cond, label, extra) => {
  if (cond) {
    console.log(`  OK   ${label}`);
  } else {
    ng += 1;
    console.log(`  NG   ${label}${extra ? ` → ${extra}` : ''}`);
  }
};

console.log('■ 問題データ');
// 「3/4」や「0.75」を数にする。数でなければ null
const fractionValue = (text) => {
  const m = String(text).match(/^(-?[\d.]+)(?:\/([\d.]+))?$/);
  return m ? Number(m[1]) / Number(m[2] || 1) : null;
};

let total = 0;
for (const d of DATASETS) {
  let n = 0;
  for (const t of d.topics) {
    for (const q of t.questions) {
      n += 1;
      if (q.choices.length !== 5) ok(false, `${d.field}/${t.key} 選択肢が5つでない`, q.q);
      if (!q.choices.includes(q.answer)) ok(false, `${d.field}/${t.key} 正解が選択肢にない`, q.q);
      if (new Set(q.choices).size !== 5) ok(false, `${d.field}/${t.key} 選択肢が重複`, q.q);
      // 「1/4」と「2/8」のように、書きかたは違っても正解と同じ値の選択肢がないか
      const same = q.choices.filter((c) => c !== q.answer && fractionValue(c) !== null
        && Math.abs(fractionValue(c) - fractionValue(q.answer)) < 1e-9);
      if (fractionValue(q.answer) !== null && same.length) ok(false, `${d.field}/${t.key} 正解と同じ値の選択肢がある（${same.join('、')}）`, q.q);
      if (!q.explain) ok(false, `${d.field}/${t.key} 解説がない`, q.q);
    }
  }
  console.log(`  ${d.label}: ${n}問 / ${d.topics.length}分類`);
  total += n;
}
ok(total > 0, `合計 ${total} 問`);

console.log('■ 問題IDの重複');
const index = CORE.buildIndex(DATASETS);
ok(index.list.length === total, '問題数が一致する', `${index.list.length} vs ${total}`);
ok(index.byId.size === total, '問題IDに重複がない', `${index.byId.size} vs ${total}`);

console.log('■ 出題比率');
const c120 = CORE.fieldCounts(120);
ok(JSON.stringify(c120) === JSON.stringify({ gengo: 20, suuri: 25, ronri: 25, joshiki: 20, eigo: 30 }),
  '120問の内訳が本番どおり', JSON.stringify(c120));
for (const n of [10, 20, 30, 45, 60, 121]) {
  const c = CORE.fieldCounts(n);
  const sum = Object.values(c).reduce((a, b) => a + b, 0);
  ok(sum === n, `${n}問の内訳の合計が${n}`, JSON.stringify(c));
}

console.log('■ 成績の集計');
const now = Date.parse('2026-12-28T10:00:00');
const ago = (days) => new Date(now - days * CORE.DAY).toISOString();
const attempts = [
  { qid: 'gengo:yomi:0', field: 'gengo', topic: 'yomi', correct: false, seconds: 10, answered_at: ago(5) },
  { qid: 'gengo:yomi:0', field: 'gengo', topic: 'yomi', correct: true, seconds: 8, answered_at: ago(4) },
  { qid: 'gengo:yomi:1', field: 'gengo', topic: 'yomi', correct: false, seconds: 12, answered_at: ago(3) },
  { qid: 'suuri:shisoku:0', field: 'suuri', topic: 'shisoku', correct: true, seconds: 20, answered_at: ago(0) },
];
const stats = CORE.buildStats(attempts);
ok(stats.get('gengo:yomi:0').seen === 2, '同じ問題の2回の解答がまとまる');
ok(stats.get('gengo:yomi:0').streak === 1, 'まちがい→正解で連続正解が1');
ok(stats.get('gengo:yomi:1').lastCorrect === false, '最後がまちがいなら lastCorrect は false');

ok(CORE.tierOf(stats.get('gengo:yomi:1'), now) === 0, 'まちがえて期日が来た問題は最優先(tier0)');
ok(CORE.tierOf(undefined, now) === 1, '未出題は tier1');
ok(CORE.tierOf(stats.get('suuri:shisoku:0'), now) === 4, 'さっき正解した問題は後回し(tier4)');
ok(CORE.tierOf(stats.get('gengo:yomi:0'), now) === 2, '4日前に正解（間隔3日）なら復習期(tier2)');

console.log('■ 出題の選びかた');
const pool = index.list.filter((q) => q.field === 'gengo');
const picked = CORE.pickQuestions(pool, stats, now, 5);
ok(picked.length === 5, '指定した問題数だけ選ばれる', picked.length);
ok(picked[0].id === 'gengo:yomi:1', 'まちがえた問題が先頭に来る', picked[0].id);
ok(new Set(picked.map((q) => q.id)).size === 5, '同じ問題が2回出ない');

const session = CORE.buildBalancedSession(index, stats, now, 20);
ok(session.length === 20, 'きょうの演習は20問', session.length);
const perField = {};
for (const q of session) perField[q.field] = (perField[q.field] || 0) + 1;
ok(Object.keys(perField).length === 5, '5分野すべてから出る', JSON.stringify(perField));

const mock = CORE.buildBalancedSession(index, stats, now, 120);
ok(mock.length === 120, '本番モードは120問', mock.length);
ok(new Set(mock.map((q) => q.id)).size === 120, '本番モードで同じ問題が出ない');

console.log('■ まちがい直し');
ok(CORE.mistakeIds(stats).length === 1, 'まちがえたままの問題は1問', JSON.stringify(CORE.mistakeIds(stats)));

console.log('■ 日ごとの記録');
const daily = CORE.dailySummary(attempts);
ok(daily.length === 4, '4日分の記録になる', daily.length);
ok(daily[daily.length - 1].total === 1, 'きょうは1問');

const streakAttempts = [
  { qid: 'a', correct: true, answered_at: ago(0) },
  { qid: 'b', correct: true, answered_at: ago(1) },
  { qid: 'c', correct: true, answered_at: ago(2) },
  { qid: 'd', correct: true, answered_at: ago(5) },
];
ok(CORE.studyStreak(streakAttempts, CORE.dateKey(now)) === 3, '連続学習日数は3日',
  CORE.studyStreak(streakAttempts, CORE.dateKey(now)));
ok(CORE.studyStreak([{ qid: 'a', correct: true, answered_at: ago(1) }], CORE.dateKey(now)) === 1,
  'きょう未着手でも、きのうやっていれば1日');
ok(CORE.studyStreak([{ qid: 'a', correct: true, answered_at: ago(3) }], CORE.dateKey(now)) === 0,
  '2日以上あくと0にもどる');

console.log('■ 1問あたりの目安時間');
ok(CORE.targetSeconds({ field: 'eigo', topic: 'tango' }) === 8, '英語は8秒');
ok(CORE.targetSeconds({ field: 'joshiki', topic: 'nihonshi' }) === 10, '常識は10秒');
ok(CORE.targetSeconds({ field: 'gengo', topic: 'yomi' }) === 12, '言語の知識問題は12秒');
ok(CORE.targetSeconds({ field: 'gengo', topic: 'dokkai' }) === 60, '長文読解は60秒');
ok(CORE.targetSeconds({ field: 'suuri', topic: 'shisoku' }) === 50, '数理は50秒');
ok(CORE.targetSeconds({ field: 'ronri', topic: 'meidai' }) === 50, '論理は50秒');
// 本番（言語20・数理25・論理25・常識20・英語30）のうち言語の5問が長文読解だとして、
// 目安どおり解いたときに60分（3600秒）に収まるかを確かめる
const budget = 30 * 8 + 20 * 10 + 15 * 12 + 5 * 60 + 25 * 50 + 25 * 50;
ok(budget <= 3600, `目安どおりなら120問が60分に収まる（${budget}秒＝${(budget / 60).toFixed(1)}分）`, `${budget}秒`);
ok(3600 - budget >= 180, '見直しの時間が3分以上残る', `${3600 - budget}秒`);

console.log('■ 学習計画');
ok(CORE.planPerDay(400, 100, 2) === 8, '400問を100日で2周なら1日8問', CORE.planPerDay(400, 100, 2));
ok(CORE.daysBetween('2026-12-28', '2027-04-01') === 94, '試験日までの日数計算',
  CORE.daysBetween('2026-12-28', '2027-04-01'));

console.log(ng === 0 ? `\n✅ すべて通りました（問題 ${total} 問）` : `\n❌ ${ng} 件の問題があります`);
process.exit(ng === 0 ? 0 : 1);
