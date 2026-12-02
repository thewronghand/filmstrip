import type { SyntheticEvent } from 'react';

// 서버 HTML의 <img>는 하이드레이션 전에 이미 다 받아질 수 있고, 그러면 React가 load/error 이벤트를 놓친다.
// ref에서 complete를 한 번 더 확인해 같은 처리를 하고, 이벤트와 겹쳐 두 번 부르지 않도록 요소·주소마다 한 번만 처리한다.
const settled = new WeakMap<HTMLImageElement, string>();

function once(image: HTMLImageElement, run: () => void): void {
  const source = image.getAttribute('src') ?? '';
  if (settled.get(image) === source) return;
  settled.set(image, source);
  run();
}

export function imageLoadHandlers(onLoad: (image: HTMLImageElement) => void, onError: () => void) {
  return {
    ref: (image: HTMLImageElement | null) => {
      if (!image || !image.complete || !image.getAttribute('src')) return;
      if (image.naturalWidth > 0) once(image, () => onLoad(image));
      else once(image, onError);
    },
    onLoad: (event: SyntheticEvent<HTMLImageElement>) => { const image = event.currentTarget; once(image, () => onLoad(image)); },
    onError: (event: SyntheticEvent<HTMLImageElement>) => once(event.currentTarget, onError),
  };
}
