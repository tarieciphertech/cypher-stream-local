export type MediaType = 'film' | 'series';

export interface Episode {
  id: string;
  label: string;
  source: string;
  duration?: string;
}

export interface Title {
  id: string;
  slug?: string;
  name: string;
  eyebrow: string;
  year: number;
  rating: string;
  duration: string;
  type: MediaType;
  genres: string[];
  description: string;
  poster: string;
  backdrop: string;
  accent: string;
  playbackSource?: string;
  episodes?: Episode[];
  progress?: number;
  hasLocalPlayback?: boolean;
  badge?: string;
  featured?: boolean;
}
