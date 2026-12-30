// ============================================================
// SCOA突破 — 画面の処理
//
// ・計算（出題の選びかた・集計）は js/core.js にある。ここは画面と保存だけ。
// ・記録は Supabase の scoa_attempts に「1問＝1行」で追記する。
//   通信できないときは端末（localStorage）にためておき、次につながったときに送る。
//   なので電車の中など圏外でも解ける。
// ============================================================

(() => {
  const C = SCOA_CORE;
  const DATASETS = [GENGO_DATA, SUURI_DATA, RONRI_DATA, JOSHIKI_DATA, EIGO_DATA];
  const INDEX = C.buildIndex(DATASETS);

  // walking-app_v2 / とっくん算数 と同じ Supabase プロジェクトを共用（テーブルだけ新規）
  const SUPABASE_URL = 'https://mcgbvijgfajoidpvivps.supabase.co';
  const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1jZ2J2aWpnZmFqb2lkcHZpdnBzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc1NDM3OTAsImV4cCI6MjA5MzExOTc5MH0.5zkum-as0wpyBxW8Bh7SPQPvwxAbJWc6N8wu2V3DCdc';
  // SCOA_TEST_MODE が立っているときはクラウドにつながない（test/ui-test.html から立てる）。
  // 画面テストが本物の学習記録を書きこんでしまうのを防ぐため。
  const supa = (!window.SCOA_TEST_MODE && window.supabase)
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON)
    : null;

  const LS_ATTEMPTS = 'scoa_attempts_v1';
  const LS_QUEUE = 'scoa_queue_v1';
  const LS_SETTINGS = 'scoa_settings_v1';

  // dailyGoal … 1日に解く問題数（ノルマ）
  // sessionSize … 1回の演習で出す問題数。ノルマを一気に出すと長すぎて続かないので分ける
  const DEFAULT_SETTINGS = { examDate: '2027-04-01', dailyGoal: 100, sessionSize: 20 };

  let attempts = [];
  let stats = new Map();
  let settings = { ...DEFAULT_SETTINGS };
  let session = null;
  let cloudOk = false;
  let lastSync = null;

  // ---------- 小さな道具 ----------
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const mmss = (sec) => `${Math.floor(sec / 60)}:${pad(Math.max(0, Math.floor(sec % 60)))}`;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  // 問題文の「□」（穴うめ）は、そのままだと漢字の「口」や文字にまぎれるので色つきのマスにする
  const setQuestionText = (node, text) => {
    node.textContent = '';
    for (const part of text.split(/(□)/)) {
      if (part) node.appendChild(part === '□' ? el('span', 'blank', part) : document.createTextNode(part));
    }
    return node;
  };

  const SCREENS = ['loading', 'home', 'fields', 'topics', 'mock', 'quiz', 'result', 'records', 'settings'];
  const show = (name) => {
    for (const s of SCREENS) $(`${s}-screen`).classList.toggle('active', s === name);
    $('quiz-footbar').classList.toggle('hidden', name !== 'quiz');
    window.scrollTo(0, 0);
  };

  const setBanner = (on) => $('save-banner').classList.toggle('hidden', !on);

  // ---------- 端末への保存 ----------
  const readLS = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  };
  const writeLS = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 容量超過は無視 */ }
  };

  const queue = () => readLS(LS_QUEUE, []);
  const setQueue = (q) => writeLS(LS_QUEUE, q);

  // ---------- クラウドとのやりとり ----------
  const fetchCloudAttempts = async () => {
    const PAGE = 1000;
    const rows = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supa
        .from('scoa_attempts')
        .select('*')
        .order('answered_at', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw error;
      rows.push(...data);
      if (data.length < PAGE) break;
    }
    return rows;
  };

  const fetchCloudSettings = async () => {
    const { data, error } = await supa.from('scoa_state').select('value').eq('key', 'settings').maybeSingle();
    if (error) throw error;
    return data ? data.value : null;
  };

  const flushQueue = async () => {
    const q = queue();
    if (!q.length) return;
    // supabase-js を読めていないのに「保存できた」ことにしない（保存もれを隠さないため）
    if (!supa) throw new Error('supabase-js を読みこめていません');
    const { error } = await supa.from('scoa_attempts').insert(q);
    if (error) throw error;
    setQueue([]);
  };

  // 解答を1件記録する。まず端末に入れてから送るので、通信が切れても消えない。
  const recordAttempt = async (question, correct, seconds, mode) => {
    const row = {
      id: uuid(),
      qid: question.id,
      field: question.field,
      topic: question.topic,
      correct,
      seconds: Math.round(seconds * 10) / 10,
      mode,
      answered_at: new Date().toISOString(),
    };
    attempts.push(row);
    stats = C.buildStats(attempts);
    writeLS(LS_ATTEMPTS, attempts);
    setQueue([...queue(), row]);
    try {
      await flushQueue();
      cloudOk = true;
      lastSync = new Date();
      setBanner(false);
    } catch (e) {
      cloudOk = false;
      setBanner(true);
    }
  };

  const saveSettings = async () => {
    writeLS(LS_SETTINGS, settings);
    try {
      if (!supa) throw new Error('supabase-js を読みこめていません');
      const { error } = await supa.from('scoa_state')
        .upsert({ key: 'settings', value: settings, updated_at: new Date().toISOString() });
      if (error) throw error;
      cloudOk = true;
      setBanner(false);
    } catch (e) {
      cloudOk = false;
      setBanner(true);
    }
  };

  const syncAll = async () => {
    if (!supa) throw new Error('supabase-js を読みこめていません');
    await flushQueue();
    const cloud = await fetchCloudAttempts();
    const map = new Map(attempts.map((a) => [a.id, a]));
    for (const row of cloud) map.set(row.id, row);
    attempts = [...map.values()].sort((a, b) => new Date(a.answered_at) - new Date(b.answered_at));
    stats = C.buildStats(attempts);
    writeLS(LS_ATTEMPTS, attempts);
    const cloudSettings = await fetchCloudSettings();
    if (cloudSettings) {
      settings = { ...DEFAULT_SETTINGS, ...cloudSettings };
      writeLS(LS_SETTINGS, settings);
    }
    cloudOk = true;
    lastSync = new Date();
    setBanner(false);
  };

  // ---------- ホーム ----------
  const todayAttempts = () => {
    const t = C.dateKey(new Date());
    return attempts.filter((a) => C.dateKey(a.answered_at) === t);
  };

  const daysLeft = () => {
    if (!settings.examDate) return null;
    return C.daysBetween(C.dateKey(new Date()), settings.examDate);
  };

  const renderHome = () => {
    const left = daysLeft();
    if (left === null || Number.isNaN(left)) {
      $('countdown-num').textContent = '—';
      $('countdown-note').textContent = '⚙ から試験日を設定してください';
    } else if (left > 0) {
      $('countdown-num').textContent = left;
      $('countdown-unit').textContent = '日';
      $('countdown-note').textContent = `試験日まで（${settings.examDate}）`;
    } else if (left === 0) {
      $('countdown-num').textContent = '本番';
      $('countdown-unit').textContent = '';
      $('countdown-note').textContent = 'きょうが試験日です。落ち着いていきましょう';
    } else {
      $('countdown-num').textContent = '—';
      $('countdown-unit').textContent = '';
      $('countdown-note').textContent = `試験日（${settings.examDate}）を過ぎています。⚙ から更新できます`;
    }

    const done = todayAttempts().length;
    const goal = settings.dailyGoal || 100;
    const setSize = settings.sessionSize || 20;
    const setsAll = Math.ceil(goal / setSize);
    const setsDone = Math.min(setsAll, Math.floor(done / setSize));
    $('goal-value').textContent = `${done} / ${goal} 問（${setsDone} / ${setsAll} セット）`;
    $('goal-bar').querySelector('span').style.width = `${Math.min(100, pct(done, goal))}%`;
    $('goal-bar').classList.toggle('ok', done >= goal);

    const correct = attempts.filter((a) => a.correct).length;
    const mastered = [...stats.values()].filter((s) => s.streak >= 2).length;
    const mistakes = C.mistakeIds(stats).length;
    $('stat-streak').textContent = C.studyStreak(attempts, C.dateKey(new Date()));
    $('stat-total').textContent = attempts.length;
    $('stat-rate').textContent = attempts.length ? `${pct(correct, attempts.length)}%` : '—';
    $('stat-covered').textContent = `${stats.size}`;
    $('stat-all').textContent = `全${INDEX.list.length}問`;
    $('stat-mastered').textContent = mastered;
    $('stat-mistake').textContent = mistakes;

    const badge = $('menu-review-badge');
    badge.textContent = mistakes;
    badge.classList.toggle('hidden', mistakes === 0);
    $('menu-review').disabled = mistakes === 0;

    const size = settings.sessionSize || 20;
    const rest = Math.max(0, goal - done);
    $('menu-daily-desc').textContent = rest > 0
      ? `1回${Math.min(size, rest)}問・きょうはあと${rest}問（本番と同じ比率で出ます）`
      : `きょうのノルマは達成ずみ。1回${size}問で、まだ続けられます`;
  };

  // ---------- 分野一覧 ----------
  const fieldStat = (field) => {
    const qs = INDEX.list.filter((q) => q.field === field);
    const seen = qs.filter((q) => stats.has(q.id)).length;
    const att = attempts.filter((a) => a.field === field);
    const rate = att.length ? pct(att.filter((a) => a.correct).length, att.length) : null;
    return { total: qs.length, seen, rate, answered: att.length };
  };

  const renderFields = () => {
    const box = $('fields-list');
    box.textContent = '';
    for (const data of DATASETS) {
      const s = fieldStat(data.field);
      const row = el('button', 'list-row');
      row.appendChild(el('span', 'ico', data.emoji));
      const body = el('span', 'body');
      body.appendChild(el('span', 'name', `${data.label}（${s.seen} / ${s.total}問）`));
      body.appendChild(el('span', 'sub',
        s.answered ? `正答率 ${s.rate}%・のべ${s.answered}問解答` : 'まだ手をつけていません'));
      const mini = el('span', 'mini-bar');
      const fill = el('span');
      fill.style.width = `${pct(s.seen, s.total)}%`;
      mini.appendChild(fill);
      body.appendChild(mini);
      row.appendChild(body);
      row.appendChild(el('span', 'rate', s.rate === null ? '—' : `${s.rate}%`));
      row.addEventListener('click', () => openTopics(data));
      box.appendChild(row);
    }
  };

  // ---------- 小分類一覧 ----------
  let currentField = null;

  const openTopics = (data) => {
    currentField = data;
    $('topics-title').textContent = `${data.emoji} ${data.label}`;
    const box = $('topics-list');
    box.textContent = '';
    for (const topic of data.topics) {
      const qs = INDEX.list.filter((q) => q.field === data.field && q.topic === topic.key);
      const seen = qs.filter((q) => stats.has(q.id)).length;
      const att = attempts.filter((a) => a.field === data.field && a.topic === topic.key);
      const rate = att.length ? pct(att.filter((a) => a.correct).length, att.length) : null;
      const row = el('button', 'list-row');
      const body = el('span', 'body');
      body.appendChild(el('span', 'name', topic.label));
      body.appendChild(el('span', 'sub', `${seen} / ${qs.length}問に解答ずみ`));
      row.appendChild(body);
      row.appendChild(el('span', 'rate', rate === null ? '—' : `${rate}%`));
      row.addEventListener('click', () => {
        const picked = C.pickQuestions(qs, stats, Date.now(), Math.min(10, qs.length));
        startSession({ mode: 'field', questions: picked, title: `${data.label}／${topic.label}` });
      });
      box.appendChild(row);
    }
    show('topics');
  };

  // ---------- 出題セッション ----------
  const startSession = ({ mode, questions, limitSec = null, title = '' }) => {
    if (!questions.length) {
      alert('出せる問題がありませんでした。');
      return;
    }
    session = {
      mode,
      title,
      limitSec,
      questions: questions.map((q) => ({ q, choices: C.shuffle(q.choices), picked: null, correct: null, seconds: 0 })),
      idx: 0,
      startedAt: Date.now(),
      questionStartedAt: Date.now(),
      answeredCount: 0,
      finished: false,
    };
    show('quiz');
    renderQuestion();
    startTimer();
  };

  // きょうの演習を1セットぶん始める。
  // ノルマ（1日の合計）を一度に出すと長すぎるので、1セットぶんだけ出して何回かに分ける。
  const startDaily = () => {
    const goal = settings.dailyGoal || 100;
    const size = settings.sessionSize || 20;
    const rest = goal - todayAttempts().length;
    const count = rest > 0 ? Math.min(size, rest) : size;
    const qs = C.buildBalancedSession(INDEX, stats, Date.now(), count);
    startSession({ mode: 'daily', questions: qs, title: 'きょうの演習' });
  };

  let timerId = null;
  const startTimer = () => {
    stopTimer();
    tickTimer();
    timerId = setInterval(tickTimer, 1000);
  };
  const stopTimer = () => {
    if (timerId) clearInterval(timerId);
    timerId = null;
  };
  // 1問あたりの経過時間。目安（分野ごとに違う）を超えると色が変わる。
  // 解答したらその時点で止める（解説を読んでいる時間は数えない）。
  const renderQTimer = () => {
    if (!session) return;
    const item = session.questions[session.idx];
    const target = C.targetSeconds(item.q);
    const sec = item.picked !== null ? item.seconds : (Date.now() - session.questionStartedAt) / 1000;
    const s = Math.floor(sec);
    const node = $('quiz-qtimer');
    node.textContent = `${s} / ${target}秒`;
    node.classList.toggle('over', s > target && s <= target * 2);
    node.classList.toggle('late', s > target * 2);
  };

  const tickTimer = () => {
    if (!session) return;
    renderQTimer();
    const elapsed = (Date.now() - session.startedAt) / 1000;
    const node = $('quiz-timer');
    if (session.limitSec) {
      const rest = session.limitSec - elapsed;
      node.textContent = `のこり ${mmss(rest)}`;
      node.classList.toggle('hurry', rest <= 300);
      if (rest <= 0) {
        stopTimer();
        finishSession(true);
      }
    } else {
      node.textContent = mmss(elapsed);
      node.classList.remove('hurry');
    }
  };

  const renderQuestion = () => {
    const item = session.questions[session.idx];
    const q = item.q;
    session.questionStartedAt = Date.now();

    $('quiz-counter').textContent = `${session.idx + 1} / ${session.questions.length}`;
    $('quiz-progress-bar').style.width = `${pct(session.idx, session.questions.length)}%`;

    const tags = $('quiz-tags');
    tags.textContent = '';
    tags.appendChild(el('span', 'tag', q.fieldLabel));
    tags.appendChild(el('span', 'tag', q.topicLabel));

    const passage = $('quiz-passage');
    passage.classList.toggle('hidden', !q.passage);
    passage.textContent = q.passage || '';

    setQuestionText($('quiz-question'), q.q);

    const box = $('quiz-choices');
    box.textContent = '';
    item.choices.forEach((choice, i) => {
      const btn = el('button', 'choice');
      btn.appendChild(el('span', 'key', String(i + 1)));
      btn.appendChild(el('span', 'txt', choice));
      btn.addEventListener('click', () => answer(choice));
      box.appendChild(btn);
    });

    renderQTimer();
    $('judge-figure').classList.add('hidden');
    $('quiz-judge').classList.add('hidden');
    // 本番モードは選んだ瞬間に次へ進むので「つぎへ」を出さない
    $('quiz-footbar').classList.toggle('hidden', session.mode === 'mock');
    $('quiz-next-btn').disabled = session.mode !== 'mock';
    $('quiz-next-btn').textContent = session.idx === session.questions.length - 1 ? '結果を見る' : 'つぎへ';
  };

  const answer = (choice) => {
    const item = session.questions[session.idx];
    if (item.picked !== null) return;
    item.picked = choice;
    item.correct = choice === item.q.answer;
    item.seconds = (Date.now() - session.questionStartedAt) / 1000;
    renderQTimer();
    session.answeredCount += 1;
    recordAttempt(item.q, item.correct, item.seconds, session.mode);

    if (session.mode === 'mock') {
      nextQuestion();
      return;
    }

    const buttons = [...$('quiz-choices').children];
    buttons.forEach((btn, i) => {
      btn.disabled = true;
      const text = item.choices[i];
      if (text === item.q.answer) btn.classList.add('correct');
      if (text === choice && !item.correct) btn.classList.add('wrong');
      if (text === choice) btn.classList.add('picked');
    });

    const judge = $('quiz-judge');
    judge.classList.remove('hidden', 'ok', 'ng');
    judge.classList.add(item.correct ? 'ok' : 'ng');
    $('judge-head').textContent = item.correct ? '○ 正解' : '✕ 不正解';
    $('judge-explain').textContent = item.q.explain;
    const fig = $('judge-figure');
    fig.textContent = item.q.figure || '';
    fig.classList.toggle('hidden', !item.q.figure);
    const used = Math.round(item.seconds);
    const target = C.targetSeconds(item.q);
    const timeText = used > target
      ? `⏱ ${used}秒（目安${target}秒をオーバー）`
      : `⏱ ${used}秒（目安${target}秒以内）`;
    $('judge-ans').textContent = item.correct ? timeText : `正解：${item.q.answer}　｜　${timeText}`;
    $('quiz-next-btn').disabled = false;
  };

  const nextQuestion = () => {
    if (session.idx >= session.questions.length - 1) {
      finishSession(false);
      return;
    }
    session.idx += 1;
    renderQuestion();
    // 解説を読んで下にスクロールしたままだと、次の問題文が見切れるので先頭にもどす
    $('quiz-passage').scrollTop = 0;
    window.scrollTo(0, 0);
  };

  const finishSession = (timeUp) => {
    stopTimer();
    session.finished = true;
    const answered = session.questions.filter((x) => x.picked !== null);
    const correct = answered.filter((x) => x.correct).length;
    const elapsed = (Date.now() - session.startedAt) / 1000;

    $('result-title').textContent = timeUp ? '時間切れ' : (session.title || '結果');
    $('result-correct').textContent = correct;
    $('result-total').textContent = session.questions.length;
    $('result-rate').textContent = answered.length
      ? `正答率 ${pct(correct, answered.length)}%（解答 ${answered.length}問）`
      : '解答なし';
    const slow = answered.filter((x) => x.seconds > C.targetSeconds(x.q)).length;
    $('result-time').textContent = `所要 ${mmss(elapsed)}／1問あたり ${answered.length ? (elapsed / answered.length).toFixed(1) : '—'}秒`
      + (answered.length ? `／目安オーバー ${slow}問` : '');

    // 分野別の内訳
    const fields = $('result-fields');
    fields.textContent = '';
    for (const data of DATASETS) {
      const mine = answered.filter((x) => x.q.field === data.field);
      if (!mine.length) continue;
      const ok = mine.filter((x) => x.correct).length;
      const row = el('div', 'rate-row');
      const top = el('div', 'top');
      top.appendChild(el('span', '', `${data.emoji} ${data.label}`));
      top.appendChild(el('span', 'n', `${ok} / ${mine.length}`));
      row.appendChild(top);
      const bar = el('div', 'bar');
      const fill = el('span');
      fill.style.width = `${pct(ok, mine.length)}%`;
      bar.appendChild(fill);
      row.appendChild(bar);
      fields.appendChild(row);
    }

    // まちがえた問題の見直し
    const wrongs = answered.filter((x) => !x.correct);
    const box = $('result-review');
    box.textContent = '';
    $('result-review-card').classList.toggle('hidden', wrongs.length === 0);
    for (const x of wrongs) {
      const item = el('div', 'review-item');
      item.appendChild(setQuestionText(el('div', 'q'), `【${x.q.fieldLabel}／${x.q.topicLabel}】${x.q.q}`));
      const a = el('div', 'a');
      const ng = el('span', 'ng', `あなた：${x.picked}`);
      const ok = el('span', 'ok', `　正解：${x.q.answer}`);
      a.appendChild(ng);
      a.appendChild(ok);
      item.appendChild(a);
      item.appendChild(el('div', 'ex', x.q.explain));
      if (x.q.figure) item.appendChild(el('pre', 'figure', x.q.figure));
      box.appendChild(item);
    }

    renderHome();
    show('result');
  };

  const quitSession = () => {
    if (!session) return;
    if (session.answeredCount > 0) {
      if (!confirm('ここまでの解答は記録されています。中断してホームにもどりますか？')) return;
    }
    stopTimer();
    session = null;
    renderHome();
    show('home');
  };

  // ---------- 記録 ----------
  // 正答率の折れ線（0〜100%）。棒グラフの上に重ねる。
  // 解いていない日は0%ではなく「データなし」なので、点を打たずに前後の日をつなぐ
  const renderRateLine = (days) => {
    const layer = $('records-chart-line');
    layer.textContent = '';
    const points = days
      .map((d, i) => ({ d, x: ((i + 0.5) / days.length) * 100 }))
      .filter(({ d }) => d.total > 0)
      .map(({ d, x }) => ({ x, y: 100 - (d.correct / d.total) * 100 }));
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    for (const cls of ['halo', 'line']) {
      const line = document.createElementNS(NS, 'polyline');
      line.setAttribute('class', cls);
      line.setAttribute('points', points.map((p) => `${p.x},${p.y}`).join(' '));
      svg.appendChild(line);
    }
    layer.appendChild(svg);
    // 点はSVGに入れると横に引きのばされてつぶれるので、HTMLで置く
    for (const p of points) {
      const dot = el('span', 'dot');
      dot.style.left = `${p.x}%`;
      dot.style.top = `${p.y}%`;
      layer.appendChild(dot);
    }
  };

  const renderRecords = () => {
    const daily = C.dailySummary(attempts);
    const byDate = new Map(daily.map((d) => [d.date, d]));
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = C.dateKey(d);
      days.push(byDate.get(key) || { date: key, total: 0, correct: 0 });
    }
    const max = Math.max(10, ...days.map((d) => d.total));
    const chart = $('records-chart');
    const labels = $('records-chart-labels');
    chart.textContent = '';
    labels.textContent = '';
    for (const d of days) {
      const col = el('div', 'col');
      const bar = el('div', `bar2${d.total === 0 ? ' none' : ''}`);
      bar.style.height = `${Math.max(2, (d.total / max) * 100)}%`;
      const detail = d.total
        ? `${Number(d.date.slice(5, 7))}月${Number(d.date.slice(8))}日：${d.total}問中 ${d.correct}問正解（正答率 ${pct(d.correct, d.total)}%）`
        : `${Number(d.date.slice(5, 7))}月${Number(d.date.slice(8))}日：解いていません`;
      col.title = detail;
      // スマホではtitleが出ないので、押した日の数字をグラフの下に出す
      col.addEventListener('click', () => {
        for (const c of chart.children) c.classList.toggle('sel', c === col);
        $('records-chart-detail').textContent = detail;
      });
      col.appendChild(bar);
      chart.appendChild(col);
      labels.appendChild(el('span', '', d.date.slice(8)));
    }
    $('records-chart-detail').textContent = '日をタップすると、その日の数字が出ます。';
    renderRateLine(days);
    const sum = days.reduce((s, d) => s + d.total, 0);
    const sumOk = days.reduce((s, d) => s + d.correct, 0);
    $('records-chart-note').textContent = sum
      ? `この2週間で ${sum}問・正答率 ${pct(sumOk, sum)}%（棒のいちばん上が ${max}問）`
      : 'まだ記録がありません。';

    // 分野別
    const fAcc = C.groupAccuracy(attempts, 'field');
    const box = $('records-fields');
    box.textContent = '';
    for (const data of DATASETS) {
      const g = fAcc.get(data.field);
      const row = el('div', 'rate-row');
      const top = el('div', 'top');
      top.appendChild(el('span', '', `${data.emoji} ${data.label}`));
      top.appendChild(el('span', 'n', g ? `${g.correct} / ${g.total}（${Math.round(g.rate * 100)}%）` : '未着手'));
      row.appendChild(top);
      const bar = el('div', 'bar');
      const fill = el('span');
      fill.style.width = `${g ? Math.round(g.rate * 100) : 0}%`;
      bar.appendChild(fill);
      row.appendChild(bar);
      box.appendChild(row);
    }

    // 弱点（小分類）
    const tAcc = [...C.groupAccuracy(attempts, 'topic').values()]
      .filter((g) => g.total >= 5)
      .sort((a, b) => a.rate - b.rate)
      .slice(0, 5);
    const weak = $('records-weak');
    weak.textContent = '';
    if (!tAcc.length) {
      weak.appendChild(el('p', 'muted', 'まだ判定できません（各小分類5問以上解くと出ます）。'));
    } else {
      for (const g of tAcc) {
        const topic = INDEX.topics.find((t) => t.field === g.field && t.key === g.topic);
        const row = el('button', 'list-row');
        const body = el('span', 'body');
        body.appendChild(el('span', 'name', topic ? `${topic.fieldLabel}／${topic.label}` : g.key));
        body.appendChild(el('span', 'sub', `${g.correct} / ${g.total}問正解`));
        row.appendChild(body);
        row.appendChild(el('span', 'rate', `${Math.round(g.rate * 100)}%`));
        row.addEventListener('click', () => {
          const qs = INDEX.list.filter((q) => q.field === g.field && q.topic === g.topic);
          const picked = C.pickQuestions(qs, stats, Date.now(), Math.min(10, qs.length));
          startSession({ mode: 'field', questions: picked, title: topic ? `${topic.fieldLabel}／${topic.label}` : '弱点演習' });
        });
        weak.appendChild(row);
      }
    }
    show('records');
  };

  // ---------- 設定 ----------
  const renderSettings = () => {
    $('set-exam-date').value = settings.examDate || '';
    $('set-goal').value = settings.dailyGoal || 100;
    $('set-session').value = settings.sessionSize || 20;
    const left = daysLeft();
    $('set-goal-hint').textContent = left && left > 0
      ? `残り${left}日。全${INDEX.list.length}問を2周するなら1日${C.planPerDay(INDEX.list.length, left, 2)}問です。`
      : `全${INDEX.list.length}問。`;
    const q = queue().length;
    $('set-sync-info').textContent = [
      cloudOk ? '✅ クラウドと同期できています' : '⚠ クラウドに接続できていません',
      lastSync ? `最終同期 ${lastSync.toLocaleString('ja-JP')}` : '',
      q ? `未送信 ${q}件（解答は端末に保存ずみ）` : '',
      `のべ解答 ${attempts.length}件`,
    ].filter(Boolean).join('\n');
    show('settings');
  };

  // ---------- 画面のボタン ----------
  const bind = () => {
    document.querySelectorAll('[data-back]').forEach((b) => {
      b.addEventListener('click', () => {
        const to = b.dataset.back;
        if (to === 'home') { session = null; renderHome(); }
        if (to === 'fields') renderFields();
        show(to);
      });
    });

    $('settings-btn').addEventListener('click', renderSettings);

    $('menu-daily').addEventListener('click', () => startDaily());

    $('menu-review').addEventListener('click', () => {
      const ids = C.mistakeIds(stats);
      const qs = ids.map((id) => INDEX.byId.get(id)).filter(Boolean);
      startSession({ mode: 'review', questions: C.shuffle(qs).slice(0, 30), title: 'まちがい直し' });
    });

    $('menu-field').addEventListener('click', () => { renderFields(); show('fields'); });
    $('menu-mock').addEventListener('click', () => show('mock'));
    $('menu-records').addEventListener('click', renderRecords);

    $('topic-all-btn').addEventListener('click', () => {
      if (!currentField) return;
      const qs = INDEX.list.filter((q) => q.field === currentField.field);
      const picked = C.pickQuestions(qs, stats, Date.now(), 10);
      startSession({ mode: 'field', questions: picked, title: currentField.label });
    });

    $('mock-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      [...$('mock-seg').children].forEach((b) => b.classList.toggle('on', b === btn));
    });

    $('mock-start-btn').addEventListener('click', () => {
      const on = $('mock-seg').querySelector('.on');
      const count = Number(on.dataset.count);
      const min = Number(on.dataset.min);
      const qs = C.buildBalancedSession(INDEX, stats, Date.now(), count);
      startSession({ mode: 'mock', questions: qs, limitSec: min * 60, title: `本番モード ${count}問${min}分` });
    });

    $('quiz-next-btn').addEventListener('click', () => {
      if (!session || $('quiz-next-btn').disabled) return;
      nextQuestion();
    });
    $('quiz-quit-btn').addEventListener('click', quitSession);

    $('result-again-btn').addEventListener('click', () => startDaily());

    $('set-save-btn').addEventListener('click', async () => {
      const date = $('set-exam-date').value;
      const goal = Number($('set-goal').value);
      const size = Number($('set-session').value);
      if (date) settings.examDate = date;
      if (goal >= 5 && goal <= 300) settings.dailyGoal = goal;
      if (size >= 5 && size <= 120) settings.sessionSize = size;
      await saveSettings();
      renderHome();
      show('home');
    });

    $('set-sync-btn').addEventListener('click', async () => {
      $('set-sync-btn').disabled = true;
      $('set-sync-btn').textContent = '同期中…';
      try {
        await syncAll();
      } catch (e) {
        cloudOk = false;
        setBanner(true);
      }
      $('set-sync-btn').disabled = false;
      $('set-sync-btn').textContent = 'いますぐ同期する';
      renderSettings();
      renderHome();
    });

    // PCではキーボードで解答できるようにする（1〜5で選択、Enterでつぎへ）
    document.addEventListener('keydown', (e) => {
      if (!$('quiz-screen').classList.contains('active') || !session) return;
      if (e.key >= '1' && e.key <= '5') {
        const btn = $('quiz-choices').children[Number(e.key) - 1];
        if (btn && !btn.disabled) btn.click();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!$('quiz-next-btn').disabled) nextQuestion();
      }
    });
  };

  // ---------- 起動 ----------
  const boot = async () => {
    bind();
    attempts = readLS(LS_ATTEMPTS, []);
    settings = { ...DEFAULT_SETTINGS, ...readLS(LS_SETTINGS, {}) };
    stats = C.buildStats(attempts);

    $('loading-message').textContent = 'クラウドの記録を読みこんでいます…';
    try {
      await syncAll();
    } catch (e) {
      cloudOk = false;
      setBanner(true);
      $('loading-message').textContent = 'クラウドに接続できませんでした。端末の記録で続けます…';
    }
    renderHome();
    show('home');
  };

  $('loading-retry-btn').addEventListener('click', () => boot());
  boot();
})();
