import 'server-only';
import { isAllowedUser } from '@/lib/supabase/allowed';
import { createClient } from '@/lib/supabase/server';

export async function getAuthorizedUser() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { status: 401 as const };
  if (!isAllowedUser(user)) {
    await supabase.auth.signOut({ scope: 'local' });
    return { status: 403 as const };
  }
  return { status: 200 as const, user };
}
