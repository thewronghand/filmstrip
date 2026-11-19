'use client';

import { ArrowRightStartOnRectangleIcon } from '@heroicons/react/24/outline';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Link } from '@astryxdesign/core/Link';
import { createClient } from '@/lib/supabase/browser';

export function Header({ onSignOut }: { onSignOut: () => void }) {
  async function signOut() {
    try { await createClient().auth.signOut({ scope: 'local' }); }
    finally { onSignOut(); }
  }
  return <header className="site-header">
    <Link href="/" color="primary" type="inherit" className="wordmark"><img src="/filmstrip-logo.svg" alt="" width={20} height={20} />filmstrip.</Link>
    <span style={{ marginLeft: 'auto' }}><IconButton label="로그아웃" tooltip="로그아웃" variant="ghost" icon={<Icon icon={ArrowRightStartOnRectangleIcon} />} clickAction={signOut} /></span>
  </header>;
}
