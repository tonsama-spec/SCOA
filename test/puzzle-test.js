// 順序・位置・対応関係の問題が「本当に1つに決まるか」を、全部の並べ方を試して確かめる。
//   node test/puzzle-test.js
//
// なぜ必要か:
//   2026-12-28、徒競走の問題（ronri:junjo:2）で「最後はT」としていたが、
//   条件を満たす並びに「最後はP」もあり、答えが確定しなかった。
//   人が目で見ても気づけないので、総当たりで確かめる。
//
// 問題を足したり直したりしたら、ここにも条件を書き足すこと。

let ng = 0;
const ok = (cond, label, extra) => {
  if (cond) console.log(`  OK   ${label}`);
  else { ng += 1; console.log(`  NG   ${label}${extra ? ` → ${extra}` : ''}`); }
};

// すべての並べ方を作る
const permutations = (arr) => {
  if (arr.length <= 1) return [arr];
  const out = [];
  arr.forEach((x, i) => {
    const rest = [...arr.slice(0, i), ...arr.slice(i + 1)];
    for (const p of permutations(rest)) out.push([x, ...p]);
  });
  return out;
};

// people を並べ、条件をすべて満たすものだけ返す。
// 並びは配列（先頭が1番目）。pos(x) で「xが何番目か（1から）」が引ける。
const solve = (people, constraints) => permutations(people).filter((order) => {
  const pos = (x) => order.indexOf(x) + 1;
  return constraints.every((c) => c(pos, order));
});

// 1つに決まるはずの答えを確かめる
const checkUnique = (label, people, constraints, ask, expected) => {
  const sols = solve(people, constraints);
  if (sols.length === 0) { ok(false, label, '条件を満たす並びが1つもない'); return; }
  const answers = [...new Set(sols.map((o) => ask((x) => o.indexOf(x) + 1, o)))];
  if (answers.length !== 1) {
    ok(false, label, `答えが${answers.length}通りある（${answers.join(' / ')}）解は${sols.length}通り`);
    return;
  }
  ok(answers[0] === expected, label, `答えは「${answers[0]}」（データは「${expected}」）`);
};

// 「決まらない」が正解の問題を確かめる（2通り以上あることを確認する）
const checkAmbiguous = (label, people, constraints, ask) => {
  const sols = solve(people, constraints);
  const answers = [...new Set(sols.map((o) => ask((x) => o.indexOf(x) + 1, o)))];
  ok(answers.length > 1, label, `答えが1つに決まってしまう（${answers.join(' / ')}）`);
};

console.log('■ 順序の推理（ronri:junjo）');
// 0: A>B, C>A, D<B（1番目＝いちばん背が高い）
checkUnique('junjo:0 最も背が高いのはC', ['A', 'B', 'C', 'D'],
  [(p) => p('A') < p('B'), (p) => p('C') < p('A'), (p) => p('D') > p('B')],
  (p, o) => o[0], 'C');

// 23: A>C, B<C（1番目＝いちばん背が高い）
checkUnique('junjo:23 並びはA・C・Bに決まる', ['A', 'B', 'C'],
  [(p) => p('A') < p('C'), (p) => p('B') > p('C')],
  (p, o) => o.join(''), 'ACB');

// 1: A>B>C>D
checkUnique('junjo:1 上から2番目はB', ['A', 'B', 'C', 'D'],
  [(p) => p('A') < p('B'), (p) => p('B') < p('C'), (p) => p('C') < p('D')],
  (p, o) => o[1], 'B');

// 2: S<Q, Qのすぐあとに P, S<R<T （1番目＝いちばん早い）
const race = [
  (p) => p('S') < p('Q'),
  (p) => p('P') === p('Q') + 1,
  (p) => p('R') > p('S'),
  (p) => p('R') < p('T'),
];
checkUnique('junjo:2 いちばん早いのはS', ['P', 'Q', 'R', 'S', 'T'], race, (p, o) => o[0], 'S');
checkAmbiguous('junjo:2 「最後の人」は決まらない（ここが以前のまちがい）',
  ['P', 'Q', 'R', 'S', 'T'], race, (p, o) => o[4]);

// 3: 甲>乙, 丙<丁, 乙<丙（1番目＝最年長）
checkUnique('junjo:3 乙は最年長ではない', ['甲', '乙', '丙', '丁'],
  [(p) => p('甲') < p('乙'), (p) => p('丙') > p('丁'), (p) => p('乙') > p('丙')],
  (p, o) => (o[0] === '乙' ? '乙が最年長' : '乙は最年長ではない'), '乙は最年長ではない');
