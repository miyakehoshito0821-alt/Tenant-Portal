-- N-01 応答時間（検証設計書 TC-69、インフラ・実行環境設計書 §7）。月 1 回、開発者が本番の DB で流す。
-- テナントの質問（試し質問は除く）の elapsed_ms（判定から記録まで）を、日本時間の月ごとに集計する。
-- 95 パーセンタイルが 20,000ms 以下なら満たす。直近 12 か月を新しい順に出す
select
  to_char(q.created_at at time zone 'Asia/Tokyo', 'YYYY-MM') as month,
  count(*) as questions,
  round(percentile_cont(0.95) within group (order by q.elapsed_ms)) as p95_ms,
  max(q.elapsed_ms) as max_ms,
  percentile_cont(0.95) within group (order by q.elapsed_ms) <= 20000 as meets_n01
from questions q
join conversations c on c.id = q.conversation_id
where c.kind = 'tenant'
  and q.created_at >= date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo' - interval '11 months'
group by 1
order by 1 desc;
