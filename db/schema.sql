-- ============================================================
-- SCOA突破 データベース定義（Supabase / PostgreSQL）
--
-- 使いかた:
--   Supabase ダッシュボード → SQL Editor にこのファイルの中身を貼って Run。
--   何度実行しても同じ結果になるように書いてある。
--
-- 前提:
--   ログイン機能は無く、anon（公開）キーだけでアクセスする。
--   つまり「このアプリのURLとキーを知っている人は誰でも読み書きできる」。
--   学習記録しか入れないので実害は小さいが、個人情報は入れないこと。
--
-- 設計のかんがえかた:
--   記録は「1問解いたら1行たす」だけの追記型（scoa_attempts）にしてある。
--   合計点や正答率を1行で持つと、PCとスマホで同時にやったときに
--   片方の更新が消えてしまうため。集計はアプリ側で毎回やり直す。
-- ============================================================

-- ---------- 1) 解答の履歴（これが唯一の記録） ----------
--   qid    … 問題ID。「分野:小分類:並び順」（例 suuri:shisoku:3）
--   mode   … daily / field / mock / review のどれで解いたか
create table if not exists scoa_attempts (
  id          text        primary key,
  qid         text        not null,
  field       text        not null,
  topic       text        not null,
  correct     boolean     not null,
  seconds     real,
  mode        text,
  answered_at timestamptz not null default now()
);
create index if not exists scoa_attempts_answered_at_idx on scoa_attempts (answered_at);
create index if not exists scoa_attempts_qid_idx on scoa_attempts (qid);

-- ---------- 2) 設定（試験日・1日のノルマなど） ----------
--   key は 'settings' の1行だけを使う。値は jsonb。
create table if not exists scoa_state (
  key        text        primary key,
  value      jsonb       not null,
  updated_at timestamptz not null default now()
);

-- ============================================================
-- RLS（行レベルセキュリティ）: anon キーで読み書きできるようにする。
-- ポリシーが無いと SELECT は「空っぽ」、INSERT は エラー42501 になり、
-- 「同期できていないのに気づかない」状態になる。
-- ============================================================
do $$
declare
  t text;
begin
  foreach t in array array['scoa_attempts', 'scoa_state'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists scoa_anon_all on %I', t);
    execute format(
      'create policy scoa_anon_all on %I for all to anon using (true) with check (true)', t);
  end loop;
end $$;

-- ============================================================
-- 確認用（必要なときに手で実行する）
-- ============================================================
-- 件数
--   select count(*) from scoa_attempts;
--
-- 分野ごとの正答率
--   select field,
--          count(*) as 解答数,
--          round(100.0 * count(*) filter (where correct) / count(*), 1) as 正答率
--     from scoa_attempts group by field order by 正答率;
--
-- 日ごとの学習量
--   select date_trunc('day', answered_at at time zone 'Asia/Tokyo')::date as 日付,
--          count(*) as 問題数,
--          count(*) filter (where correct) as 正解数
--     from scoa_attempts group by 1 order by 1 desc limit 30;
--
-- まちがえたままの問題（最後の解答が不正解）
--   select distinct on (qid) qid, correct, answered_at
--     from scoa_attempts order by qid, answered_at desc;
