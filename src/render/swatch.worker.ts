import { createJobServer } from './swatchjob';
import type { JobRequest } from './swatchjob';

/** 后台线程：一次布样要算几百毫秒，放在这里免得卡住动画。 */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<JobRequest>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

const server = createJobServer((res, transfer) => scope.postMessage(res, transfer));
scope.onmessage = (e) => server.handle(e.data);
