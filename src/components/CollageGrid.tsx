'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { COLLAGE_MOBILE_BREAKPOINT, collageLayoutPages } from '@/lib/layouts/collage';
import type { LayoutBox, LayoutPhoto } from '@/lib/layouts/types';

interface Props { pages: LayoutPhoto[][]; renderPhoto: (id: string, box: LayoutBox) => ReactNode }

export function CollageGrid({ pages, renderPhoto }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [measurement, setMeasurement] = useState({ width: 0, mobile: false });

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    function measure() {
      const width = element!.clientWidth;
      const mobile = window.innerWidth < COLLAGE_MOBILE_BREAKPOINT;
      setMeasurement((previous) => previous.width === width && previous.mobile === mobile ? previous : { width, mobile });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  const layout = useMemo(() => collageLayoutPages(pages, measurement.width, measurement.mobile), [pages, measurement]);
  return <div ref={container} className="collage-grid" style={{ height: layout.height, visibility: measurement.width ? 'visible' : 'hidden' }}>
    {layout.boxes.map((box) => <div key={box.id} className="collage-photo" style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>{renderPhoto(box.id, box)}</div>)}
  </div>;
}
