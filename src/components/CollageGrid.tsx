'use client';

import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { collageLinearLayoutPages, type LinearValue } from '@/lib/layouts/collage';
import type { LayoutPhoto } from '@/lib/layouts/types';

interface Props { pages: LayoutPhoto[][]; renderPhoto: (id: string) => ReactNode }

type Edge = 'l' | 't' | 'w' | 'h';
// CSS 변수 이름: --<d|m>-<l|t|w|h|gh>-<a|c>. 실제 좌표는 globals.css가 calc(a × 100cqw + c px)로 계산한다.
function linearVars(prefix: 'd' | 'm', edge: Edge | 'gh', value: LinearValue): Record<string, string> {
  return { [`--${prefix}-${edge}-a`]: String(Number(value.a.toFixed(8))), [`--${prefix}-${edge}-c`]: String(Number(value.c.toFixed(4))) };
}

// 격자는 JS로 폭을 재지 않는다 — 데스크톱·폰 두 벌의 계수를 칸마다 넣고 CSS(컨테이너 폭·미디어쿼리)가 좌표를 정한다.
// 그래서 서버 HTML에서부터 칸 비율·위치가 맞고, 창 폭이 바뀌어도 배치는 그대로 비례해 따라간다.
export function CollageGrid({ pages, renderPhoto }: Props) {
  const layout = useMemo(() => {
    const desktop = collageLinearLayoutPages(pages, false);
    const mobile = collageLinearLayoutPages(pages, true);
    return { desktop, mobile: mobile.height, mobileBoxes: new Map(mobile.boxes.map((box) => [box.id, box])) };
  }, [pages]);
  const gridStyle = { ...linearVars('d', 'gh', layout.desktop.height), ...linearVars('m', 'gh', layout.mobile) } as CSSProperties;
  return <div className="collage-grid" style={gridStyle}>
    <div className="collage-sizer" aria-hidden="true" />
    {layout.desktop.boxes.map((box) => {
      const mobile = layout.mobileBoxes.get(box.id);
      if (!mobile) return null;
      const style = {
        ...linearVars('d', 'l', box.left), ...linearVars('d', 't', box.top), ...linearVars('d', 'w', box.width), ...linearVars('d', 'h', box.height),
        ...linearVars('m', 'l', mobile.left), ...linearVars('m', 't', mobile.top), ...linearVars('m', 'w', mobile.width), ...linearVars('m', 'h', mobile.height),
      } as CSSProperties;
      return <div key={box.id} className="collage-photo" style={style}>{renderPhoto(box.id)}</div>;
    })}
  </div>;
}
