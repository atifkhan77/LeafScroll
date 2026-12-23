export const PILLARS = {
  phil: 'Philosophy',
  psych: 'Psychology',
  hist: 'History',
  sci: 'Science & Systems',
  econ: 'Economics & Markets',
  lit: 'Literature & Art',
  strat: 'Strategy & Power',
  tech: 'Technology & AI',
} as const;
export type Pillar = keyof typeof PILLARS;
export const PILLAR_IDS = Object.keys(PILLARS) as Pillar[];

export interface Quiz { question: string; options: string[]; answerIndex: number }
export type TakeTag = 'contradiction' | 'nuance' | 'book-link' | 'example';
export interface Take { id: string; cardId: string; tag: TakeTag; body: string; by: string; helpful: number; at: number; mine?: boolean }

export interface Card {
  id: string;
  bookId: string;
  pillar: Pillar;
  title: string;
  core: string;
  mechanism?: string;
  example?: string;
  tags: string[];
  /** Everyday situations the idea helps with, for Ask your tree. */
  when?: string[];
  quiz?: Quiz;
  chapter: number;
  order: number;
  engine: 'seed' | 'local' | 'claude' | 'shared';
  /** The reader changed its title or text on this device. */
  edited?: boolean;
}
export interface Book {
  id: string;
  title: string;
  author: string;
  pillar: Pillar;
  fingerprint: string;
  source: 'seed' | 'upload' | 'shared';
  status: 'processing' | 'ready' | 'failed';
  error?: string;
  engine?: 'local' | 'claude';
  addedAt: number;
  published?: boolean;
}
export interface TreeNode { cardId: string; plantedAt: number; nextReviewAt: number | null; stage: number; takeId?: string; /** The reader's own note, 140 characters at most. Private: never shared or shown to others. */ graft?: string }
/** A named connection between two planted leaves from different books. `id` comes from vineId(a, b). Private. */
export interface Vine { id: string; a: string; b: string; tag: string; name: string; at: number }

export interface EngineConfig { mode: 'local' | 'claude'; key?: string; model?: string }

export interface Section { title: string; chapter: number; blocks: { h?: boolean; t: string }[] }

export type ToWorker =
  | { type: 'ingest'; job: string; name: string; buf: ArrayBuffer; engine: EngineConfig }
  | { type: 'go'; job: string }
  | { type: 'cancel'; job: string };
export type FromWorker =
  | { type: 'meta'; job: string; book: Book }
  | { type: 'cards'; job: string; cards: Card[] }
  | { type: 'progress'; job: string; done: number; label: string; cost?: number }
  | { type: 'done'; job: string; pillar: Pillar; ms: number; note?: string; cost?: number }
  | { type: 'error'; job: string; message: string };
