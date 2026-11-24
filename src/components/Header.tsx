'use client';

import { AdjustmentsHorizontalIcon, ArrowRightStartOnRectangleIcon } from '@heroicons/react/24/outline';
import { Icon } from '@astryxdesign/core/Icon';
import { Link } from '@astryxdesign/core/Link';
import { ActionButton } from '@/components/ActionButton';
import { createClient } from '@/lib/supabase/browser';

// 소유자는 onSignOut(로그아웃), 게스트는 onSignIn(로그인) 하나만 준다.
type Props = { onSignOut: () => void; onOpenPresets?: () => void; presetsDisabled?: boolean; onSignIn?: never } | { onSignIn: () => void; onSignOut?: never; onOpenPresets?: never; presetsDisabled?: never };

export function Header({ onSignOut, onOpenPresets, presetsDisabled = false, onSignIn }: Props) {
  async function signOut() {
    try { await createClient().auth.signOut({ scope: 'local' }); }
    finally { onSignOut?.(); }
  }
  return <header className="site-header">
    <Link href="/" color="primary" type="inherit" className="wordmark"><img src="/filmstrip-logo.svg" alt="" width={20} height={20} />filmstrip.</Link>
    <span className="header-actions">
      {onOpenPresets && <ActionButton label="프리셋" variant="ghost" isDisabled={presetsDisabled} icon={<Icon icon={AdjustmentsHorizontalIcon} />} onClick={onOpenPresets} />}
      {onSignIn
        ? <ActionButton label="로그인" variant="ghost" clickAction={onSignIn} />
        : <ActionButton label="로그아웃" variant="ghost" icon={<Icon icon={ArrowRightStartOnRectangleIcon} />} clickAction={signOut} />}
    </span>
  </header>;
}
