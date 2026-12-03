export function canClearPendingAttendance(startVersion: number, currentVersion: number): boolean {
  return startVersion === currentVersion;
}
