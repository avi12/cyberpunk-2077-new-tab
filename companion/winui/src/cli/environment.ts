export interface CliOutput {
  line(text: string): void;
}

export interface CliIdentity {
  readonly appName: string;
  readonly version: string;
  readonly isStoreBuild: boolean;
}
