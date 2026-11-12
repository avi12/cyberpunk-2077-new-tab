/** The two builds of the app that ship as an MSIX; both run packaged, so what differs between them lives here */
export const VARIANT = {
  store: "store",
  standalone: "standalone"
} as const;

export type Variant = typeof VARIANT[keyof typeof VARIANT];

/** The file the build writes beside the launcher to say which variant the payload is */
export const VARIANT_FILE_NAME = "variant.json";

/** The package identity and the two execution aliases of a variant, which the manifest and the app both read */
export const VARIANTS = {
  store: {
    packageName: "avi12.CyberpunkJourneys",
    trayAlias: "cyber-journeys-tray.exe",
    hostAlias: "cyber-journeys-host.exe"
  },
  standalone: {
    packageName: "avi12.CyberpunkJourneys.Standalone",
    trayAlias: "cyber-journeys-standalone-tray.exe",
    hostAlias: "cyber-journeys-standalone-host.exe"
  }
} as const;

/** The file the build writes beside the launcher with what a packaged app cannot read from the repository */
export const IDENTITY_FILE_NAME = "identity.json";
