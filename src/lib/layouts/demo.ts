import type { LayoutPhoto } from '@/lib/layouts/types';

export interface DemoPhoto extends LayoutPhoto { label: string; color: string }

const dimensions = [[3, 4], [2, 3], [1, 1], [3, 2], [4, 3], [21, 9], [3, 1]];
const colors = ['#b9a39b', '#8a9e95', '#c7b784', '#889aaf', '#a991a4', '#a9b28f', '#c99a85'];

export function createDemoPhotos(count: number): DemoPhoto[] {
  return Array.from({ length: count }, (_, index) => {
    const [width, height] = dimensions[index % dimensions.length];
    return { id: `demo-${index}`, width, height, label: `${width}:${height}`, color: colors[index % colors.length] };
  });
}