checkAmbiguous('junjo:3 最年長はだれか決まらない', ['甲', '乙', '丙', '丁'],
  [(p) => p('甲') < p('乙'), (p) => p('丙') > p('丁'), (p) => p('乙') > p('丙')],
  (p, o) => o[0]);

// 4: 5階建て。1番目＝5階として扱う（配列の先頭が最上階）
checkUnique('junjo:4 3階はC', ['A', 'B', 'C', 'D', 'E'],
  [(p) => p('A') === 1,          // 5階
    (p) => p('B') === p('C') - 1, // BはCのすぐ上（上ほど番号が小さい）
    (p) => p('E') === 4,          // 2階
    (p) => p('D') > p('E')],      // DはEより下
  (p, o) => o[2], 'C');           // 配列3番目＝3階

// 5: B=Aの直後, C>B, D≠先頭
checkUnique('junjo:5 先頭はA', ['A', 'B', 'C', 'D'],
  [(p) => p('B') === p('A') + 1, (p) => p('C') > p('B'), (p) => p('D') !== 1],
  (p, o) => o[0], 'A');

// 7: 6人。A=3位, B=Aのすぐ後ろ, C>B, D=1位
const marathon = ['A', 'B', 'C', 'D', 'E', 'F'];
const mara = [(p) => p('A') === 3, (p) => p('B') === p('A') + 1, (p) => p('C') > p('B'), (p) => p('D') === 1];
checkUnique('junjo:7 Bは4位', marathon, mara, (p) => `${p('B')}位`, '4位');
checkAmbiguous('junjo:7 Cの順位は決まらない', marathon, mara, (p) => `${p('C')}位`);

// 8: A>B, B>C, C>D, E>A
checkUnique('junjo:8 上から3番目はB', ['A', 'B', 'C', 'D', 'E'],
  [(p) => p('A') < p('B'), (p) => p('B') < p('C'), (p) => p('C') < p('D'), (p) => p('E') < p('A')],
  (p, o) => o[2], 'B');

// 10: B=Aの直後, C=Bの直後, Dは自由
checkUnique('junjo:10 AはCより前', ['A', 'B', 'C', 'D'],
  [(p) => p('B') === p('A') + 1, (p) => p('C') === p('B') + 1],
  (p) => (p('A') < p('C') ? 'AはCより前' : 'そうでない'), 'AはCより前');
checkAmbiguous('junjo:10 Aが先頭とは限らない', ['A', 'B', 'C', 'D'],
  [(p) => p('B') === p('A') + 1, (p) => p('C') === p('B') + 1], (p, o) => o[0]);

// 11: P<Q, R<P
checkUnique('junjo:11 最初はR', ['P', 'Q', 'R'],
  [(p) => p('P') < p('Q'), (p) => p('R') < p('P')], (p, o) => o[0], 'R');

// 12: A=最年長, E=最年少, B>C>D
checkUnique('junjo:12 上から3番目はC', ['A', 'B', 'C', 'D', 'E'],
  [(p) => p('A') === 1, (p) => p('E') === 5, (p) => p('B') < p('C'), (p) => p('C') < p('D')],
  (p, o) => o[2], 'C');

console.log('■ 位置関係（ronri:ichi）');
// 1: 5軒。赤=3番目, 青=赤のすぐ左, 白=1番目
checkUnique('ichi:1 青は左から2番目', ['W', 'B', 'R', 'X', 'Y'],
  [(p) => p('R') === 3, (p) => p('B') === p('R') - 1, (p) => p('W') === 1],
  (p) => `${p('B')}番目`, '2番目');

// 7: 5人。C=真ん中(3番目), A=Cのすぐ左
checkUnique('ichi:7 Aは左から2番目', ['A', 'B', 'C', 'D', 'E'],
  [(p) => p('C') === 3, (p) => p('A') === p('C') - 1],
  (p) => `${p('A')}番目`, '2番目');

console.log('■ 対応関係（ronri:taiou）');
// 割りあての問題は「人の並び＝それぞれが受け取るもの」として総当たりする
const assign = (label, items, constraints, ask, expected) =>
  checkUnique(label, items, constraints, ask, expected);

// 0: A,B,C に 札幌/名古屋/福岡。Aは札幌でない、Bは名古屋でも福岡でもない
// 並び [1番目,2番目,3番目] を [Aの出身,Bの出身,Cの出身] と読み替える
const who = (o, i) => o[i];
checkUnique('taiou:0 Bは札幌', ['札幌', '名古屋', '福岡'],
  [(p, o) => who(o, 0) !== '札幌', (p, o) => who(o, 1) !== '名古屋' && who(o, 1) !== '福岡'],
  (p, o) => who(o, 1), '札幌');

