import { z } from 'zod';
import { allUsers } from '@docksite/db/repositories/users';
import { updateAccountAccess } from '@docksite/db/repositories/accounts';
import { parse, idSchema, checkbox } from '@docksite/utils/validation';
import { reconcileProjectDns } from '@docksite/utils/project-publishing';

export const index = (req, res) => res.render('users', { title: 'Users', users: allUsers() });
export async function update(req, res) {
  const data = parse(
    z.object({ role: z.enum(['owner', 'admin', 'contributor', 'user']), is_active: checkbox }),
    req.body,
  );
  const projects = updateAccountAccess(
    req.user,
    parse(idSchema, req.params.id),
    data.role,
    data.is_active,
  );
  for (const id of projects) await reconcileProjectDns(id);
  res.redirect(`${res.locals.basePath}/users`);
}
