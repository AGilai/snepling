import { createMiddleware } from "@tanstack/react-start";

/** Server-function middleware: rejects requests without a valid session and adds `userId` and `session` to the context.
 *  The server code is imported inside the callback so it never reaches the browser bundle. */
export const requireAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const { readSession } = await import("@/server/session");
  const session = await readSession();
  if (!session) throw new Error("Unauthorized");
  return next({ context: { userId: session.userId, session } });
});
