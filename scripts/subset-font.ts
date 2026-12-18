/**
 * 生成标题字体的子集：`npm run font`。
 *
 * 字体源文件很大，不放进 devDependencies。需要重新生成时先临时安装：
 *   npm i --no-save @fontsource/noto-serif-sc subset-font
 * 输出 src/assets/fonts/noto-serif-sc-700-subset.woff2 和同目录的字符表 .txt；
 * 单元测试会核对字符表是否覆盖了全部标题用字。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { headingChars } from '../src/content/headings';
import { zhCN } from '../src/content/zh-CN';

const require = createRequire(import.meta.url);
const out = join(process.cwd(), 'src', 'assets', 'fonts');

async function main(): Promise<void> {
  const source =
    require.resolve('@fontsource/noto-serif-sc/files/noto-serif-sc-chinese-simplified-700-normal.woff2');
  const subsetFont = require('subset-font') as {
    default?: (b: Buffer, t: string, o: object) => Promise<Buffer>;
  } & ((b: Buffer, t: string, o: object) => Promise<Buffer>);
  const run = subsetFont.default ?? subsetFont;
  const chars = headingChars(zhCN);
  const font = await run(await readFile(source), chars, { targetFormat: 'woff2' });
  await writeFile(join(out, 'noto-serif-sc-700-subset.woff2'), font);
  await writeFile(join(out, 'noto-serif-sc-700-subset.txt'), `${chars}\n`);
  console.log(`${chars.length} 个字，${font.length} 字节`);
}

void main();
