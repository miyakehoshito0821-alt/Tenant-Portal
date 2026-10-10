// デモのマニュアル（物件ごとに 1 冊・4 ページ）。取り込み（タスク 27〜29）ができるまで、
// 回答の経路を動かすためにシーダーが直接入れる。本文は ANS-03 の出力の形（本文テキストと言い換え・キーワード）にそろえる。
// 物件ごとに時刻や場所を変え、他の物件のページが混ざらないことを確かめられるようにする（R-01-6）

export const DEMO_BOOK_NAME = "テナントご利用ガイド";

export type DemoPage = {
  pageNumber: number;
  title: string;
  body: string;
  queries: string[];
};

type Variant = {
  acStart: string;
  acEnd: string;
  acDeadline: string;
  garbageDays: string;
  garbagePlace: string;
  bikePlace: string;
  panelPlace: string;
};

const VARIANTS: Variant[] = [
  {
    acStart: "8:00",
    acEnd: "20:00",
    acDeadline: "前日の 17 時",
    garbageDays: "月・水・金",
    garbagePlace: "地下 1 階の集積所",
    bikePlace: "建物の北側",
    panelPlace: "各階の給湯室の横",
  },
  {
    acStart: "9:00",
    acEnd: "19:00",
    acDeadline: "当日の 15 時",
    garbageDays: "火・木",
    garbagePlace: "1 階の裏口の横",
    bikePlace: "地下 1 階の駐車場の奥",
    panelPlace: "各テナントの入口の扉の内側",
  },
  {
    acStart: "7:30",
    acEnd: "21:00",
    acDeadline: "2 営業日前",
    garbageDays: "毎日（日曜を除く）",
    garbagePlace: "屋外のゴミ置き場",
    bikePlace: "1 階のエントランスの東側",
    panelPlace: "各階の共用廊下の突き当たり",
  },
];

export function demoPages(propertyIndex: number): DemoPage[] {
  const v = VARIANTS[propertyIndex % VARIANTS.length];
  return [
    {
      pageNumber: 1,
      title: "空調の運転時間と延長",
      body: `空調の運転時間は平日 ${v.acStart}〜${v.acEnd} です。土日祝日は運転しません。時間外に空調を使うときは、${v.acDeadline}までに管理会社へ延長を申し込んでください。延長の費用は 1 時間あたり 3,000 円（税別）で、翌月の請求に加わります。`,
      queries: [
        "エアコン",
        "冷房",
        "暖房",
        "空調 延長",
        "残業 エアコン",
        "休日 空調",
        "空調 費用",
      ],
    },
    {
      pageNumber: 2,
      title: "ゴミの出し方と駐輪場",
      body: `ゴミは ${v.garbageDays} の朝 9 時までに${v.garbagePlace}へ出してください。可燃・不燃・資源ゴミは分けて出します。粗大ゴミは管理会社へ連絡してください。自転車は${v.bikePlace}の駐輪場にとめてください。駐輪場の利用には登録シールが必要です。`,
      queries: [
        "ゴミ捨て",
        "ゴミ出し 曜日",
        "分別",
        "粗大ゴミ",
        "自転車",
        "駐輪場 場所",
        "バイク",
      ],
    },
    {
      pageNumber: 3,
      title: "荷物の搬入と鍵",
      body: "大きな荷物の搬入・搬出は、3 日前までに管理会社へ申し込んでください。搬入は荷物用エレベーターを使い、共用部の床と壁を養生してください。鍵を紛失したときは、すぐに管理会社へ連絡してください。シリンダーの交換費用はテナントの負担です。",
      queries: [
        "搬入",
        "引っ越し",
        "荷物用エレベーター",
        "養生",
        "鍵 なくした",
        "鍵 紛失",
        "合鍵",
      ],
    },
    {
      pageNumber: 4,
      title: "電気設備",
      body: `分電盤は${v.panelPlace}にあります。停電やブレーカーが落ちたときは、防災センターへ連絡してください。電気容量を増やす工事は、管理会社の承認を得てから行ってください。`,
      queries: [
        "分電盤 場所",
        "ブレーカー 場所",
        "停電",
        "電気容量",
        "電気工事",
      ],
    },
  ];
}
