import type { createJobServer, JobRequest, JobResponse } from '../render/swatchjob';

/** 布样的后台任务。Worker 不可用时按需加载同一套算法，在主线程执行。 */
export class ClothJobs {
  private worker: Worker | null | undefined;
  private local: ReturnType<typeof createJobServer> | null = null;
  private generation = 0;

  constructor(
    private readonly receive: (reply: JobResponse) => void,
    private readonly retry: () => void,
    private readonly failed: (req: JobRequest) => void,
  ) {}

  /** 停掉正在收紧的任务，让旧线程和延迟加载的回调都不能再提交。 */
  cancel(): void {
    this.generation++;
    if (this.worker) {
      this.worker.terminate();
      this.worker = undefined;
    }
    this.local?.cancel();
  }

  post(req: JobRequest): void {
    if (this.worker === undefined) {
      try {
        const worker = new Worker(new URL('../render/swatch.worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (e: MessageEvent<JobResponse>) => {
          if (this.worker === worker) this.receive(e.data);
        };
        const broken = (e: Event): void => {
          e.preventDefault();
          if (this.worker !== worker) return;
          worker.terminate();
          this.worker = null;
          this.retry();
        };
        worker.onerror = broken;
        worker.onmessageerror = broken;
        this.worker = worker;
      } catch {
        this.worker = null;
      }
    }
    if (this.worker) {
      this.worker.postMessage(req);
      return;
    }

    const generation = this.generation;
    import('../render/swatchjob')
      .then((m) => {
        if (generation !== this.generation) return;
        this.local ??= m.createJobServer((res) => {
          const current = this.generation;
          window.setTimeout(() => {
            if (current === this.generation) this.receive(res);
          }, 0);
        });
        this.local.handle(req);
      })
      .catch(() => {
        if (generation === this.generation) this.failed(req);
      });
  }
}
