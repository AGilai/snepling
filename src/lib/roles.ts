/** Role checks on the verified session (admin / editor come from the Cognito groups). Pure, so safe to import anywhere. */
export type RoleSession = { userId: string; email: string; username: string; isAdmin: boolean; isEditor: boolean };
export type AuthContext = { userId: string; session: RoleSession };

export function requireAdmin(ctx: AuthContext): void { if (!ctx.session.isAdmin) throw new Error("אין הרשאת מנהל."); }
export function requireSpotEditor(ctx: AuthContext): void { if (!ctx.session.isAdmin && !ctx.session.isEditor) throw new Error("אין הרשאת עריכת נחלים."); }
