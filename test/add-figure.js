// 既存の問題に「図（figure）」を足す道具。
//   node test/add-figure.js <図のJSON>
//
// JSON の形:
//   { "ファイル名": { "小分類:並び順": "図（改行そのままでよい）" } }
//
// ★図は等幅フォントで表示されるので、枠線や矢印は必ず半角文字で描くこと。
//   日本語は「行のいちばん右」か「図の前後の行」にだけ置く。
//   行のとちゅうに日本語を入れると、全角幅のせいで枠がずれる。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const input = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

// 解説の終わり位置（そのうしろに figure を差しこむ）
const explainEnd = (line) => {
  const at = line.indexOf('explain: ');
  if (at !== -1) {
    const quote = line[at + 9];
    let i = at + 10;
    while (i < line.length) {
      if (line[i] === '\\') { i += 2; continue; }
      if (line[i] === quote) return { pos: i + 1, style: 'object' };
      i += 1;
    }
    return null;
  }
  if (/^\s*Q\(/.test(line)) {
    // Q(...) の最後の ) の手前に5番目の引数として入れる
    const close = line.lastIndexOf(')');
    if (close === -1) return null;
    return { pos: close, style: 'call' };
  }
  return null;
};

for (const [file, figures] of Object.entries(input)) {
  const target = path.join(ROOT, 'js/data', `${file}.js`);
  const lines = fs.readFileSync(target, 'utf8').split('\n');
  let topic = null;
  let idx = 0;
  let added = 0;
  const seen = new Set();

  const out = lines.map((line) => {
    const mTopic = line.match(/^\s*key: '([A-Za-z0-9_]+)',/);
    if (mTopic) { topic = mTopic[1]; idx = 0; return line; }
    if (!/\bq: ['"]/.test(line) && !/^\s*Q\(/.test(line)) return line;

    const key = `${topic}:${idx}`;
    idx += 1;
    const fig = figures[key];
    if (fig === undefined) return line;
    if (/figure:/.test(line) || /\bfigure\b/.test(line)) { console.log(`  ! ${key} はすでに図があります（とばしました）`); return line; }

    const end = explainEnd(line);
    if (!end) { console.log(`  ✕ ${key} 差しこむ場所が見つかりません`); process.exit(1); }
    seen.add(key);
    added += 1;
    const text = JSON.stringify(fig);
    return end.style === 'object'
      ? `${line.slice(0, end.pos)}, figure: ${text}${line.slice(end.pos)}`
      : `${line.slice(0, end.pos)}, ${text}${line.slice(end.pos)}`;
  });

  const unknown = Object.keys(figures).filter((k) => !seen.has(k));
  if (unknown.length) {
    console.log(`  ✕ ${file}.js に見つからないキー: ${unknown.join(', ')}`);
    process.exit(1);
  }
  fs.writeFileSync(target, out.join('\n'), 'utf8');
  console.log(`  ${file}.js に図を ${added}件 追加しました`);
}
