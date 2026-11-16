export interface Camera {
  id: string;
  brand: string;
  model: string;
  lens: string;
  logoId?: string;
}

export interface Film {
  id: string;
  brand: string;
  name: string;
  iso: number;
  logoId?: string;
}

export interface StoredLogo {
  id: string;
  blob: Blob;
  sourceUrl: string;
  title: string;
}

export interface PresetData {
  cameras: Camera[];
  films: Film[];
  logos: StoredLogo[];
}

export const SEED_CAMERAS: Camera[] = [
  { id: 'seed-kyocera-samurai', brand: 'Kyocera', model: 'Samurai', lens: '25-75mm F3.5-4.3' },
  { id: 'seed-minolta-af-e', brand: 'Minolta', model: 'AF-E', lens: '35mm F3.5' },
  { id: 'seed-pentax-zoom-280-p', brand: 'Pentax', model: 'Zoom 280-P', lens: '28-80mm F3.5-8' },
  { id: 'seed-minolta-capios-140', brand: 'Minolta', model: 'Capios 140', lens: '38-140mm F3.5-9.4' },
];
