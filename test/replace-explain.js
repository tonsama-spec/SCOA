// 既存の問題の「解説」だけを書きかえる道具。問題文・選択肢・正解はさわらない。
//   node test/replace-explain.js <書きかえ内容のJSON>
//
// JSON の形:
//   { "ファイル名(拡張子なし)": { "分野:小分類:並び順": "新しい解説（改行そのままでよい）" } }
//
// 新しい解説は JSON.stringify でダブルクォートの文字列として書きこむので、
// 「'」や改行が入っていても壊れない（改行は \n に変換される）。
// 画面側は white-space: pre-wrap にしてあるので、改行はそのまま表示される。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const input = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

// 1行の中から解説の部分（開始位置と終了位置）を見つける
const findExplain = (line) => {
  // 形1:  explain: '...' }   /  explain: "..." }
  const at = line.indexOf('explain: ');
  if (at !== -1) {
    const quote = line[at + 9];
    if (quote !== "'" && quote !== '"') return null;
    let i = at + 10;
    while (i < line.length) {
      if (line[i] === '\\') { i += 2; continue; }
      if (line[i] === quote) return { start: at + 9, end: i + 1 };
      i += 1;
    }
    return null;
  }
  // 形2:  Q('問題', 答え, [候補], '解説'),   ← suuri.js の書きかた。最後の文字列が解説
  if (/^\s*Q\(/.test(line)) {
    const close = line.lastIndexOf("'),");
    if (close === -1) return null;
    const open = line.lastIndexOf(", '", close);
    if (open === -1) return null;
    return { start: open + 2, end: close + 1 };
  }
  return null;
};

for (const [file, topics] of Object.entries(input)) {
  const target = path.join(ROOT, 'js/data', `${file}.js`);
  const lines = fs.readFileSync(target, 'utf8').split('\n');
  let topic = null;
  let idx = 0;
  let changed = 0;
  const seen = new Set();
  const failed = [];

  const out = lines.map((line) => {
    const mTopic = line.match(/^\s*key: '([A-Za-z0-9_]+)',/);
    if (mTopic) { topic = mTopic[1]; idx = 0; return line; }
    if (!/\bq: ['"]/.test(line) && !/^\s*Q\(/.test(line)) return line;

    // キーは "分野:小分類:並び順" でも "小分類:並び順" でもよい
    const qid = `${file}:${topic}:${idx}`;
    const shortId = `${topic}:${idx}`;
    idx += 1;
    const text = topics[qid] !== undefined ? topics[qid] : topics[shortId];
    if (text === undefined) return line;
    seen.add(topics[qid] !== undefined ? qid : shortId);

    const pos = findExplain(line);
    if (!pos) { failed.push(qid); return line; }
    changed += 1;
    return line.slice(0, pos.start) + JSON.stringify(text) + line.slice(pos.end);
  });

  const unknown = Object.keys(topics).filter((k) => !seen.has(k));
  if (failed.length || unknown.length) {
    console.log(`  ✕ ${file}.js 解説の位置が特定できない: ${failed.join(', ') || 'なし'}`);
    console.log(`  ✕ ${file}.js JSONにあるのに見つからないキー: ${unknown.join(', ') || 'なし'}`);
    process.exit(1);
  }
  fs.writeFileSync(target, out.join('\n'), 'utf8');
  console.log(`  ${file}.js の解説を ${changed}件 書きかえました`);
}
