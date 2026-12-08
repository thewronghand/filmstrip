import type { CSSProperties } from 'react';

/**
 * 타자기 연출용 — 글자를 한 글자씩 span으로 나눠 번호(--char, from부터)를 붙인다. 언제·얼마 간격으로 찍힐지는 커버 CSS가 정한다.
 * 화면 읽기 프로그램에는 한 글자씩 읽히지 않게 숨기므로, 부르는 쪽이 온전한 문장을 visually-hidden으로 함께 둔다.
 */
export function Typed({ text, from = 0, className }: { text: string; from?: number; className?: string }) {
  return <span aria-hidden="true">
    {Array.from(text, (char, position) => <span key={position} className={className} style={{ '--char': from + position } as CSSProperties}>{char}</span>)}
  </span>;
}
