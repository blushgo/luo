import { renderSwatchRequest } from './swatchjob';
import type { SwatchRequest } from './swatchjob';

/** 后台线程：一次布样要算几百毫秒，放在这里免得卡住动画。 */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<SwatchRequest>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

scope.onmessage = (e) => {
  const res = renderSwatchRequest(e.data);
  scope.postMessage(res, [res.data.buffer]);
};
