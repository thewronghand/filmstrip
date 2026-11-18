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
