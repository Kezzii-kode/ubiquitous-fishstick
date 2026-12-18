export interface TimeSource {
  /** Monotonic milliseconds. */
  now(): number;
}

export const systemTime: TimeSource = { now: () => performance.now() };

export interface ClockOptions {
  /** Drift larger than this snaps instantly (seeks, track changes). */
  snapThresholdMs?: number;
  /** Fraction of small drift corrected per report, so corrections are not visible jumps. */
  slew?: number;
}

/**
 * Reference clock for lyric synchronization. Between position reports from the audio
 * backend it extrapolates using a monotonic time source, so consumers (the renderer's
 * animation loop) never depend on UI timer intervals.
 */
export class PlaybackClock {
  private anchorPos = 0;
  private anchorAt: number;
  private playing = false;
  private buffering = false;
  private readonly snap: number;
  private readonly slew: number;

  constructor(
    private readonly time: TimeSource = systemTime,
    opts: ClockOptions = {},
  ) {
    this.snap = opts.snapThresholdMs ?? 250;
    this.slew = opts.slew ?? 0.25;
    this.anchorAt = time.now();
  }

  get isRunning(): boolean {
    return this.playing && !this.buffering;
  }

  getPositionMs(): number {
    if (!this.isRunning) return this.anchorPos;
    return this.anchorPos + (this.time.now() - this.anchorAt);
  }

  /** Hard reset: track change or explicit seek. */
  reset(positionMs: number, playing: boolean): void {
    this.anchorPos = Math.max(0, positionMs);
    this.anchorAt = this.time.now();
    this.playing = playing;
  }

  seek(positionMs: number): void {
    this.reset(positionMs, this.playing);
  }

  setPlaying(playing: boolean): void {
    if (playing === this.playing) return;
    // Freeze or resume from the extrapolated position so no time is lost or gained.
    this.anchorPos = this.getPositionMs();
    this.anchorAt = this.time.now();
    this.playing = playing;
  }

  setBuffering(buffering: boolean): void {
    if (buffering === this.buffering) return;
    this.anchorPos = this.getPositionMs();
    this.anchorAt = this.time.now();
    this.buffering = buffering;
  }

  /** Feed an authoritative position from the backend; corrects accumulated drift. */
  report(reportedMs: number): void {
    const predicted = this.getPositionMs();
    const drift = reportedMs - predicted;
    if (!this.isRunning || Math.abs(drift) > this.snap) {
      this.anchorPos = Math.max(0, reportedMs);
    } else {
      this.anchorPos = predicted + drift * this.slew;
    }
    this.anchorAt = this.time.now();
  }
}
