import type { Model } from './model';
import type { Recipe } from '../../lib/nutritionApi';
export function mount(
  host: HTMLElement,
  data: Model['data'],
  actions: Model['actions'] & {
    navigation: Record<string, unknown>;
    onDate: (d: string) => void;
    viewDay: (d: string) => void;
    inPeriod: (d: string) => boolean;
    log: (r: Recipe, q: number, slot: string) => void;
    find: (r: Recipe) => void;
  },
): () => void;
