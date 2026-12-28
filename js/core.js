// ============================================================
// SCOA突破 — 計算だけをするところ（画面はさわらない）
//
// ここには「問題の選びかた」「成績の集計」など、画面と関係のない処理だけを置く。
// 画面の処理は js/script.js にある。分けてあるのは、ここだけ Node で動かして
// テストできるようにするため（test/core-test.js）。
// ============================================================

const SCOA_CORE = (() => {
  // ---------- 本番の出題比率（SCOA-A 120問の内訳） ----------
  // 受験報告でよく挙がる内訳。日々の演習もこの比率に合わせる。
  const FIELD_RATIO = { gengo: 20, suuri: 25, ronri: 25, joshiki: 20, eigo: 30 };
  const FIELD_ORDER = ['gengo', 'suuri', 'ronri', 'joshiki', 'eigo'];
  const RATIO_TOTAL = FIELD_ORDER.reduce((s, f) => s + FIELD_RATIO[f], 0); // 120

  // ---------- 1問にかけてよい時間（秒）----------
  // 本番は120問60分なので平均30秒。ただし均等に30秒ずつではなく、
  // 知識でしか解けない英語・常識を速く終わらせ、その分を数理・論理に回すのが定石。
  //   英語30問×8秒＋常識20問×10秒＋言語（知識15問×12秒＋読解5問×60秒）
  //   ＋数理25問×50秒＋論理25問×50秒 ＝ 3420秒＝57分（残り3分を見直しにあてる）
  const TARGET_SECONDS = { gengo: 12, suuri: 50, ronri: 50, joshiki: 10, eigo: 8 };
  // 小分類ごとの例外（長文読解は本文を読む時間がいる）
  const TARGET_OVERRIDE = { 'gengo:dokkai': 60 };

  const targetSeconds = (q) => {
    const key = `${q.field}:${q.topic}`;
    if (TARGET_OVERRIDE[key] !== undefined) return TARGET_OVERRIDE[key];
    return TARGET_SECONDS[q.field] !== undefined ? TARGET_SECONDS[q.field] : 30;
  };

  // ---------- 復習の間隔（日）----------
  // 連続正解数 streak に応じて、次に出すまでの日数を決める（間隔反復）。
  // まちがえた問題は streak が 0 にもどるので、翌日また出る。
  const INTERVALS = [1, 3, 7, 21, 60];
  const DAY = 24 * 60 * 60 * 1000;

  const intervalDays = (streak) => INTERVALS[Math.min(streak, INTERVALS.length - 1)];

  // ---------- 日付（ローカル時刻の YYYY-MM-DD）----------
  const dateKey = (d) => {
    const dt = d instanceof Date ? d : new Date(d);
    const p = (n) => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
  };

  const daysBetween = (fromKey, toKey) => {
    const a = new Date(`${fromKey}T00:00:00`);
    const b = new Date(`${toKey}T00:00:00`);
    return Math.round((b - a) / DAY);
  };

  // ---------- 問題の一覧を作る ----------
  // 問題ID は「分野:小分類:並び順」。並び順から作るので、
  // 既存の questions のとちゅうに問題を挿し込むと過去の記録がずれる（データ側に注意書きあり）。
  const buildIndex = (datasets) => {
    const list = [];
    const topics = [];
    for (const data of datasets) {
      for (const topic of data.topics) {
        topics.push({
          field: data.field,
          fieldLabel: data.label,
          key: topic.key,
          label: topic.label,
          count: topic.questions.length,
        });
        topic.questions.forEach((q, i) => {
          list.push({
            id: `${data.field}:${topic.key}:${i}`,
            field: data.field,
            fieldLabel: data.label,
            emoji: data.emoji,
            topic: topic.key,
            topicLabel: topic.label,
            q: q.q,
            choices: q.choices,
            answer: q.answer,
            explain: q.explain,
            passage: q.passage || null,
            figure: q.figure || null,
          });
        });
      }
    }
    const byId = new Map(list.map((q) => [q.id, q]));
    return { list, byId, topics };
  };

  // ---------- 解答履歴から1問ごとの成績を作る ----------
  // attempts は { qid, field, topic, correct, answered_at } の配列（順不同でよい）。
  const buildStats = (attempts) => {
    const sorted = [...attempts].sort((a, b) => new Date(a.answered_at) - new Date(b.answered_at));
    const stats = new Map();
    for (const a of sorted) {
      let s = stats.get(a.qid);
      if (!s) {
        s = { seen: 0, correct: 0, streak: 0, lastCorrect: false, lastAt: null };
        stats.set(a.qid, s);
      }
      s.seen += 1;
      if (a.correct) {
        s.correct += 1;
        s.streak += 1;
        s.lastCorrect = true;
      } else {
        s.streak = 0;
        s.lastCorrect = false;
      }
      s.lastAt = new Date(a.answered_at).getTime();
    }
    return stats;
  };

  // ---------- 1問の「いつ出すべきか」----------
  //   tier 0 … まちがえていて、もう出していい（最優先）
  //   tier 1 … まだ1度も出していない
  //   tier 2 … 正解しているが、復習の時期が来た
  //   tier 3 … まちがえたばかり（今日すでに出した）
  //   tier 4 … 正解していて、まだ覚えているはず
  const tierOf = (stat, now) => {
    if (!stat || stat.seen === 0) return 1;
    const due = stat.lastAt + intervalDays(stat.streak) * DAY;
    if (!stat.lastCorrect) return due <= now ? 0 : 3;
    return due <= now ? 2 : 4;
  };

  // ---------- 配列をまぜる（Fisher-Yates）----------
  const shuffle = (arr, rand = Math.random) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  // ---------- 出題を選ぶ ----------
  // pool から count 問。復習が必要なものを優先し、同じ tier の中では
  // 「最後に解いてから長くたっているもの」を先に出す。未出題はまぜて出す。
  const pickQuestions = (pool, stats, now, count, rand = Math.random) => {
    if (count <= 0 || pool.length === 0) return [];
    const buckets = [[], [], [], [], []];
    for (const q of pool) buckets[tierOf(stats.get(q.id), now)].push(q);
    const out = [];
    for (let t = 0; t < buckets.length && out.length < count; t++) {
      let items = buckets[t];
      if (t === 1) {
        items = shuffle(items, rand); // 未出題はランダムに
      } else {
        items = [...items].sort((a, b) => {
          const sa = stats.get(a.id), sb = stats.get(b.id);
          return (sa ? sa.lastAt : 0) - (sb ? sb.lastAt : 0);
        });
      }
      out.push(...items.slice(0, count - out.length));
    }
    return out;
  };

  // ---------- 本番の比率で分野ごとの問題数を決める ----------
  const fieldCounts = (total) => {
    const counts = {};
    let assigned = 0;
    for (const f of FIELD_ORDER) {
      counts[f] = Math.floor((total * FIELD_RATIO[f]) / RATIO_TOTAL);
      assigned += counts[f];
    }
    // 端数は比率の大きい分野から1問ずつ足す
    const rest = [...FIELD_ORDER].sort((a, b) => FIELD_RATIO[b] - FIELD_RATIO[a]);
    let i = 0;
    while (assigned < total) {
      counts[rest[i % rest.length]] += 1;
      assigned += 1;
      i += 1;
    }
    return counts;
  };

  // ---------- きょうの演習／本番模試の出題を作る ----------
  const buildBalancedSession = (index, stats, now, total, rand = Math.random) => {
    const counts = fieldCounts(total);
    let out = [];
    for (const f of FIELD_ORDER) {
      const pool = index.list.filter((q) => q.field === f);
      out = out.concat(pickQuestions(pool, stats, now, counts[f], rand));
    }
    return shuffle(out, rand);
  };

  // ---------- まちがい直しの対象（最後の解答がまちがいの問題）----------
  const mistakeIds = (stats) => {
    const ids = [];
    for (const [qid, s] of stats) if (!s.lastCorrect && s.seen > 0) ids.push(qid);
    return ids;
  };

  // ---------- 日ごとの成績 ----------
  const dailySummary = (attempts) => {
    const map = new Map();
    for (const a of attempts) {
      const k = dateKey(a.answered_at);
      let d = map.get(k);
      if (!d) { d = { date: k, total: 0, correct: 0, seconds: 0 }; map.set(k, d); }
      d.total += 1;
      if (a.correct) d.correct += 1;
      d.seconds += Number(a.seconds) || 0;
    }
    return [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  };

  // ---------- 連続学習日数 ----------
  // きょうまだ解いていなくても、きのうまで続いていれば連続は途切れていない扱いにする。
  const studyStreak = (attempts, today) => {
    const days = new Set(attempts.map((a) => dateKey(a.answered_at)));
    if (days.size === 0) return 0;
    let cursor = today;
    if (!days.has(cursor)) {
      const y = new Date(`${today}T00:00:00`);
      y.setDate(y.getDate() - 1);
      cursor = dateKey(y);
      if (!days.has(cursor)) return 0;
    }
    let n = 0;
    while (days.has(cursor)) {
      n += 1;
      const d = new Date(`${cursor}T00:00:00`);
      d.setDate(d.getDate() - 1);
      cursor = dateKey(d);
    }
    return n;
  };

  // ---------- 分野別・小分類別の正答率 ----------
  const groupAccuracy = (attempts, keyName) => {
    const map = new Map();
    for (const a of attempts) {
      const k = keyName === 'topic' ? `${a.field}:${a.topic}` : a.field;
      let g = map.get(k);
      if (!g) { g = { key: k, field: a.field, topic: a.topic, total: 0, correct: 0 }; map.set(k, g); }
      g.total += 1;
      if (a.correct) g.correct += 1;
    }
    for (const g of map.values()) g.rate = g.total ? g.correct / g.total : 0;
    return map;
  };

  // ---------- 試験日までの学習計画 ----------
  // 残り日数で全問を targetRounds 周するには、1日何問やればよいか。
  const planPerDay = (totalQuestions, daysLeft, targetRounds = 2) => {
    if (daysLeft <= 0) return totalQuestions;
    return Math.ceil((totalQuestions * targetRounds) / daysLeft);
  };

  return {
    FIELD_RATIO, FIELD_ORDER, INTERVALS, DAY, TARGET_SECONDS, targetSeconds,
    intervalDays, dateKey, daysBetween, buildIndex, buildStats, tierOf, shuffle,
    pickQuestions, fieldCounts, buildBalancedSession, mistakeIds,
    dailySummary, studyStreak, groupAccuracy, planPerDay,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SCOA_CORE;
