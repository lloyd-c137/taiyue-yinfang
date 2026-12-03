/** Quantized gesture summary; never returns touch coordinates. */
export function summarizeSwipe(dx: number, dy: number, elapsedMs: number) {
  const distance = Math.hypot(dx, dy);
  if (distance < 24 || elapsedMs <= 0 || elapsedMs > 5000) return null;
  return {
    direction: Math.abs(dy) >= Math.abs(dx) ? (dy < 0 ? 'up' : 'down') : (dx < 0 ? 'left' : 'right'),
    angleDegrees: Math.round(Math.atan2(Math.abs(dx), Math.abs(dy)) * 180 / Math.PI / 5) * 5,
    distancePixels: Math.min(2000, Math.round(distance / 10) * 10),
    speedPixelsPerSecond: Math.min(5000, Math.round(distance / elapsedMs * 1000 / 50) * 50),
  };
}

/** A vertical, fast upward swipe is only a weak skip proxy. */
export function isQuickUpSwipe(summary: NonNullable<ReturnType<typeof summarizeSwipe>>): boolean {
  return summary.direction === 'up' && summary.angleDegrees <= 30 && summary.speedPixelsPerSecond >= 600;
}
