// ANS-09 断りの組み立て。LLM は呼ばない

// 画面設計書 S-02.E-17 の本文（決まった文面、R-03-2）。質問ごとに作文しない
export const REFUSAL_MESSAGE =
  "ガス・電気・消防設備の操作手順は、安全のため、このポータルではご案内していません。緊急のときは緊急連絡先へ、それ以外は管理会社へご連絡ください。";

export type Refusal = {
  message: string;
  emergency: { name: string; tel: string };
  office: { name: string; tel: string };
};

// 連絡先は物件（T-01）に登録した値だけを使う。マニュアルから読み取った値は使わない（R-03-3）
export function buildRefusal(property: {
  emergencyName: string;
  emergencyTel: string;
  officeName: string;
  officeTel: string;
}): Refusal {
  return {
    message: REFUSAL_MESSAGE,
    emergency: { name: property.emergencyName, tel: property.emergencyTel },
    office: { name: property.officeName, tel: property.officeTel },
  };
}
