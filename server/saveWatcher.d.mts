export function getCandidateBaseRoots(
  env?: Record<string, string | undefined>,
  platform?: string,
  homeDir?: string,
): string[];

export function discoverSaveDirectories(customRoots?: string[]): string[];
