/** 只保留最近 120 个样本。帧间隔只连接连续播放或过渡中的帧。 */
class History {
  private readonly values: number[] = [];

  record(ms: number): void {
    this.values.push(ms);
    if (this.values.length > 120) this.values.shift();
  }

  average(): number {
    return this.values.reduce((sum, v) => sum + v, 0) / Math.max(1, this.values.length);
  }

  percentile(p: number): number {
    const sorted = [...this.values].sort((a, b) => a - b);
    return sorted[Math.ceil(p * sorted.length) - 1] ?? 0;
  }
}

export class RenderMetrics {
  readonly model = new History();
  readonly mesh = new History();
  readonly draw = new History();
  readonly labels = new History();
  private readonly intervals = new History();
  private readonly frames: number[] = [];
  private previous: number | null = null;
  private total = 0;

  rendered(now: number): void {
    this.total++;
    if (this.previous !== null) this.intervals.record(now - this.previous);
    this.previous = now;
    this.frames.push(now);
    this.fps(now);
  }

  idle(): void {
    this.previous = null;
  }

  suspend(): void {
    this.idle();
    this.frames.length = 0;
  }

  fps(now: number): number {
    while (this.frames.length && now - (this.frames[0] as number) >= 1000) this.frames.shift();
    return this.frames.length;
  }

  timings() {
    return {
      frames: this.total,
      modelMs: this.model.average(),
      meshMs: this.mesh.average(),
      drawMs: this.draw.average(),
      labelMs: this.labels.average(),
      frameP50: this.intervals.percentile(0.5),
      frameP95: this.intervals.percentile(0.95),
    };
  }
}
