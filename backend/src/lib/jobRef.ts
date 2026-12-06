/** Human-readable job reference. Each track has its own serial series, so the prefix keeps them apart. */
const PREFIX: Record<string, string> = { regular: 'R', special: 'S', petty: 'P' }

export const jobRef = (track: string, serialNo: number): string => `${PREFIX[track] ?? 'J'}-${serialNo}`
