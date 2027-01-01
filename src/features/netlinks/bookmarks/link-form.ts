export enum LinkFormKind {
  CLOSED = "closed",
  NEW = "new",
  EDIT = "edit"
}

/** The one link form the grid has open. Each opening is its own object, so a late answer can tell it was replaced. */
export type LinkForm =
  | { kind: LinkFormKind.CLOSED }
  | {
      kind: LinkFormKind.NEW;
      category: string;
    }
  | {
      kind: LinkFormKind.EDIT;
      bookmarkId: string;
    };
