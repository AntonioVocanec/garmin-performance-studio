// Both the chart archive and its derived rest evidence have the same two-minute lifetime.
const ttl = 120_000
export function chartReadTime() {
  return { wall: Date.now(), elapsed: performance.now() }
}
export function chartReadIsFresh(time: ReturnType<typeof chartReadTime>) {
  const wallAge = Date.now() - time.wall, elapsedAge = performance.now() - time.elapsed
  return wallAge >= 0 && elapsedAge >= 0 && wallAge < ttl && elapsedAge < ttl
}