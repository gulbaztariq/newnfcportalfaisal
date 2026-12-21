/* Client mirror of server/src/services/permissions.js (the server is the real gate; this only hides menu items) */
export function can(user, key) {
  if (!user) return false;
  const list = user.permissions;
  if (list === null || list === undefined) return true;
  const [mod, action] = key.split('.');
  const A = ['view', 'add', 'edit', 'delete'];
  if (list.includes(`${mod}.manage`) || list.includes(key)) return true;
  if (action === 'view') return A.some((a) => list.includes(`${mod}.${a}`));
  if (action === 'manage') return A.every((a) => list.includes(`${mod}.${a}`));
  return false;
}
