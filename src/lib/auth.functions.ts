import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ConfirmSignUpCommand, InitiateAuthCommand, ResendConfirmationCodeCommand, RevokeTokenCommand, SignUpCommand } from "@aws-sdk/client-cognito-identity-provider";
import { getCookie } from "@tanstack/react-start/server";
import { REFRESH_COOKIE, clearSessionCookies, cognitoClient, cognitoConfig, readSession, sessionFromIdToken, setSessionCookies } from "@/server/session";

export type PublicSession = { userId: string; email: string; username: string; isAdmin: boolean; isEditor: boolean };

const email = z.string().trim().toLowerCase().email().max(200);
const password = z.string().min(8).max(128);

function explain(e: unknown): Error {
  const name = e instanceof Error ? e.name : "";
  const map: Record<string, string> = {
    NotAuthorizedException: "פרטי ההתחברות אינם נכונים.",
    UserNotFoundException: "פרטי ההתחברות אינם נכונים.",
    UsernameExistsException: "כתובת האימייל כבר רשומה. נסו להתחבר.",
    InvalidPasswordException: "הסיסמה חלשה מדי — לפחות 8 תווים, כולל אותיות קטנות ומספרים.",
    CodeMismatchException: "קוד האימות שגוי.",
    ExpiredCodeException: "הקוד פג תוקף. בקשו קוד חדש.",
    LimitExceededException: "יותר מדי ניסיונות. נסו שוב מאוחר יותר.",
    TooManyRequestsException: "יותר מדי ניסיונות. נסו שוב מאוחר יותר.",
  };
  if (!map[name]) console.error("Cognito error", e);
  return new Error(map[name] ?? "הפעולה נכשלה.");
}

export const getSession = createServerFn({ method: "GET" }).handler(async (): Promise<PublicSession | null> => readSession());

export const signIn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ email, password }).parse(d))
  .handler(async ({ data }): Promise<{ status: "ok"; session: PublicSession } | { status: "confirm" }> => {
    try {
      const out = await cognitoClient().send(new InitiateAuthCommand({ AuthFlow: "USER_PASSWORD_AUTH", ClientId: cognitoConfig().clientId, AuthParameters: { USERNAME: data.email, PASSWORD: data.password } }));
      const idToken = out.AuthenticationResult?.IdToken;
      if (!idToken) throw new Error("no token");
      setSessionCookies({ idToken, refreshToken: out.AuthenticationResult?.RefreshToken });
      const session = await sessionFromIdToken(idToken);
      if (!session) throw new Error("issued token failed verification");
      return { status: "ok", session };
    } catch (e) {
      if (e instanceof Error && e.name === "UserNotConfirmedException") return { status: "confirm" };
      throw explain(e);
    }
  });

export const signUp = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ email, password, username: z.string().trim().min(1).max(40) }).parse(d))
  .handler(async ({ data }) => {
    try {
      await cognitoClient().send(new SignUpCommand({ ClientId: cognitoConfig().clientId, Username: data.email, Password: data.password, UserAttributes: [{ Name: "email", Value: data.email }, { Name: "name", Value: data.username }] }));
      return { status: "confirm" as const };
    } catch (e) { throw explain(e); }
  });

export const confirmSignUp = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ email, code: z.string().trim().regex(/^\d{4,10}$/) }).parse(d))
  .handler(async ({ data }) => {
    try {
      await cognitoClient().send(new ConfirmSignUpCommand({ ClientId: cognitoConfig().clientId, Username: data.email, ConfirmationCode: data.code }));
      return { ok: true as const };
    } catch (e) { throw explain(e); }
  });

export const resendCode = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ email }).parse(d))
  .handler(async ({ data }) => {
    try {
      await cognitoClient().send(new ResendConfirmationCodeCommand({ ClientId: cognitoConfig().clientId, Username: data.email }));
      return { ok: true as const };
    } catch (e) { throw explain(e); }
  });

export const signOut = createServerFn({ method: "POST" }).handler(async () => {
  const refresh = getCookie(REFRESH_COOKIE);
  if (refresh) { try { await cognitoClient().send(new RevokeTokenCommand({ ClientId: cognitoConfig().clientId, Token: refresh })); } catch { /* best effort */ } }
  clearSessionCookies();
  return { ok: true as const };
});