// 1: 甲,乙,丙 に テニス/野球/水泳。甲は水泳でない、乙はテニス
checkUnique('taiou:1 甲は野球', ['テニス', '野球', '水泳'],
  [(p, o) => who(o, 0) !== '水泳', (p, o) => who(o, 1) === 'テニス'],
  (p, o) => who(o, 0), '野球');

// 2: A,B,C,D に 国語/数学/英語/理科。Aは数学か英語、Bは国語、Cは理科でない、Dは理科
checkAmbiguous('taiou:2 Aの担当は決まらない', ['国語', '数学', '英語', '理科'],
  [(p, o) => who(o, 0) === '数学' || who(o, 0) === '英語',
    (p, o) => who(o, 1) === '国語',
    (p, o) => who(o, 2) !== '理科',
    (p, o) => who(o, 3) === '理科'],
  (p, o) => who(o, 0));

// 3: P,Q,R に コーヒー/紅茶/緑茶。Pはコーヒーでない、Rは紅茶
checkUnique('taiou:3 Pは緑茶', ['コーヒー', '紅茶', '緑茶'],
  [(p, o) => who(o, 0) !== 'コーヒー', (p, o) => who(o, 2) === '紅茶'],
  (p, o) => who(o, 0), '緑茶');

// 4: 4人のうち3人だけが本当。A「私は犯人でない」B「Cが犯人」C「Bはうそ」D「Aは本当」
// （以前は「2人だけが本当」で、どう割りあてても成り立たなかった）
{
  const cases = ['A', 'B', 'C', 'D'].map((culprit) => {
    const a = culprit !== 'A';
    const b = culprit === 'C';
    return { a, b, c: !b, d: a };
  }).filter((x) => [x.a, x.b, x.c, x.d].filter(Boolean).length === 3);
  ok(cases.length > 0 && cases.every((x) => x.b !== x.c), 'taiou:4 条件が成り立ち、BとCは一方だけが正しい', `${cases.length}通り`);
}

// 5: 甲,乙,丙 に A型/B型/O型。甲はA型でない、乙はO型でない、丙はB型
checkUnique('taiou:5 甲はO型', ['A型', 'B型', 'O型'],
  [(p, o) => who(o, 0) !== 'A型', (p, o) => who(o, 1) !== 'O型', (p, o) => who(o, 2) === 'B型'],
  (p, o) => who(o, 0), 'O型');

// 6: A,B,C に 読書/映画/音楽。Aは読書でない、Bは音楽
checkUnique('taiou:6 Aは映画', ['読書', '映画', '音楽'],
  [(p, o) => who(o, 0) !== '読書', (p, o) => who(o, 1) === '音楽'],
  (p, o) => who(o, 0), '映画');

// 7: A,B,C,D に 赤/青/黄/緑。Aは赤でない、Bは黄、Cは緑
checkUnique('taiou:7 Aは青', ['赤', '青', '黄', '緑'],
  [(p, o) => who(o, 0) !== '赤', (p, o) => who(o, 1) === '黄', (p, o) => who(o, 2) === '緑'],
  (p, o) => who(o, 0), '青');

// 8: 甲,乙,丙 に 熊本/福岡/鹿児島。甲は福岡でない、乙は熊本、丙も福岡でない → 解なし
{
  const sols = solve(['熊本', '福岡', '鹿児島'], [
    (p, o) => who(o, 0) !== '福岡',
    (p, o) => who(o, 1) === '熊本',
    (p, o) => who(o, 2) !== '福岡',
  ]);
  ok(sols.length === 0, 'taiou:8 条件を満たす割りあてが存在しない（矛盾がある）', `${sols.length}通りある`);
}

// 10: A,B,C に 国語/数学/英語。Aは国語でない、Bは数学でも英語でもない
checkAmbiguous('taiou:10 Cの担当は決まらない', ['国語', '数学', '英語'],
  [(p, o) => who(o, 0) !== '国語', (p, o) => who(o, 1) !== '数学' && who(o, 1) !== '英語'],
  (p, o) => who(o, 2));

console.log(ng === 0 ? '\n✅ 確定できる問題は確定し、決まらない問題は決まらないことを確認しました'
  : `\n❌ ${ng} 件の問題があります`);
process.exit(ng === 0 ? 0 : 1);
