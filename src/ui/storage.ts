/** localStorage 的安全包装：隐私模式或被禁用时静默失败，页面照常工作。 */

const PREFIX = 'luo.';

export function load(key: string): string | null {
  try {
    return window.localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function save(key: string, value: string): void {
  try {
    window.localStorage.setItem(PREFIX + key, value);
  } catch {
    // 存不了就算了：只是下次不记得而已。
  }
}
