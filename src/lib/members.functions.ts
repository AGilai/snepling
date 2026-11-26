import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { AdminAddUserToGroupCommand, AdminGetUserCommand, AdminListGroupsForUserCommand, AdminRemoveUserFromGroupCommand, ListUsersCommand, ListUsersInGroupCommand } from '@aws-sdk/client-cognito-identity-provider';
import { requireAuth } from '@/lib/auth-middleware';
import { requireAdmin } from '@/lib/roles';
import { cognitoClient, cognitoConfig } from '@/server/session';

const attr = (attrs: { Name?: string | undefined; Value?: string | undefined }[] | undefined, name: string) => attrs?.find((a) => a.Name === name)?.Value ?? '';

async function groupMemberIds(group: 'admin' | 'editor'): Promise<Set<string>> {
  const ids = new Set<string>(); let token: string | undefined;
  do {
    const out = await cognitoClient().send(new ListUsersInGroupCommand({ UserPoolId: cognitoConfig().userPoolId, GroupName: group, Limit: 60, NextToken: token }));
    for (const u of out.Users ?? []) ids.add(attr(u.Attributes, 'sub') || u.Username || '');
    token = out.NextToken;
  } while (token);
  return ids;
}

export const listMembers = createServerFn({ method: 'GET' }).middleware([requireAuth]).inputValidator((d) => z.object({ page: z.number().int().min(1).max(100000) }).parse(d)).handler(async ({ data, context }) => {
  requireAdmin(context);
  const PER_PAGE = 50; let token: string | undefined; let out;
  try {
    for (let p = 1; p <= data.page; p++) {
      out = await cognitoClient().send(new ListUsersCommand({ UserPoolId: cognitoConfig().userPoolId, Limit: PER_PAGE, PaginationToken: token }));
      token = out.PaginationToken;
      if (!token && p < data.page) { out = undefined; break; }
    }
  } catch { throw new Error('טעינת הנרשמים נכשלה.'); }
  const [admins, editors] = await Promise.all([groupMemberIds('admin'), groupMemberIds('editor')]);
  const users = (out?.Users ?? []).map((u) => {
    const id = attr(u.Attributes, 'sub') || u.Username || '';
    return { id, isAdmin: admins.has(id), isEditor: editors.has(id), username: attr(u.Attributes, 'name').slice(0, 200), email: attr(u.Attributes, 'email'), created_at: u.UserCreateDate?.toISOString() ?? '', confirmed: u.UserStatus === 'CONFIRMED', last_sign_in_at: null as string | null };
  });
  return { users, total: (data.page - 1) * PER_PAGE + users.length + (token ? 1 : 0) };
});

export const setEditorRole = createServerFn({ method: 'POST' }).middleware([requireAuth]).inputValidator((d) => z.object({ userId: z.string().uuid(), enabled: z.boolean() }).parse(d)).handler(async ({ data, context }) => {
  requireAdmin(context);
  const pool = cognitoConfig().userPoolId; const c = cognitoClient();
  try { await c.send(new AdminGetUserCommand({ UserPoolId: pool, Username: data.userId })); } catch { throw new Error('המשתמש לא נמצא.'); }
  const groups = await c.send(new AdminListGroupsForUserCommand({ UserPoolId: pool, Username: data.userId }));
  if ((groups.Groups ?? []).some((g) => g.GroupName === 'admin')) throw new Error('לא ניתן לשנות הרשאת מנהל כאן.');
  try {
    await c.send(data.enabled ? new AdminAddUserToGroupCommand({ UserPoolId: pool, Username: data.userId, GroupName: 'editor' }) : new AdminRemoveUserFromGroupCommand({ UserPoolId: pool, Username: data.userId, GroupName: 'editor' }));
  } catch { throw new Error('עדכון ההרשאה נכשל.'); }
  return { ok: true };
});
