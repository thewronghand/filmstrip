'use client';

import { AdjustmentsHorizontalIcon, ArrowRightStartOnRectangleIcon } from '@heroicons/react/24/outline';
import { Icon } from '@astryxdesign/core/Icon';
import { Link } from '@astryxdesign/core/Link';
import { ActionButton } from '@/components/ActionButton';
import { createClient } from '@/lib/supabase/browser';

// 로그인한 사람은 onSignOut(로그아웃), 비로그인 게스트는 onSignIn(로그인) 하나만 준다.
// myAlbumHref: 다른 사람 페이지를 보는 로그인한 계정의 자기 앨범 주소('내 앨범'). homeHref: 로고가 가리키는 이 앨범의 주소.
type Props = { homeHref?: string } & (
  | { onSignOut: () => void; onOpenPresets?: () => void; presetsDisabled?: boolean; myAlbumHref?: string | null; onSignIn?: never }
  | { onSignIn: () => void; onSignOut?: never; onOpenPresets?: never; presetsDisabled?: never; myAlbumHref?: never });

export function Header({ homeHref = '/', onSignOut, onOpenPresets, presetsDisabled = false, myAlbumHref, onSignIn }: Props) {
  async function signOut() {
    try { await createClient().auth.signOut({ scope: 'local' }); }
    finally { onSignOut?.(); }
  }
  return <header className="site-header">
    <Link href={homeHref} color="primary" type="inherit" className="wordmark"><img src="/filmstrip-logo.svg" alt="" width={20} height={20} />filmstrip.</Link>
    <span className="header-actions">
      {myAlbumHref && <ActionButton label="내 앨범" variant="ghost" href={myAlbumHref} />}
      {onOpenPresets && <ActionButton label="프리셋" variant="ghost" isDisabled={presetsDisabled} icon={<Icon icon={AdjustmentsHorizontalIcon} />} onClick={onOpenPresets} />}
      {onSignIn
        ? <ActionButton label="로그인" variant="ghost" clickAction={onSignIn} />
        : <ActionButton label="로그아웃" variant="ghost" icon={<Icon icon={ArrowRightStartOnRectangleIcon} />} clickAction={signOut} />}
    </span>
  </header>;
}
