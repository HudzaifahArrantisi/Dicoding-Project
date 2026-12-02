import { describe, expect, it } from "bun:test";
import { cookieToken, getAuthUser, sessionCookie, validCsrf } from "../src/plugins/auth";

describe("session boundary", () => {
  it("does not authenticate an old bearer token without a session cookie", async () => {
    expect(await getAuthUser({ authorization: "Bearer old-or-forged-token" })).toBeNull();
  });

  it("requires a matching CSRF header for mutations", () => {
    const expected = "a".repeat(43);
    expect(validCsrf({}, expected)).toBe(false);
    expect(validCsrf({ "x-csrf-token": "b".repeat(43) }, expected)).toBe(false);
    expect(validCsrf({ "x-csrf-token": expected }, expected)).toBe(true);
  });

  it("marks the session cookie as HttpOnly and SameSite Strict", () => {
    const cookie = sessionCookie("a".repeat(43));
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Path=/");
  });

  it("uses plain HTTP session cookie on local network HTTP requests", () => {
    const req = new Request("http://127.0.0.1:3001/auth/login", {
      headers: { origin: "http://192.168.1.25:3000" },
    });
    const cookie = sessionCookie("a".repeat(43), { request: req });
    expect(cookie.startsWith("daisuki_session=")).toBe(true);
    expect(cookie).not.toContain("Secure");
    expect(cookie).toContain("HttpOnly");
  });

  it("uses __Host- Secure session cookie on HTTPS requests", () => {
    const req = new Request("https://api.daisuki.my.id/v1/auth/login", {
      headers: { origin: "https://daisuki.my.id", "x-forwarded-proto": "https" },
    });
    const cookie = sessionCookie("a".repeat(43), { request: req });
    expect(cookie.startsWith("__Host-daisuki_session=")).toBe(true);
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("HttpOnly");
  });

  it("prefers fresh daisuki_session over stale __Host-daisuki_session on HTTP requests", () => {
    const staleToken = "a".repeat(43);
    const freshToken = "b".repeat(43);
    const httpHeaders = {
      origin: "http://localhost:3000",
      cookie: `__Host-daisuki_session=${staleToken}; daisuki_session=${freshToken}`,
    };
    expect(cookieToken(httpHeaders)).toBe(freshToken);

    const httpsHeaders = {
      origin: "https://daisuki.my.id",
      "x-forwarded-proto": "https",
      cookie: `__Host-daisuki_session=${staleToken}; daisuki_session=${freshToken}`,
    };
    expect(cookieToken(httpsHeaders)).toBe(staleToken);
  });
});
