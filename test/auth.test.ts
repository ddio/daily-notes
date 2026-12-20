import { test } from "node:test";
import assert from "node:assert/strict";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { authenticate } from "../src/worker/auth.ts";

const env = {
  ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com",
  ACCESS_AUD: "aud-123",
  OWNER_EMAIL: "me@example.com",
};
const { publicKey, privateKey } = await generateKeyPair("RS256");
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" }] });

function sign(claims: Record<string, unknown>, opts: { aud?: string; iss?: string; exp?: string; key?: CryptoKey } = {}) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(opts.iss ?? `https://${env.ACCESS_TEAM_DOMAIN}`)
    .setAudience(opts.aud ?? env.ACCESS_AUD)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "5m")
    .sign(opts.key ?? privateKey);
}

const req = (token?: string, url = "https://notes.example.com/api/entries") =>
  new Request(url, { headers: token ? { "cf-access-jwt-assertion": token } : {} });

test("本人的有效 token 可以通過", async () => {
  assert.equal(await authenticate(req(await sign({ email: "Me@Example.com" })), env, keys), "me@example.com");
});

test("也接受 CF_Authorization cookie", async () => {
  const token = await sign({ email: "me@example.com" });
  const r = new Request("https://notes.example.com/", { headers: { cookie: `a=b; CF_Authorization=${token}` } });
  assert.equal(await authenticate(r, env, keys), "me@example.com");
});

test("沒有 token 會被擋", async () => {
  assert.equal(await authenticate(req(), env, keys), null);
});

test("別人的 email 會被擋", async () => {
  assert.equal(await authenticate(req(await sign({ email: "other@example.com" })), env, keys), null);
});

test("audience 或 issuer 不對會被擋", async () => {
  assert.equal(await authenticate(req(await sign({ email: "me@example.com" }, { aud: "other" })), env, keys), null);
  assert.equal(
    await authenticate(req(await sign({ email: "me@example.com" }, { iss: "https://evil.example" })), env, keys),
    null,
  );
});

test("過期的 token 會被擋", async () => {
  assert.equal(await authenticate(req(await sign({ email: "me@example.com" }, { exp: "-1m" })), env, keys), null);
});

test("別把金鑰簽的 token 會被擋", async () => {
  const other = await generateKeyPair("RS256");
  assert.equal(
    await authenticate(req(await sign({ email: "me@example.com" }, { key: other.privateKey })), env, keys),
    null,
  );
});

test("設定不完整時一律拒絕", async () => {
  const token = await sign({ email: "me@example.com" });
  assert.equal(await authenticate(req(token), { ...env, ACCESS_AUD: "" }, keys), null);
  assert.equal(await authenticate(req(token), { ...env, OWNER_EMAIL: "" }, keys), null);
});

test("DEV_NO_AUTH 只在本機位址有效", async () => {
  const dev = { ...env, DEV_NO_AUTH: "1" };
  assert.equal(await authenticate(req(undefined, "http://localhost:8787/"), dev, keys), "me@example.com");
  assert.equal(await authenticate(req(undefined, "https://notes.example.com/"), dev, keys), null);
});
