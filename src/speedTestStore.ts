// Legacy backup validation only.
export type SpeedMetrics = { downloadMbps: number | null; uploadMbps: number | null; latencyMs: number | null; jitterMs: number | null };
export type SpeedResult = SpeedMetrics & { downloadMbps: number; uploadMbps: number; latencyMs: number; testedAt: number };

export function isSpeedResult(value: unknown): value is SpeedResult {
  if (!value || typeof value !== "object") return false;
  const result = value as Partial<SpeedResult>;
  const valid = (entry: unknown, positive = false) => typeof entry === "number" && Number.isFinite(entry) && (positive ? entry > 0 : entry >= 0);
  return valid(result.downloadMbps, true) && valid(result.uploadMbps, true) && valid(result.latencyMs) &&
    (result.jitterMs === null || valid(result.jitterMs)) && valid(result.testedAt, true) && result.testedAt! <= 8.64e15;
}
