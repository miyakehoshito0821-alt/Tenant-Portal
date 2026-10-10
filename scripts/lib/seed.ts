import { faker } from "@faker-js/faker/locale/ja";
import type { Client } from "pg";

import {
  formatTenantCode,
  generateTenantCode,
  hashTenantCode,
} from "@/domain/tenant-code";

// 開発用の日本語のダミーデータ（データモデル設計書 §5、要求定義書 §6 実装上の注意: faker は ja、
// 消すのは子テーブルから、入れるのは親テーブルから）。デモの物件は 3 件まで（インフラ・実行環境設計書 §0）

const PROPERTY_COUNT = 3;
const TENANTS_PER_PROPERTY = 3;
// 毎回同じ名前になるよう乱数の種を固定する（テナントコードは暗号論的乱数で毎回変わる）
const FAKER_SEED = 20261010;

export type IssuedCode = {
  propertyName: string;
  tenantName: string;
  code: string;
};

export async function seed(
  client: Client,
  deps: { hmacKey: string },
): Promise<IssuedCode[]> {
  faker.seed(FAKER_SEED);

  // 物件とテナントを別々に用意してから、それぞれ 1 つの INSERT で入れる（DB との往復を減らす）
  const properties = Array.from({ length: PROPERTY_COUNT }, (_, p) => ({
    name: `${faker.location.city()}${["第一", "第二", "第三"][p]}ビル`,
    emergencyTel: `03-${faker.string.numeric(4)}-${faker.string.numeric(4)}`,
    officeTel: `03-${faker.string.numeric(4)}-${faker.string.numeric(4)}`,
  }));
  const tenants = properties.flatMap((property) =>
    Array.from({ length: TENANTS_PER_PROPERTY }, () => ({
      propertyName: property.name,
      tenantName: faker.company.name(),
      code: generateTenantCode(),
    })),
  );

  await client.query("begin");
  try {
    await client.query("delete from public.tenants");
    await client.query("delete from public.properties");

    const { rows } = await client.query<{ id: string; name: string }>(
      `insert into public.properties (name, emergency_name, emergency_tel, office_name, office_tel)
       select name, '防災センター（24 時間）', emergency_tel, '管理会社 テナント窓口（平日 9:00〜18:00）', office_tel
       from unnest($1::text[], $2::text[], $3::text[]) as t(name, emergency_tel, office_tel)
       returning id, name`,
      [
        properties.map((p) => p.name),
        properties.map((p) => p.emergencyTel),
        properties.map((p) => p.officeTel),
      ],
    );
    const propertyIds = new Map(rows.map((r) => [r.name, r.id]));

    await client.query(
      `insert into public.tenants (property_id, name, code_hmac)
       select * from unnest($1::uuid[], $2::text[], $3::text[])`,
      [
        tenants.map((t) => propertyIds.get(t.propertyName)),
        tenants.map((t) => t.tenantName),
        tenants.map((t) => hashTenantCode(t.code, deps.hmacKey)),
      ],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }

  const issued: IssuedCode[] = tenants.map((t) => ({
    propertyName: t.propertyName,
    tenantName: t.tenantName,
    code: formatTenantCode(t.code),
  }));
  return issued;
}
