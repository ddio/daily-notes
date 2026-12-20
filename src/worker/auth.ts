import { createRemoteJWKSet, jwtVerify } from "jose";
import type { JWTVerifyGetKey } from "jose";

export type AuthEnv = {
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  OWNER_EMAIL: string;
  DEV_NO_AUTH?: string;
};

const keySets = new Map<string, JWTVerifyGetKey>();

function accessKeys(teamDomain: string): JWTVerifyGetKey {
  let keys = keySets.get(teamDomain);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    keySets.set(teamDomain, keys);
  }
  return keys;
}

function tokenFrom(request: Request): string | null {
  const header = request.headers.get("cf-access-jwt-assertion");
  if (header) return header;
  const cookie = request.headers.get("cookie") ?? "";
  return /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(cookie)?.[1] ?? null;
}

/**
 * 確認這個請求來自登入的本人，回傳 email；不是就回傳 null。
 *
 * 登入本身由 Cloudflare Access 在最前面處理（email 一次性驗證碼）。這裡再驗一次 Access 簽發的 JWT，
 * 萬一 Access 的設定被改壞或被繞過，Worker 自己仍然會擋。
 * 設定不完整時一律拒絕，不會因為漏設而變成公開。
 */
export async function authenticate(
  request: Request,
  env: AuthEnv,
  getKey?: JWTVerifyGetKey, // 測試時注入金鑰用
): Promise<string | null> {
  const host = new URL(request.url).hostname;
  const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  // 本機開發：只有在本機位址、且明確設了 DEV_NO_AUTH 才放行
  if (local && env.DEV_NO_AUTH === "1") return env.OWNER_EMAIL || "dev@localhost";

  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || !env.OWNER_EMAIL) return null;

  const token = tokenFrom(request);
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getKey ?? accessKeys(env.ACCESS_TEAM_DOMAIN), {
      issuer: `https://${env.ACCESS_TEAM_DOMAIN}`,
      audience: env.ACCESS_AUD,
      algorithms: ["RS256"],
    });
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
    return email && email === env.OWNER_EMAIL.toLowerCase() ? email : null;
  } catch {
    return null;
  }
}
