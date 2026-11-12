export interface EdgeProfile {
  directory: string;
  name: string;
}

/** A choice is only offered where there is more than one profile to choose between */
export function isChoosable(profiles: readonly EdgeProfile[]) {
  return profiles.length > 1;
}
