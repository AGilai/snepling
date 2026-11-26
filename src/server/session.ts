/**
 * Server-only sign-in session. Cognito tokens live in httpOnly cookies; roles come from the
 * `cognito:groups` claim (groups "admin" and "editor"), so no database call is needed per request.
 * A role change therefore takes effect when the ID token is refreshed (at most an hour).
 */
import { CognitoIdentityProviderClient, InitiateAuthCommand } from "@aws-sdk/client-cognito-identity-provider";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { getCookie, setCookie, deleteCookie } from "@tanstack/react-start/server";

export type Session = { userId: string; email: string; username: string; isAdmin: boolean; isEditor: boolean };

export const ID_COOKIE = "sn_id";
export const REFRESH_COOKIE = "sn_rt";
const THIRTY_DAYS = 60 * 60 * 24 * 30;

export function claimsToSession(claims: Record<string, unknown>): Session {
  const groups = Array.isArray(claims["cognito:groups"]) ? (claims["cognito:groups"] as unknown[]).map(String) : [];
  const email = String(claims["email"] ?? "");
  const name = String(claims["name"] ?? "").trim().slice(0, 100);
  return { userId: String(claims["sub"] ?? ""), email, username: name || email.split("@")[0] || "", isAdmin: groups.includes("admin"), isEditor: groups.includes("editor") };
}

export function cookieOptions(maxAge: number) {
  return { httpOnly: true, secure: process.env["NODE_ENV"] === "production", sameSite: "lax" as const, path: "/", maxAge };
}

export function cognitoConfig() {
  const userPoolId = process.env["COGNITO_USER_POOL_ID"];
  const clientId = process.env["COGNITO_CLIENT_ID"];
  if (!userPoolId || !clientId) throw new Error("COGNITO_USER_POOL_ID / COGNITO_CLIENT_ID are not set");
  return { userPoolId, clientId, region: process.env["AWS_REGION"] ?? userPoolId.split("_")[0]! };
}

let cognito: CognitoIdentityProviderClient | undefined;
export const cognitoClient = () => (cognito ??= new CognitoIdentityProviderClient({ region: cognitoConfig().region }));

let verifier: ReturnType<typeof CognitoJwtVerifier.create> | undefined;
async function verifyIdToken(token: string): Promise<Record<string, unknown> | null> {
  const { userPoolId, clientId } = cognitoConfig();
  verifier ??= CognitoJwtVerifier.create({ userPoolId, clientId, tokenUse: "id" });
  try { return (await verifier.verify(token)) as unknown as Record<string, unknown>; } catch { return null; }
}

/** The session for a freshly issued ID token (cookies set in this same response are not yet readable from the request). */
export async function sessionFromIdToken(token: string): Promise<Session | null> {
  const claims = await verifyIdToken(token);
  return claims ? claimsToSession(claims) : null;
}

/** Stores the tokens of a successful sign-in. */
export function setSessionCookies(tokens: { idToken: string; refreshToken?: string | undefined }) {
  setCookie(ID_COOKIE, tokens.idToken, cookieOptions(THIRTY_DAYS));
  if (tokens.refreshToken) setCookie(REFRESH_COOKIE, tokens.refreshToken, cookieOptions(THIRTY_DAYS));
}
export function clearSessionCookies() {
  deleteCookie(ID_COOKIE, { path: "/" });
  deleteCookie(REFRESH_COOKIE, { path: "/" });
}

/** The signed-in user of the current request, or null. Refreshes an expired ID token with the refresh cookie. */
export async function readSession(): Promise<Session | null> {
  const id = getCookie(ID_COOKIE);
  if (id) {
    const claims = await verifyIdToken(id);
    if (claims) return claimsToSession(claims);
  }
  const refresh = getCookie(REFRESH_COOKIE);
  if (!refresh) return null;
  try {
    const { clientId } = cognitoConfig();
    const out = await cognitoClient().send(new InitiateAuthCommand({ AuthFlow: "REFRESH_TOKEN_AUTH", ClientId: clientId, AuthParameters: { REFRESH_TOKEN: refresh } }));
    const idToken = out.AuthenticationResult?.IdToken;
    if (!idToken) return null;
    const claims = await verifyIdToken(idToken);
    if (!claims) return null;
    setSessionCookies({ idToken });
    return claimsToSession(claims);
  } catch {
    clearSessionCookies();
    return null;
  }
}
