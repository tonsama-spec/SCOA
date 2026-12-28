// 既存の小分類の末尾に問題を追記する道具。
//   node test/append-questions.js <追記内容のJSON>
//
// JSON の形:
//   { "ファイル名(拡張子なし)": { "小分類key": [ {q, choices, answer, explain, passage?}, ... ] } }
//   例: { "eigo": { "tango": [ { "q": "...", "choices": [...], "answer": "...", "explain": "..." } ] } }
//
// 問題IDは「分野:小分類:並び順」で並び順から作るので、かならず末尾に足す（とちゅうに入れない）。
// このツールは questions 配列の閉じ括弧の直前に差しこむので、その決まりを自動で守れる。
// 追記後は node test/core-test.js を走らせること。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const input = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

const fmt = (q) => {
  const parts = [`q: ${JSON.stringify(q.q)}`];
  if (q.passage) parts.push(`passage: ${q.passage}`); // 変数名をそのまま書く（文字列ではない）
  parts.push(`choices: [${q.choices.map((c) => JSON.stringify(c)).join(', ')}]`);
  parts.push(`answer: ${JSON.stringify(q.answer)}`);
  parts.push(`explain: ${JSON.stringify(q.explain)}`);
  return `        { ${parts.join(', ')} },`;
};

for (const [file, topics] of Object.entries(input)) {
  const target = path.join(ROOT, 'js/data', `${file}.js`);
  const lines = fs.readFileSync(target, 'utf8').split('\n');
  const out = [];
  let topic = null;
  let waitingClose = false;
  let count = 0;
  const seen = new Set();

  for (const line of lines) {
    const mTopic = line.match(/^\s*key: '([A-Za-z0-9_]+)',/);
    if (mTopic) { topic = mTopic[1]; waitingClose = true; }
    // questions 配列の閉じ括弧（小分類の中で最初に出てくる "]," の行）
    if (waitingClose && /^\s*\],\s*$/.test(line)) {
      waitingClose = false;
      const add = topics[topic];
      if (add) {
        for (const q of add) out.push(fmt(q));
        count += add.length;
        seen.add(topic);
      }
    }
    out.push(line);
  }

  const unknown = Object.keys(topics).filter((k) => !seen.has(k));
  if (unknown.length) {
    console.log(`  ✕ ${file}.js に無い小分類: ${unknown.join(', ')}（何も書きかえていません）`);
    process.exit(1);
  }
  fs.writeFileSync(target, out.join('\n'), 'utf8');
  console.log(`  ${file}.js に ${count}問 追記しました（${[...seen].join(', ')}）`);
}
