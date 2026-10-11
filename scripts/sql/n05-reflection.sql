-- N-05 反映時間（検証設計書 TC-72、インフラ・実行環境設計書 §7）。月 1 回、開発者が本番の DB で流す。
-- 反映済み（active）になった版の finished_at − uploaded_at を、反映した月（日本時間）ごとに集計する。すべて 30 分以内なら満たす。
-- 差し替えで消えた古い版は数えられないので、いま残っている版（各冊の反映済みの版）だけが対象になる。
-- あわせて、失敗になった版の数も出す（30 分の打ち切りや読み取りの失敗）
select
  to_char(v.finished_at at time zone 'Asia/Tokyo', 'YYYY-MM') as month,
  count(*) filter (where v.status = 'active') as active_versions,
  round(extract(epoch from max(v.finished_at - v.uploaded_at) filter (where v.status = 'active')) / 60, 1) as max_minutes,
  round(extract(epoch from avg(v.finished_at - v.uploaded_at) filter (where v.status = 'active')) / 60, 1) as avg_minutes,
  count(*) filter (where v.status = 'active' and v.finished_at - v.uploaded_at > interval '30 minutes') as over_30_minutes,
  count(*) filter (where v.status = 'failed') as failed_versions,
  coalesce(bool_and(v.finished_at - v.uploaded_at <= interval '30 minutes') filter (where v.status = 'active'), true) as meets_n05
from book_versions v
where v.finished_at is not null
  and v.finished_at >= date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo' - interval '11 months'
group by 1
order by 1 desc;
