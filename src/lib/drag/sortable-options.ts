export interface SortableMove {
  id: string;
  fromKey: string;
  toKey: string;
  toIndex: number;
}

export interface SortableOptions {
  ids: string[];
  onReorder: (ids: string[]) => void;
  /** Containers naming the same group hand items to each other. */
  group?: string;
  /** Comes back on a move as `fromKey` or `toKey`. */
  groupKey?: string;
  onMove?: (move: SortableMove) => void;
  handle?: string;
  disabled?: boolean;
}
