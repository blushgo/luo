import { cellRequest, renderSwatchRequest } from './swatchjob';
import type { CellRequest, SwatchRequest } from './swatchjob';

/** 后台线程：一次布样要算几百毫秒，放在这里免得卡住动画。 */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<SwatchRequest | CellRequest>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

scope.onmessage = (e) => {
  if ('kind' in e.data) {
    // 受力后的位置在这边记着（见 swatchjob），所以只复制、不转交。
    scope.postMessage(cellRequest(e.data), []);
    return;
  }
  const res = renderSwatchRequest(e.data);
  scope.postMessage(res, [res.data.buffer]);
};
