import { verify } from "otplib";

// 認証アプリのワンタイムコード（API・IPO 契約書「認証」）。otplib の TOTP、30 秒・6 桁・前後 1 ステップまで
const PERIOD_SECONDS = 30;

export type VerifyTotp = (
  secret: string,
  code: string,
  now: Date,
) => Promise<boolean>;

export const verifyTotp: VerifyTotp = async (secret, code, now) => {
  // 数字 6 桁でなければ照合しない（API-09 の Input。それ以外は E-CREDENTIALS）
  if (!/^[0-9]{6}$/.test(code)) return false;
  const result = await verify({
    secret,
    token: code,
    epoch: Math.floor(now.getTime() / 1000),
    epochTolerance: PERIOD_SECONDS,
  });
  return result.valid;
};
