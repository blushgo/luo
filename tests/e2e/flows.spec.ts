import { expect, test } from '@playwright/test';
import {
  clothMarked,
  clothPixels,
  clothReady,
  clothTone,
  noClothGpu,
  open,
  paintSpeed,
  prime,
  seek,
  settle,
  state,
  watchCloth,
} from './helpers';
import type { ClothFrame } from './helpers';

test.describe('基本流程', () => {
  test.beforeEach(async ({ page }) => {
    // 3× 速度，单步时少等一会儿。
    await prime(page, { tour: '1', speed: '3' });
  });

  test('切换组织：地址、标题、说明和标签都跟着变', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('button', { name: '二经绞纱' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: '四经绞素罗' }).click();
    await expect(page).toHaveURL(/#si-all$/);
    await expect(page).toHaveTitle(/四经绞素罗/);
    await expect(page.getByRole('button', { name: '四经绞素罗' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('button', { name: '二经绞纱' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(page.locator('.weave-intro')).toContainText('链式罗');
    await expect(page.locator('.tag', { hasText: '绞综乙' })).toHaveCount(1);
    await expect(page.locator('.tag', { hasText: '打纬刀' })).toHaveCount(1);
    expect((await state(page)).pick).toBe(0);
  });

  test('单步走完一梭：五个阶段依次出现，然后进入下一梭', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: '暂停' }).click();
    await seek(page, 0, 'twist', 0);
    const caption = page.locator('.caption__title');
    await expect(caption).toHaveText('第 1 梭 · 绞转');
    const next = page.getByRole('button', { name: '下一步' });
    for (const name of ['开口', '投纬', '打纬', '卷取并综平']) {
      await next.click();
      await expect(caption).toHaveText(`第 1 梭 · ${name}`, { timeout: 8000 });
      await expect.poll(async () => (await state(page)).mode).toBe('pause');
      expect((await state(page)).progress).toBe(0);
    }
    await next.click();
    await expect(caption).toHaveText('第 2 梭 · 绞转', { timeout: 8000 });
    await expect(page.locator('.caption__body')).not.toBeEmpty();
    // 上一步回到上一阶段的开头。
    await page.getByRole('button', { name: '上一步' }).click();
    await expect(caption).toHaveText('第 1 梭 · 卷取并综平');
  });

  test('加纬显花：图例多出金线或彩纬，附加纬那一梭有专门的说明', async ({ page }) => {
    await open(page, '#jin-all');
    await page.getByRole('button', { name: '暂停' }).click();
    const legend = page.locator('.legend');
    await expect(legend.getByRole('button', { name: '金线' })).toBeVisible();
    // 第 2 梭（下标 1）是金线：绞转被跳过，说明换成金线梭。
    await seek(page, 1, 'insert', 0);
    await expect(page.locator('.step', { hasText: '绞转' })).toHaveClass(/is-skipped/);
    await expect(page.locator('.caption__body')).toContainText('金线梭');
    await legend.getByRole('button', { name: '金线' }).click();
    await expect(page.locator('.pop')).toContainText('附加纬');

    await page.getByRole('button', { name: '妆花罗' }).click();
    await expect(page).toHaveURL(/#zhuang-all$/);
    await expect(legend.getByRole('button', { name: '彩纬' })).toBeVisible();
    await expect(legend.getByRole('button', { name: '金线' })).toHaveCount(0);
    await seek(page, 22, 'insert', 0.5);
    await expect(page.locator('.caption__body')).toContainText('小纬管');

    await page.getByRole('button', { name: '二经绞纱' }).click();
    await expect(legend.getByRole('button', { name: '彩纬' })).toBeHidden();
  });

  test('花样：只在绞纹起花的三种组织下出现，切换写进地址栏，换视角时保留，前进后退可用', async ({
    page,
  }) => {
    await open(page, '#si-all');
    const field = page.getByRole('group', { name: '花样', exact: true });
    await expect(field).toBeHidden();

    await page.getByRole('button', { name: '花罗', exact: true }).click();
    await expect(page).toHaveURL(/#hua-all$/);
    await expect(field).toBeVisible();
    await expect(field.getByRole('button', { name: '菱纹' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('img', { name: /菱纹花样的一个循环/ })).toBeVisible();

    await field.getByRole('button', { name: '回纹' }).click();
    await expect(page).toHaveURL(/#hua\.hui-all$/);
    await expect(field.getByRole('button', { name: '回纹' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(field.getByRole('button', { name: '菱纹' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(page.locator('.motif__desc')).toContainText('回');
    await expect(page.getByRole('img', { name: /回纹花样的一个循环/ })).toBeVisible();
    expect((await state(page)).motif).toBe('hui');

    await page.getByRole('button', { name: '俯视布面' }).click();
    await expect(page).toHaveURL(/#hua\.hui-top$/);
    await page.goBack();
    await expect(page).toHaveURL(/#hua\.hui-all$/);
    await page.goBack();
    await expect(page).toHaveURL(/#hua-all$/);
    await expect(field.getByRole('button', { name: '菱纹' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect((await state(page)).motif).toBe('ling');

    // 另两种绞纹起花也能换花样，说明随组织改变；换组织时花样回到默认。
    await page.getByRole('button', { name: '平纹地绞花' }).click();
    await expect(page).toHaveURL(/#jiao-all$/);
    await expect(field.getByRole('button', { name: '菱纹' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('.motif__note').first()).toContainText('地部（平纹）');
    await field.getByRole('button', { name: '龟背' }).click();
    await expect(page).toHaveURL(/#jiao\.gui-all$/);
    await page.getByRole('button', { name: '罗地平纹花' }).click();
    await expect(page).toHaveURL(/#ping-all$/);
    await expect(page.locator('.motif__note').first()).toContainText('花部（平纹）');

    // 直接打开带花样的链接；换到别的组织时花样一栏消失。
    await open(page, '#hua.sanhua-fell');
    await expect(field.getByRole('button', { name: '散花' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: '直罗' }).click();
    await expect(page).toHaveURL(/#zhi-fell$/);
    await expect(field).toBeHidden();
    expect((await state(page)).motif).toBeNull();
  });

  test('花样大小：放大写进地址栏，换花样时保留，换组织时复原；小图框出三维画面里的一段', async ({
    page,
  }) => {
    await open(page, '#hua-top');
    const sizes = page.getByRole('group', { name: '花样大小' });
    const note = page.locator('.motif__scale-note');
    await expect(sizes.getByRole('button', { name: '原大' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(note).toBeHidden();
    await expect(
      page.getByRole('img', { name: /菱纹花样的一个循环，深色格是花部$/ }),
    ).toBeVisible();

    await sizes.getByRole('button', { name: '2 倍' }).click();
    await expect(page).toHaveURL(/#hua\.ling\.2-top$/);
    await expect(sizes.getByRole('button', { name: '2 倍' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(sizes.getByRole('button', { name: '原大' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(note).toBeVisible();
    await expect(note).toContainText('22 根绞经、48 梭');
    await expect(
      page.getByRole('img', { name: /框出的是三维画面里看得见的中间 11 根绞经/ }),
    ).toBeVisible();
    await expect(page.locator('.motif__visible')).toHaveCount(1);
    expect((await state(page)).scale).toBe(2);
    expect((await state(page)).weave).toBe('hualuo');
    await expect(page.locator('#scene-desc')).toContainText('菱纹，放大 2 倍');

    // 换花样：倍数保留。
    await page.getByRole('button', { name: '龟背' }).click();
    await expect(page).toHaveURL(/#hua\.gui\.2-top$/);
    await expect(sizes.getByRole('button', { name: '2 倍' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await sizes.getByRole('button', { name: '3 倍' }).click();
    await expect(page).toHaveURL(/#hua\.gui\.3-top$/);
    await expect(note).toContainText('33 根绞经、72 梭');

    // 前进后退。
    await page.goBack();
    await expect(page).toHaveURL(/#hua\.gui\.2-top$/);
    await expect(sizes.getByRole('button', { name: '2 倍' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.goForward();
    await expect(page).toHaveURL(/#hua\.gui\.3-top$/);

    // 织成的布跟着放大。
    await clothReady(page);
    await expect(page.locator('.cloth__canvas')).toHaveAttribute('aria-label', /龟背，放大 3 倍/);

    // 回到原大，框和说明都消失；换组织时复原。
    await sizes.getByRole('button', { name: '原大' }).click();
    await expect(page).toHaveURL(/#hua\.gui-top$/);
    await expect(note).toBeHidden();
    await expect(page.locator('.motif__visible')).toHaveCount(0);
    await sizes.getByRole('button', { name: '3 倍' }).click();
    await page.getByRole('button', { name: '平纹地绞花' }).click();
    await expect(page).toHaveURL(/#jiao-top$/);
    expect((await state(page)).scale).toBe(1);
    await page.getByRole('button', { name: '二经绞纱' }).click();
    await expect(page.locator('.motif')).toBeHidden();
    expect((await state(page)).scale).toBeNull();
  });

  test('卷草、祥云、雷纹：比织机宽，只有原大；小图框出看得见的一段；“自己画”照最近看过的几何纹样起稿', async ({
    page,
  }) => {
    await open(page, '#hua.gui.2-top');
    const sizes = page.getByRole('group', { name: '花样大小' });
    const note = page.locator('.motif__scale-note');
    const big = sizes.getByRole('button', { name: '2 倍' });
    await expect(big).toHaveAttribute('aria-pressed', 'true');

    for (const [name, id, picks] of [
      ['卷草', 'juancao', 64],
      ['祥云', 'yun', 88],
      ['雷纹', 'lei', 48],
    ] as const) {
      await page.getByRole('button', { name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`#hua\\.${id}-top$`));
      expect(await state(page)).toMatchObject({ motif: id, scale: 1 });
      await expect(sizes.getByRole('button', { name: '原大' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(big).toBeDisabled();
      await expect(sizes.getByRole('button', { name: '3 倍' })).toBeDisabled();
      await expect(note).toContainText(`一个循环要 33 根绞经、${picks} 梭`);
      await expect(note).toContainText('只看得见中间 11 根绞经');
      await expect(
        page.getByRole('img', {
          name: `${name}花样的一个循环，深色格是花部；框出的是三维画面里看得见的中间 11 根绞经`,
        }),
      ).toBeVisible();
    }

    // 地址里给宽花样写了倍数：不认，按原大。
    await open(page, '#ping.yun.3-top');
    expect(await state(page)).toMatchObject({ weave: 'pinghua', motif: 'yun', scale: 1 });
    await expect(big).toBeDisabled();

    // 换回几何纹样，倍数又能选。
    await page.getByRole('button', { name: '龟背', exact: true }).click();
    await expect(big).toBeEnabled();
    await expect(note).toBeHidden();

    // 宽花样放不进 11 根宽的格子：从祥云点“自己画”，底稿是最近看过的龟背。
    await page.getByRole('button', { name: '祥云', exact: true }).click();
    await page.getByRole('button', { name: '自己画', exact: true }).click();
    await expect(page.getByRole('button', { name: '照“龟背”重画' })).toBeVisible();
    await expect(page).toHaveURL(/#ping\.x0f83062023060f8000-top$/);
  });

  test('自己画花样：点、键盘、对称、长短、清空、对调都写进地址栏，不加历史；刷新和再次打开都还在', async ({
    page,
  }) => {
    await open(page, '#hua.gui-top');
    const field = page.getByRole('group', { name: '花样', exact: true });
    const grid = page.getByRole('grid', { name: /画花样的格子/ });
    await expect(grid).toBeHidden();

    // 第一次打开拿刚才看的内置花样（龟背）当底稿。
    await field.getByRole('button', { name: '自己画' }).click();
    const gui = 'x0f83062023060f8000';
    await expect(page).toHaveURL(new RegExp(`#hua\\.${gui}-top$`));
    await expect(field.getByRole('button', { name: '自己画' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(field.getByRole('button', { name: '龟背' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(grid).toBeVisible();
    await expect(page.getByRole('gridcell')).toHaveCount(6 * 11);
    await expect(page.locator('.editor__length')).toHaveText('6 格（24 梭）');
    expect((await state(page)).motif).toBe(gui);
    await expect(page.locator('#scene-desc')).toContainText('花罗（自己画的）');

    const cell = (c: number, k: number) =>
      page.getByRole('gridcell', { name: `第 ${c} 格，第 ${k} 根绞经`, exact: true });
    const before = await page.evaluate(() => window.history.length);

    // 点一下：第 6 格第 1 根变成花部。
    await expect(cell(6, 1)).toHaveAttribute('aria-selected', 'false');
    await cell(6, 1).click();
    await expect(cell(6, 1)).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/#hua\.x0f83062023060f8400-top$/);

    // 键盘：方向键移动，空格切换（不触发播放暂停）。
    const mode = (await state(page)).mode;
    await page.keyboard.press('ArrowDown');
    await expect(cell(6, 2)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(cell(6, 2)).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/#hua\.x0f83062023060f8600-top$/);
    expect((await state(page)).mode).toBe(mode);

    // 上下对称：画第 3 根时，第 9 根跟着变。
    const mirror = page.getByRole('button', { name: '上下对称' });
    await mirror.click();
    await expect(mirror).toHaveAttribute('aria-pressed', 'true');
    await cell(6, 3).click();
    await expect(cell(6, 9)).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/#hua\.x0f83062023060f8704-top$/);

    // 画了这么多笔，历史记录一条没加。
    expect(await page.evaluate(() => window.history.length)).toBe(before);

    // 循环长度：长一格补地部，短到两格为止。
    await page.getByRole('button', { name: '长一格' }).click();
    await expect(page.locator('.editor__length')).toHaveText('7 格（28 梭）');
    await expect(page).toHaveURL(/#hua\.x0f83062023060f8704000-top$/);
    const shorter = page.getByRole('button', { name: '短一格' });
    for (let i = 0; i < 5; i++) await shorter.click();
    await expect(page.locator('.editor__length')).toHaveText('2 格（8 梭）');
    await expect(shorter).toBeDisabled();
    await expect(page).toHaveURL(/#hua\.x0f8306-top$/);

    // 清空、花地对调、照龟背重画。
    await page.getByRole('button', { name: '清空' }).click();
    await expect(page).toHaveURL(/#hua\.x000000-top$/);
    await page.getByRole('button', { name: '花地对调' }).click();
    await expect(page).toHaveURL(/#hua\.x7ff7ff-top$/);
    await expect(page.locator('.editor__cell.is-flower')).toHaveCount(22);
    await page.getByRole('button', { name: '照“龟背”重画' }).click();
    await expect(page).toHaveURL(new RegExp(`#hua\\.${gui}-top$`));
    await cell(1, 6).click();
    const drawn = 'x0d83062023060f8000';
    await expect(page).toHaveURL(new RegExp(`#hua\\.${drawn}-top$`));

    // 放大照样可用；织成的布用画的花样。
    await page
      .getByRole('group', { name: '花样大小' })
      .getByRole('button', { name: '2 倍' })
      .click();
    await expect(page).toHaveURL(new RegExp(`#hua\\.${drawn}\\.2-top$`));
    await expect(grid).toBeVisible();
    await clothReady(page);
    await expect(page.locator('.cloth__canvas')).toHaveAttribute(
      'aria-label',
      /花罗（自己画的，放大 2 倍）织成后/,
    );

    // 刷新：从地址栏恢复。
    await page.reload();
    await expect(page).toHaveURL(new RegExp(`#hua\\.${drawn}\\.2-top$`));
    await expect(cell(1, 6)).toHaveAttribute('aria-selected', 'false');
    expect((await state(page)).scale).toBe(2);

    // 换个组织、换回内置花样，再点“自己画”，回到上次画的。
    await page.getByRole('button', { name: '平纹地绞花' }).click();
    await expect(page).toHaveURL(/#jiao-top$/);
    await expect(grid).toBeHidden();
    await field.getByRole('button', { name: '自己画' }).click();
    await expect(page).toHaveURL(new RegExp(`#jiao\\.${drawn}-top$`));
    await field.getByRole('button', { name: '散花' }).click();
    await expect(grid).toBeHidden();
    await field.getByRole('button', { name: '自己画' }).click();
    await expect(page).toHaveURL(new RegExp(`#jiao\\.${drawn}-top$`));
    await expect(page.getByRole('button', { name: '照“散花”重画' })).toBeVisible();

    // 坏掉的链接退回默认花样。
    await open(page, '#hua.x80-top');
    await expect(field.getByRole('button', { name: '菱纹' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('自己画花样：格子比屏幕宽时，用“前面”“后面”挪到每一列都点得到', async ({
    page,
    isMobile,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // 16 格（最长）的花样。
    await open(page, `#hua.x${'000'.repeat(16)}-top`);
    const wrap = page.locator('.editor__wrap');
    await wrap.scrollIntoViewIfNeeded();
    await expect(page.locator('.editor__length')).toHaveText('16 格（64 梭）');
    const over = await wrap.evaluate((el) => el.scrollWidth - el.clientWidth);
    const pan = page.locator('.editor__pan');
    if (!isMobile && over <= 1) {
      // 宽屏放得下，不需要挪。
      await expect(pan).toBeHidden();
      return;
    }
    expect(over).toBeGreaterThan(1);
    await expect(pan).toBeVisible();
    const back = page.getByRole('button', { name: '← 前面' });
    const on = page.getByRole('button', { name: '后面 →' });
    await expect(back).toBeDisabled();
    // 最后一列一开始在屏幕外。
    const last = page.getByRole('gridcell', { name: '第 16 格，第 6 根绞经', exact: true });
    const inside = async (): Promise<boolean> => {
      const [w, c] = await Promise.all([wrap.boundingBox(), last.boundingBox()]);
      return !!w && !!c && c.x >= w.x - 1 && c.x + c.width <= w.x + w.width + 1;
    };
    expect(await inside()).toBe(false);
    // 每按一次往后挪一截，等它挪完再看还能不能按。
    const left = (): Promise<number> => wrap.evaluate((el) => el.scrollLeft);
    for (let i = 0; i < 6 && !(await on.isDisabled()); i++) {
      const from = await left();
      await on.click();
      await expect.poll(left).toBeGreaterThan(from);
    }
    await expect(on).toBeDisabled();
    await expect(back).toBeEnabled();
    expect(await inside()).toBe(true);
    // 用手指点最后一列：画得上。
    const box = await last.boundingBox();
    if (!box) throw new Error('找不到最后一列');
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(last).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(new RegExp(`#hua\\.x${'000'.repeat(15)}020-top$`));
    await back.click();
    await expect(on).toBeEnabled();
  });

  test('横罗：不换边的那一梭，“绞转”被划掉并跳过', async ({ page }) => {
    await open(page, '#heng3-all');
    await page.getByRole('button', { name: '暂停' }).click();
    await seek(page, 1, 'shed', 0);
    const twist = page.locator('.step', { hasText: '绞转' });
    await expect(twist).toHaveClass(/is-skipped/);
    await expect(twist).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.step.is-current')).toContainText('开口');
    // 点击被跳过的阶段不起作用；点别的阶段会跳过去。
    await twist.click({ force: true });
    expect((await state(page)).stage).toBe('shed');
    await page.locator('.step', { hasText: '打纬' }).click();
    expect(await state(page)).toMatchObject({ pick: 1, stage: 'beat', progress: 0 });
  });

  test('分享链接：打开即恢复组织和视角，前进后退可用', async ({ page }) => {
    await open(page, '#si-heald');
    await expect(page.getByRole('button', { name: '四经绞素罗' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('button', { name: '综片特写' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: '俯视布面' }).click();
    await expect(page).toHaveURL(/#si-top$/);
    await page.getByRole('button', { name: '花罗', exact: true }).click();
    await expect(page).toHaveURL(/#hua-top$/);
    await page.goBack();
    await expect(page).toHaveURL(/#si-top$/);
    await expect(page.getByRole('button', { name: '四经绞素罗' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.goBack();
    await expect(page.getByRole('button', { name: '综片特写' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.goForward();
    await expect(page.getByRole('button', { name: '俯视布面' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // 认不出的 hash 退回默认。
    await open(page, '#nonsense-view');
    await expect(page.getByRole('button', { name: '二经绞纱' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('button', { name: '总览' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('键盘：空格播放暂停，左右键单步，数字键和方括号切组织', async ({ page }) => {
    await open(page);
    expect((await state(page)).mode).toBe('play');
    await page.keyboard.press('Space');
    expect((await state(page)).mode).toBe('pause');
    await expect(page.getByRole('button', { name: '播放' })).toBeVisible();
    await seek(page, 0, 'twist', 0);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.caption__title')).toHaveText('第 1 梭 · 开口', { timeout: 8000 });
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.caption__title')).toHaveText('第 1 梭 · 绞转');
    await page.keyboard.press('6');
    await expect(page).toHaveURL(/#si-all$/);
    await page.keyboard.press('7');
    await expect(page).toHaveURL(/#hua-all$/);
    // 0 是第十种；[ ] 依次切换，首尾相接。
    await page.keyboard.press('0');
    await expect(page).toHaveURL(/#jin-all$/);
    await page.keyboard.press(']');
    await expect(page).toHaveURL(/#zhuang-all$/);
    await page.keyboard.press(']');
    await expect(page).toHaveURL(/#sha-all$/);
    await page.keyboard.press('[');
    await expect(page).toHaveURL(/#zhuang-all$/);
    await page.keyboard.press('Space');
    expect((await state(page)).mode).toBe('play');
    // 焦点在滑块上时，方向键归滑块，不触发单步。
    await page.keyboard.press('Space');
    const before = await state(page);
    await page.locator('#speed').focus();
    await page.keyboard.press('ArrowLeft');
    expect((await state(page)).stage).toBe(before.stage);
    await expect(page.locator('.speed__value')).toHaveText('2.9×');
  });

  test('所有控件都能用 Tab 走到，焦点可见', async ({ page }) => {
    await open(page);
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        return {
          name: (el.getAttribute('aria-label') ?? el.textContent ?? el.id).trim(),
          outlined:
            el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
            s.outlineStyle !== 'none' &&
            parseFloat(s.outlineWidth) >= 2,
        };
      });
      if (!info) continue;
      expect(info.outlined, `${info.name} 没有可见焦点`).toBe(true);
      seen.add(info.name);
    }
    for (const name of ['播放', '暂停'].filter((n) => seen.has(n)).slice(0, 1))
      expect(seen.has(name)).toBe(true);
    for (const name of [
      '下一步',
      '上一步',
      '花罗',
      '综片特写',
      '部件标签',
      '高亮一组',
      '全屏',
      '地经',
      '筘',
    ]) {
      expect(seen.has(name), `Tab 走不到“${name}”`).toBe(true);
    }
  });

  test('浅色 / 深色：手动切换并记住', async ({ page }) => {
    await open(page);
    const bg = (): Promise<string> =>
      page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(await bg()).toBe('rgb(238, 241, 242)');
    await page.getByRole('button', { name: '切换到深色' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await bg()).toBe('rgb(16, 23, 27)');
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    expect(await bg()).toBe('rgb(16, 23, 27)');
    await page.getByRole('button', { name: '切换到浅色' }).click();
    expect(await bg()).toBe('rgb(238, 241, 242)');
  });

  test('跟随系统的深色偏好', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await open(page);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      'rgb(16, 23, 27)',
    );
    await expect(page.getByRole('button', { name: '切换到浅色' })).toBeVisible();
  });

  test('速度：可调并记住', async ({ page }) => {
    await open(page);
    await expect(page.locator('.speed__value')).toHaveText('3.0×');
    await page.locator('#speed').fill('0.5');
    await expect(page.locator('.speed__value')).toHaveText('0.5×');
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await expect(page.locator('.speed__value')).toHaveText('0.5×');
  });

  test('部件说明：点标签弹出，Esc 关闭并还原焦点；标签可一键隐藏', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: '暂停' }).click();
    const tag = page.locator('.tag', { hasText: '织口' });
    await tag.click();
    const pop = page.getByRole('dialog');
    await expect(pop).toBeVisible();
    await expect(pop).toContainText('织口');
    await expect(pop.locator('.pop__body')).toContainText('纬');
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await expect(tag).toBeFocused();
    // 图例也能点开说明。
    await page.getByRole('button', { name: '绞经', exact: true }).click();
    await expect(pop).toContainText('会换边的经线');
    await pop.getByRole('button', { name: '关闭' }).click();
    await expect(pop).toBeHidden();
    const toggle = page.getByRole('button', { name: '部件标签' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.labels')).toBeHidden();
    await toggle.click();
    await expect(page.locator('.labels')).toBeVisible();
  });

  test('点三维画面里的线也能弹出说明，点空白处关闭', async ({ page }) => {
    await open(page, '#sha-top');
    await page.getByRole('button', { name: '暂停' }).click();
    await seek(page, 0, 'beat', 0.6);
    const box = await page.locator('#viewport').boundingBox();
    if (!box) throw new Error('没有画面');
    // 俯视布面时画面中间是布（有孔）：横着扫几下，总会点中一根经线或纬线。
    const pop = page.getByRole('dialog');
    let hit = false;
    for (let dx = -60; dx <= 60 && !hit; dx += 5) {
      await page.mouse.click(box.x + box.width / 2 + dx, box.y + box.height / 2);
      hit = await pop.isVisible();
    }
    expect(hit).toBe(true);
    await expect(pop.locator('.pop__title')).toHaveText(/^(地经|绞经|纬线)$/);
    await page.getByRole('button', { name: '总览' }).click();
    await page.waitForTimeout(1200);
    // 总览里右上角（全屏按钮下面）是空的。页面可能滚动过，重新量一次位置。
    await page.locator('#viewport').scrollIntoViewIfNeeded();
    const now = await page.locator('#viewport').boundingBox();
    if (!now) throw new Error('没有画面');
    await page.mouse.click(now.x + now.width - 25, now.y + 75);
    await expect(pop).toBeHidden();
  });

  test('高亮一组：开关状态正确', async ({ page }) => {
    await open(page);
    const b = page.getByRole('button', { name: '高亮一组' });
    await b.click();
    await expect(b).toHaveAttribute('aria-pressed', 'true');
    await settle(page);
    await page.getByRole('button', { name: '三经绞罗' }).click();
    await expect(b).toHaveAttribute('aria-pressed', 'true');
    await b.click();
    await expect(b).toHaveAttribute('aria-pressed', 'false');
  });

  test('拖动旋转、滚轮缩放、双击复位都会重绘', async ({ page, isMobile }) => {
    test.skip(isMobile, '鼠标操作只在桌面项目里测');
    await open(page);
    await page.getByRole('button', { name: '暂停' }).click();
    await settle(page);
    const view = page.locator('#viewport');
    const before = await view.screenshot();
    const home = await page.evaluate(() => window.__luo?.camera());
    const box = await view.boundingBox();
    if (!box) throw new Error('没有画面');
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 160, cy + 30, { steps: 6 });
    await page.mouse.up();
    await page.mouse.wheel(0, -400);
    await settle(page);
    const rotated = await view.screenshot();
    expect(rotated.equals(before)).toBe(false);
    expect(await page.evaluate(() => window.__luo?.camera())).not.toEqual(home);
    // 在画面右下角的空白处双击，免得顺手点开某个部件的说明。
    await page.mouse.dblclick(box.x + box.width - 25, box.y + 75);
    await page.waitForTimeout(1200);
    await settle(page);
    // 复位后相机回到原处。
    expect(await page.evaluate(() => window.__luo?.camera())).toEqual(home);
  });
});

test.describe('织成的布', () => {
  test('滚到卡片才画；远近、颜色可切换并记住；换组织和花样都重画', async ({ page }) => {
    await prime(page);
    await open(page, '#hua-top');
    const card = page.locator('#cloth');
    const canvas = card.getByRole('img');
    await expect(card.getByRole('heading', { name: '织成的布' })).toBeVisible();
    await clothReady(page);
    await expect(canvas).toHaveAttribute('aria-label', /花罗（菱纹）织成后的布面示意图，近看/);
    const near = await clothPixels(page);
    // 有纱也有孔。
    expect(near.yarn).toBeGreaterThan(0.5);
    expect(near.yarn).toBeLessThan(1);

    const nearBtn = card.getByRole('button', { name: '近看', exact: true });
    const farBtn = card.getByRole('button', { name: '远看', exact: true });
    const natural = card.getByRole('button', { name: '本色', exact: true });
    const coded = card.getByRole('button', { name: '分色', exact: true });
    await expect(nearBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(natural).toHaveAttribute('aria-pressed', 'true');

    await farBtn.click();
    await expect(farBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(nearBtn).toHaveAttribute('aria-pressed', 'false');
    await clothReady(page);
    await expect(canvas).toHaveAttribute('aria-label', /远看/);
    const far = await clothPixels(page);
    expect(far.sum).not.toBe(near.sum);

    await coded.click();
    await expect(coded).toHaveAttribute('aria-pressed', 'true');
    await clothReady(page);
    const farCoded = await clothPixels(page);
    expect(farCoded.sum).not.toBe(far.sum);

    // 换花样、换组织：说明和画面都跟着变。
    await page.getByRole('button', { name: '龟背' }).click();
    await clothReady(page);
    await expect(canvas).toHaveAttribute('aria-label', /花罗（龟背）/);
    const gui = await clothPixels(page);
    expect(gui.sum).not.toBe(farCoded.sum);
    await page.getByRole('button', { name: '织金罗' }).click();
    await clothReady(page);
    await expect(canvas).toHaveAttribute('aria-label', /^织金罗织成后/);
    expect((await clothPixels(page)).sum).not.toBe(gui.sum);

    // 刷新后记得远近和颜色。
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    await expect(farBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(coded).toHaveAttribute('aria-pressed', 'true');
  });

  test('标出花部：只有能换花样的组织才有；花部的纱变色；选择记住，换到没有花样的组织按本色画', async ({
    page,
  }) => {
    await prime(page, { tour: '1', clothZoom: 'far' });
    await open(page, '#ping.yun-top');
    const card = page.locator('#cloth');
    const natural = card.getByRole('button', { name: '本色', exact: true });
    const figure = card.getByRole('button', { name: '标出花部', exact: true });
    await clothReady(page);
    await expect(natural).toHaveAttribute('aria-pressed', 'true');
    await expect(figure).toHaveAttribute('aria-pressed', 'false');
    expect(await clothMarked(page)).toBeLessThan(0.005);
    const plain = await clothPixels(page);

    await figure.click();
    await expect(figure).toHaveAttribute('aria-pressed', 'true');
    await expect(natural).toHaveAttribute('aria-pressed', 'false');
    await clothReady(page);
    // 祥云的花部占三成上下，纱又只盖住布面的一部分：变色的像素在一成到四成之间。
    const marked = await clothMarked(page);
    expect(marked).toBeGreaterThan(0.1);
    expect(marked).toBeLessThan(0.4);
    // 只换颜色，纱和孔的位置不变。
    expect((await clothPixels(page)).yarn).toBe(plain.yarn);

    // 没有花样的组织：按钮收起，按本色画。
    await page.getByRole('button', { name: '四经绞素罗' }).click();
    await clothReady(page);
    await expect(figure).toBeHidden();
    await expect(natural).toHaveAttribute('aria-pressed', 'true');
    expect(await clothMarked(page)).toBeLessThan(0.005);

    // 回到起花的组织，刷新后也还记着。
    await page.getByRole('button', { name: '平纹地绞花' }).click();
    await clothReady(page);
    await expect(figure).toHaveAttribute('aria-pressed', 'true');
    expect(await clothMarked(page)).toBeGreaterThan(0.1);
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    await expect(figure).toHaveAttribute('aria-pressed', 'true');
  });

  test('像真布：换画法后重画，衬底换成蓝灰色，分色和标出花部收起、说明换掉；选择记住，换回来原样', async ({
    page,
  }) => {
    await prime(page, { tour: '1', clothColors: 'figure' });
    await open(page, '#ping-top');
    const card = page.locator('#cloth');
    const canvas = card.getByRole('img');
    const diagram = card.getByRole('button', { name: '看结构', exact: true });
    const fabric = card.getByRole('button', { name: '像真布', exact: true });
    const colors = card.getByRole('group', { name: '颜色' });
    const coded = colors.getByRole('button', { name: '分色', exact: true });
    const marked = colors.getByRole('button', { name: '标出花部', exact: true });
    await clothReady(page);
    await expect(diagram).toHaveAttribute('aria-pressed', 'true');
    await expect(fabric).toHaveAttribute('aria-pressed', 'false');
    await expect(coded).toBeVisible();
    await expect(marked).toBeVisible();
    await expect(card.locator('.cloth__note').first()).toContainText('不是真实罗的尺寸');
    const before = await clothPixels(page);
    expect(await clothMarked(page)).toBeGreaterThan(0.05);

    await fabric.click();
    await expect(fabric).toHaveAttribute('aria-pressed', 'true');
    await expect(diagram).toHaveAttribute('aria-pressed', 'false');
    await clothReady(page);
    await expect(canvas).toHaveAttribute(
      'aria-label',
      /照接近真布的样子画，纱线按受力后的位置画，近看/,
    );
    // 分色、标出花部是看结构用的：收起，只留本色和色织；画出来的是本色。
    await expect(coded).toBeHidden();
    await expect(marked).toBeHidden();
    await expect(colors.getByRole('button')).toHaveText(['本色', '色织']);
    await expect(colors.getByRole('button', { name: '本色', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(card.getByText('标出花部：在本色上')).toBeHidden();
    await expect(card.locator('.cloth__note').first()).toContainText('凭观感调的');
    expect(await clothMarked(page)).toBeLessThan(0.005);
    const real = await clothPixels(page);
    expect(real.sum).not.toBe(before.sum);
    // 衬底是蓝灰色：蓝比红多不少的像素占了看得出的一块（看结构时衬底是暖的深色，没有这种像素）。
    const bluish = () =>
      canvas.evaluate((c: HTMLCanvasElement) => {
        const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? [];
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if ((d[i + 2] as number) - (d[i] as number) > 20) n++;
        return n / (d.length / 4);
      });
    expect(await bluish()).toBeGreaterThan(0.1);

    // 远看照样能用。
    await card.getByRole('button', { name: '远看', exact: true }).click();
    await clothReady(page);
    await expect(canvas).toHaveAttribute(
      'aria-label',
      /照接近真布的样子画，纱线按受力后的位置画，远看/,
    );
    expect((await clothPixels(page)).sum).not.toBe(real.sum);

    // 刷新后还是像真布；换回看结构，原来选的“标出花部”还在。
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    await expect(fabric).toHaveAttribute('aria-pressed', 'true');
    await expect(marked).toBeHidden();
    await diagram.click();
    await clothReady(page);
    await expect(coded).toBeVisible();
    await expect(marked).toHaveAttribute('aria-pressed', 'true');
    expect(await bluish()).toBeLessThan(0.005);
    expect(await clothMarked(page)).toBeGreaterThan(0.05);
  });

  test('受力后：像真布默认按受力后的位置画；换成理想走法会重画、说明和文字替代跟着变；选择记住；看结构不受影响', async ({
    page,
  }) => {
    await prime(page, { tour: '1' });
    await open(page, '#si-top');
    const card = page.locator('#cloth');
    const canvas = card.getByRole('img');
    const group = card.getByRole('group', { name: '纱线' });
    const on = group.getByRole('button', { name: '受力后', exact: true });
    const off = group.getByRole('button', { name: '理想走法', exact: true });
    await clothReady(page);
    // 看结构：没有这一组，画的是动画里的理想走法。
    await expect(group).toBeHidden();
    await expect(canvas).not.toHaveAttribute('aria-label', /受力后/);
    await expect(card.getByText('受力后：取布的一个循环')).toBeHidden();

    await card.getByRole('button', { name: '像真布', exact: true }).click();
    await expect(group).toBeVisible();
    await expect(on).toHaveAttribute('aria-pressed', 'true');
    await expect(off).toHaveAttribute('aria-pressed', 'false');
    await clothReady(page);
    await expect(canvas).toHaveAttribute(
      'aria-label',
      /照接近真布的样子画，纱线按受力后的位置画，/,
    );
    await expect(card.getByText('受力后：取布的一个循环')).toBeVisible();
    await expect(card.getByText('这是一个简化的模拟')).toBeVisible();
    const relaxed = await clothPixels(page);

    await off.click();
    await expect(off).toHaveAttribute('aria-pressed', 'true');
    await expect(on).toHaveAttribute('aria-pressed', 'false');
    await clothReady(page);
    await expect(canvas).not.toHaveAttribute('aria-label', /受力后/);
    await expect(card.getByText('理想走法：纱线的位置还是动画里那套理想的几何')).toBeVisible();
    await expect(card.getByText('受力后：取布的一个循环')).toBeHidden();
    const ideal = await clothPixels(page);
    expect(ideal.sum).not.toBe(relaxed.sum);

    // 刷新后还是理想走法；再点回来，画出来和先前受力后的一样（结果是定死的）。
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    await expect(off).toHaveAttribute('aria-pressed', 'true');
    expect((await clothPixels(page)).sum).toBe(ideal.sum);
    await on.click();
    await clothReady(page);
    expect((await clothPixels(page)).sum).toBe(relaxed.sum);
    expect(await page.evaluate(() => window.localStorage.getItem('luo.clothRelax'))).toBe('1');

    // 起花的组织、远看也照样算得出来。
    await open(page, '#hua-top');
    await card.getByRole('button', { name: '远看', exact: true }).click();
    await clothReady(page);
    await expect(canvas).toHaveAttribute('aria-label', /花罗（菱纹）.*纱线按受力后的位置画，远看/);
    expect((await clothPixels(page)).yarn).toBeGreaterThan(0.3);
  });

  test('光：像真布才有两个滑块；换方向后重画，色织时亮起来的换成另一组纱；位置记住；鼠标在布面上按住拖也能移动光源', async ({
    page,
    isMobile,
  }) => {
    await prime(page, { tour: '1', clothColors: 'dyed', clothWarp: 'indigo', clothWeft: 'red' });
    await open(page, '#heng3-top');
    const card = page.locator('#cloth');
    const canvas = card.getByRole('img');
    const az = card.getByRole('slider', { name: '光的方向' });
    const el = card.getByRole('slider', { name: '光的高低' });
    const stored = () =>
      page.evaluate(() => [
        localStorage.getItem('luo.clothLightAz'),
        localStorage.getItem('luo.clothLightEl'),
      ]);
    /** 在画布上按住，从正中拖到横向 fx、纵向 fy 处（按画布宽高的比例），不松手。 */
    const dragTo = async (fx: number, fy: number): Promise<void> => {
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      if (!box) throw new Error('没有画布');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy, { steps: 4 });
    };
    await clothReady(page);
    // 看结构：没有光可调，在布面上拖也没有反应。
    await expect(az).toBeHidden();
    await expect(el).toBeHidden();
    await expect(card.getByText('光：用这两个滑块')).toBeHidden();
    const diagram = await clothPixels(page);
    await dragTo(0.9, 0.5);
    await page.mouse.up();
    await clothReady(page);
    expect((await clothPixels(page)).sum).toBe(diagram.sum);
    expect(await stored()).toEqual([null, null]);

    await card.getByRole('button', { name: '像真布', exact: true }).click();
    await clothReady(page);
    await expect(card.getByText('光：用这两个滑块')).toBeVisible();
    await expect(az).toHaveValue('230');
    await expect(az).toHaveAttribute('aria-valuetext', '从左上方照来');
    await expect(el).toHaveValue('45');
    await expect(el).toHaveAttribute('aria-valuetext', '抬高 45 度');
    const start = await clothPixels(page);

    // 丝顺着纱反光：光从左边来，蓝的经线亮；光从上边来，红的纬线亮，布面偏红。
    await el.fill('35');
    await az.fill('180');
    await expect(az).toHaveAttribute('aria-valuetext', '从左边照来');
    await expect(el).toHaveAttribute('aria-valuetext', '抬高 35 度');
    await clothReady(page);
    const left = await clothTone(page);
    expect((await clothPixels(page)).sum).not.toBe(start.sum);
    await az.fill('270');
    await expect(az).toHaveAttribute('aria-valuetext', '从上方照来');
    await clothReady(page);
    const above = await clothTone(page);
    expect(above.r - above.b).toBeGreaterThan(left.r - left.b + 3);
    const aboveSum = (await clothPixels(page)).sum;

    // 记住；刷新后画出来的一样。
    expect(await stored()).toEqual(['270', '35']);
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    await expect(az).toHaveValue('270');
    await expect(el).toHaveValue('35');
    expect((await clothPixels(page)).sum).toBe(aboveSum);

    // 键盘：方向键一下挪 5 度。
    await az.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(az).toHaveValue('265');
    await clothReady(page);
    expect(await stored()).toEqual(['265', '35']);
    expect((await clothPixels(page)).sum).not.toBe(aboveSum);

    // 鼠标按住拖：指针在画面右边，光就从右边来；离中心越远，光压得越低。松手后记住。
    await dragTo(0.9, 0.5);
    await expect(az).toHaveAttribute('aria-valuetext', '从右边照来');
    await expect(az).toHaveValue('0');
    await expect(el).toHaveValue('35');
    await page.mouse.up();
    await clothReady(page);
    const [azStored, elStored] = await stored();
    expect(azStored).toBe('0');
    expect(Number(elStored)).toBeGreaterThanOrEqual(34);
    expect(Number(elStored)).toBeLessThanOrEqual(38);
    const right = await clothTone(page);
    // 光从右边来和从左边来一样，是经线亮。
    expect(above.r - above.b).toBeGreaterThan(right.r - right.b + 3);
    // 松手后画的和刷新后从头画出来的一样。
    const dragged = (await clothPixels(page)).sum;
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    expect((await clothPixels(page)).sum).toBe(dragged);

    // 手指在布面上点、划不移动光源（留给页面滚动）；触屏用滑块。
    if (isMobile) {
      await canvas.tap({ position: { x: 12, y: 12 } });
      await clothReady(page);
      expect(await stored()).toEqual([azStored, elStored]);
      expect((await clothPixels(page)).sum).toBe(dragged);
    }
  });

  test('显卡：像真布用显卡画，看结构不用；拖着光走的每一帧都是完整的一张；用不了显卡时退回逐像素的画法，颜色相近', async ({
    page,
  }) => {
    await prime(page, {
      tour: '1',
      clothLook: 'fabric',
      clothColors: 'dyed',
      clothWarp: 'indigo',
      clothWeft: 'red',
    });
    await open(page, '#heng3-top');
    const card = page.locator('#cloth');
    const canvas = card.getByRole('img');
    await clothReady(page);
    await expect(canvas).toHaveAttribute('data-renderer', 'gpu');
    await card.getByRole('button', { name: '看结构', exact: true }).click();
    await clothReady(page);
    await expect(canvas).toHaveAttribute('data-renderer', 'cpu');
    await card.getByRole('button', { name: '像真布', exact: true }).click();
    await clothReady(page);
    await expect(canvas).toHaveAttribute('data-renderer', 'gpu');
    const start = (await clothPixels(page)).sum;

    // 只挪、不松手（只有 input，没有 change）：画出来的已经是完整的一张，松手后不变；这时还没记住。
    const move = (type: 'input' | 'change'): Promise<void> =>
      card.getByRole('slider', { name: '光的方向' }).evaluate((el: HTMLInputElement, t) => {
        el.value = '180';
        el.dispatchEvent(new Event(t, { bubbles: true }));
      }, type);
    await move('input');
    await clothReady(page);
    const moving = (await clothPixels(page)).sum;
    expect(moving).not.toBe(start);
    expect(await page.evaluate(() => localStorage.getItem('luo.clothLightAz'))).toBeNull();
    await move('change');
    await clothReady(page);
    expect((await clothPixels(page)).sum).toBe(moving);
    expect(await page.evaluate(() => localStorage.getItem('luo.clothLightAz'))).toBe('180');
    const gpu = await clothTone(page);

    // 同一状态、用不了显卡：逐像素画，纱的不匀各有各的随机，整体颜色差不多。
    const other = await page.context().newPage();
    await noClothGpu(other);
    await open(other, '#heng3-top');
    await clothReady(other);
    await expect(other.locator('#cloth').getByRole('img')).toHaveAttribute('data-renderer', 'cpu');
    await expect(other.locator('#cloth').getByRole('slider', { name: '光的方向' })).toHaveValue(
      '180',
    );
    const cpu = await clothTone(other);
    for (const k of ['r', 'g', 'b'] as const) expect(Math.abs(gpu[k] - cpu[k])).toBeLessThan(4);
    await other.close();
  });

  test('光：用不了显卡时拖着光走先画草稿；草稿先画出来还不算画完，要等完整的一张才撤掉“正在画”', async ({
    page,
  }) => {
    await noClothGpu(page);
    // 把“稍等片刻再发”的那一下拉长：机器快的时候草稿会赶在完整的一张发出去之前回来，这里让它每次都这样。
    await page.addInitScript(() => {
      const original = window.setTimeout.bind(window);
      window.setTimeout = ((fn: TimerHandler, ms?: number, ...rest: unknown[]) =>
        original(fn, ms === 50 ? 500 : ms, ...rest)) as typeof window.setTimeout;
    });
    await prime(page, { tour: '1', clothLook: 'fabric' });
    await open(page, '#heng3-top');
    const card = page.locator('#cloth');
    await clothReady(page);
    await expect(card.getByRole('img')).toHaveAttribute('data-renderer', 'cpu');
    await card.getByRole('slider', { name: '光的方向' }).fill('180');
    await clothReady(page);
    const settled = (await clothPixels(page)).sum;
    // 刷新后没有草稿，只画完整的一张：两次应当一样。
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    await expect(card.getByRole('slider', { name: '光的方向' })).toHaveValue('180');
    expect((await clothPixels(page)).sum).toBe(settled);
  });

  test('收紧：切到受力后，看得见纱从理想走法一步步收紧，走完和刷新后从头画的一样；设了“减少动效”或画得慢时直接给结果', async ({
    page,
    browser,
  }) => {
    // 演不演过程要看这台机器画一帧多久：这里固定当作画得快。
    await paintSpeed(page, true);
    await prime(page, { tour: '1', clothLook: 'fabric', clothRelax: '0' });
    await open(page, '#heng3-top');
    const card = page.locator('#cloth');
    const on = card.getByRole('button', { name: '受力后', exact: true });
    const off = card.getByRole('button', { name: '理想走法', exact: true });
    await clothReady(page);
    const ideal = (await clothPixels(page)).sum;

    /** 点一下“受力后”，交回这期间画布每一次变化，和最后停下来的样子。 */
    const tighten = async (): Promise<{ frames: ClothFrame[]; settled: number }> => {
      const stop = await watchCloth(page);
      await on.click();
      await clothReady(page);
      // 多等两帧，把最后那一笔（撤掉“正在画”）也记上。
      await settle(page);
      return { frames: await stop(), settled: (await clothPixels(page)).sum };
    };
    const first = await tighten();
    expect(first.settled).not.toBe(ideal);
    // 中途的画面既不是开头也不是结尾，至少两张不一样的；这时卡片标着“正在画”，状态栏写着纱在收紧。
    const midway = (run: { frames: ClothFrame[]; settled: number }): ClothFrame[] =>
      run.frames.filter((f) => f.sum !== ideal && f.sum !== run.settled);
    expect(new Set(midway(first).map((f) => f.sum)).size).toBeGreaterThanOrEqual(2);
    for (const f of midway(first)) {
      expect(f.busy).toBe(true);
      expect(f.status).toBe('纱线正在收紧……');
    }
    expect(first.frames.at(-1)).toEqual({ sum: first.settled, busy: false, status: '' });

    // 算过一遍了，再切一次照样从头演一遍，停在同一个样子。
    await off.click();
    await clothReady(page);
    expect((await clothPixels(page)).sum).toBe(ideal);
    const again = await tighten();
    expect(again.settled).toBe(first.settled);
    expect(new Set(midway(again).map((f) => f.sum)).size).toBeGreaterThanOrEqual(2);

    // 刷新后从头算、从头画：和刚才停下来的一样。
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    await expect(on).toHaveAttribute('aria-pressed', 'true');
    expect((await clothPixels(page)).sum).toBe(first.settled);

    // 系统设了“减少动效”：不演过程，画面从理想走法直接换成结果。
    const context = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: page.viewportSize(),
      deviceScaleFactor: await page.evaluate(() => window.devicePixelRatio),
    });
    const quiet = await context.newPage();
    await prime(quiet, { tour: '1', clothLook: 'fabric', clothRelax: '0' });
    await open(quiet, '#heng3-top');
    await clothReady(quiet);
    expect((await clothPixels(quiet)).sum).toBe(ideal);
    const stop = await watchCloth(quiet);
    await quiet.locator('#cloth').getByRole('button', { name: '受力后', exact: true }).click();
    await clothReady(quiet);
    await settle(quiet);
    const frames = await stop();
    expect((await clothPixels(quiet)).sum).toBe(first.settled);
    expect(frames.filter((f) => f.sum !== ideal && f.sum !== first.settled)).toEqual([]);
    expect(frames.some((f) => f.status === '纱线正在收紧……')).toBe(false);
    await context.close();

    // 显卡画一帧要很久（比如浏览器拿 CPU 模拟显卡）：也不演过程。
    for (const relax of ['0', '1']) {
      const slow = await browser.newContext({
        viewport: page.viewportSize(),
        deviceScaleFactor: await page.evaluate(() => window.devicePixelRatio),
      });
      const heavy = await slow.newPage();
      await paintSpeed(heavy, false);
      await prime(heavy, { tour: '1', clothLook: 'fabric', clothRelax: relax });
      await open(heavy, '#heng3-top');
      const toggle = heavy.locator('#cloth').getByRole('button', { name: '受力后', exact: true });
      let seen: ClothFrame[];
      if (relax === '0') {
        // 先画过一张（理想走法），已经知道画得慢：切到受力后直接要结果。
        await clothReady(heavy);
        const end = await watchCloth(heavy);
        await toggle.click();
        await clothReady(heavy);
        await settle(heavy);
        seen = await end();
      } else {
        // 一打开就是受力后，还不知道快慢：画完开头那一张发现慢，剩下的不再一步步要。
        const end = await watchCloth(heavy);
        await clothReady(heavy);
        await settle(heavy);
        seen = await end();
      }
      await expect(heavy.locator('#cloth').getByRole('img')).toHaveAttribute(
        'data-renderer',
        'gpu',
      );
      expect((await clothPixels(heavy)).sum).toBe(first.settled);
      // 除了还没画的空白、开头的理想走法、最后的结果，没有别的画面。
      const blank = seen[0]?.sum;
      const between = seen.filter(
        (f) => f.sum !== blank && f.sum !== ideal && f.sum !== first.settled,
      );
      expect(between, `clothRelax=${relax}`).toEqual([]);
      await slow.close();
    }
  });

  test('松紧：受力后才有两个滑块；拖着的时候纱就接着动，松手才记住；读屏的说法和文字替代跟着变；刷新后记得', async ({
    page,
  }) => {
    // 强制逐帧演示多次收紧并刷新两次。高像素比下软件渲染需要更多时间。
    test.slow();
    // 拖着就动要看这台机器画一帧多久：这里固定当作画得快。
    await paintSpeed(page, true);
    await prime(page, { tour: '1', clothLook: 'fabric' });
    await open(page, '#heng3-top');
    const card = page.locator('#cloth');
    const canvas = card.getByRole('img');
    const warp = card.getByRole('slider', { name: '经线松紧' });
    const weft = card.getByRole('slider', { name: '纬线松紧' });
    const stored = (): Promise<(string | null)[]> =>
      page.evaluate(() => [
        window.localStorage.getItem('luo.clothTenseWarp'),
        window.localStorage.getItem('luo.clothTenseWeft'),
      ]);
    await clothReady(page);
    for (const slider of [warp, weft]) {
      await expect(slider).toBeVisible();
      await expect(slider).toHaveValue('0');
      await expect(slider).toHaveAttribute('aria-valuetext', '适中');
      await expect(slider).toHaveAttribute('min', '-4');
      await expect(slider).toHaveAttribute('max', '4');
    }
    await expect(card.getByText('松紧：这两个滑块')).toBeVisible();
    await expect(canvas).toHaveAttribute('aria-label', /纱线按受力后的位置画，/);
    const even = (await clothPixels(page)).sum;

    // 只拖、不松手（只有 input，没有 change）：纱从现在的位置接着动，中途看得见；这时还没记住。
    const move = (slider: typeof warp, value: string, type: 'input' | 'change'): Promise<void> =>
      slider.evaluate(
        (el: HTMLInputElement, [v, t]) => {
          el.value = v as string;
          el.dispatchEvent(new Event(t as string, { bubbles: true }));
        },
        [value, type],
      );
    const stop = await watchCloth(page);
    await move(warp, '4', 'input');
    await clothReady(page);
    await settle(page);
    const frames = await stop();
    const tight = (await clothPixels(page)).sum;
    expect(tight).not.toBe(even);
    const midway = frames.filter((f) => f.sum !== even && f.sum !== tight);
    expect(midway.length).toBeGreaterThanOrEqual(2);
    for (const f of midway) expect(f.status).toBe('纱线正在收紧……');
    await expect(warp).toHaveAttribute('aria-valuetext', '紧 4 档');
    await expect(canvas).toHaveAttribute(
      'aria-label',
      /纱线按受力后的位置画（经线紧 4 档、纬线适中），/,
    );
    expect(await stored()).toEqual([null, null]);
    // 松手：记住，不用再算一遍。
    await move(warp, '4', 'change');
    await clothReady(page);
    expect((await clothPixels(page)).sum).toBe(tight);
    expect(await stored()).toEqual(['4', '0']);

    // 键盘：方向键一下一档。
    await weft.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(weft).toHaveValue('-1');
    await expect(weft).toHaveAttribute('aria-valuetext', '松 1 档');
    await clothReady(page);
    expect(await stored()).toEqual(['4', '-1']);
    await move(weft, '-4', 'input');
    await move(weft, '-4', 'change');
    await clothReady(page);
    await expect(canvas).toHaveAttribute('aria-label', /（经线紧 4 档、纬线松 4 档）/);
    const dragged = await clothTone(page);
    expect((await clothPixels(page)).sum).not.toBe(tight);

    // 刷新后还是这两档；布是从理想走法按这组松紧重新算的，和一路拖过来的略有出入，整体一样。
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    await expect(warp).toHaveValue('4');
    await expect(weft).toHaveValue('-4');
    await expect(weft).toHaveAttribute('aria-valuetext', '松 4 档');
    const reloaded = await clothTone(page);
    for (const k of ['r', 'g', 'b'] as const)
      expect(Math.abs(reloaded[k] - dragged[k])).toBeLessThan(1.5);
    const fresh = (await clothPixels(page)).sum;

    // 理想走法、看结构时都没有这两个滑块；回到受力后，从头算出来的和刷新后那张一样。
    await card.getByRole('button', { name: '理想走法', exact: true }).click();
    await clothReady(page);
    await expect(warp).toBeHidden();
    await expect(card.getByText('松紧：这两个滑块')).toBeHidden();
    await expect(canvas).not.toHaveAttribute('aria-label', /档/);
    await card.getByRole('button', { name: '受力后', exact: true }).click();
    await clothReady(page);
    await expect(warp).toBeVisible();
    expect((await clothPixels(page)).sum).toBe(fresh);
    await card.getByRole('button', { name: '看结构', exact: true }).click();
    await clothReady(page);
    await expect(warp).toBeHidden();
    await expect(weft).toBeHidden();
    await expect(canvas).not.toHaveAttribute('aria-label', /档/);

    // 存下的值不认识：按适中算，画出来和一开始的一样。
    await page.evaluate(() => {
      window.localStorage.setItem('luo.clothTenseWarp', '9');
      window.localStorage.setItem('luo.clothTenseWeft', '松');
      window.localStorage.setItem('luo.clothLook', 'fabric');
    });
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    await expect(warp).toHaveValue('0');
    await expect(weft).toHaveValue('0');
    expect((await clothPixels(page)).sum).toBe(even);
  });

  test('松紧：用不了显卡时，拖着不动、松手才重画', async ({ page }) => {
    await noClothGpu(page);
    await prime(page, { tour: '1', clothLook: 'fabric' });
    await open(page, '#heng3-top');
    const card = page.locator('#cloth');
    const warp = card.getByRole('slider', { name: '经线松紧' });
    await clothReady(page);
    await expect(card.getByRole('img')).toHaveAttribute('data-renderer', 'cpu');
    const even = (await clothPixels(page)).sum;
    const move = (type: 'input' | 'change'): Promise<void> =>
      warp.evaluate((el: HTMLInputElement, t) => {
        el.value = '-4';
        el.dispatchEvent(new Event(t, { bubbles: true }));
      }, type);
    await move('input');
    await expect(warp).toHaveAttribute('aria-valuetext', '松 4 档');
    await page.waitForTimeout(400);
    await expect(card).not.toHaveAttribute('aria-busy', 'true');
    expect((await clothPixels(page)).sum).toBe(even);
    await move('change');
    await clothReady(page);
    expect((await clothPixels(page)).sum).not.toBe(even);
    await expect(card.getByRole('img')).toHaveAttribute('data-renderer', 'cpu');
    await expect(card.getByRole('img')).toHaveAttribute('aria-label', /（经线松 4 档、纬线适中）/);
    expect(await page.evaluate(() => window.localStorage.getItem('luo.clothTenseWarp'))).toBe('-4');
  });

  test('光：存下的值不认识时退回从左上方照来', async ({ page }) => {
    await prime(page, {
      tour: '1',
      clothLook: 'fabric',
      clothLightAz: '左边',
      clothLightEl: '999',
    });
    await open(page, '#si-top');
    const card = page.locator('#cloth');
    await clothReady(page);
    await expect(card.getByRole('slider', { name: '光的方向' })).toHaveValue('230');
    await expect(card.getByRole('slider', { name: '光的高低' })).toHaveValue('45');
    const fallback = (await clothPixels(page)).sum;
    await page.evaluate(() => {
      localStorage.removeItem('luo.clothLightAz');
      localStorage.removeItem('luo.clothLightEl');
    });
    await page.addInitScript(() => {
      localStorage.removeItem('luo.clothLightAz');
      localStorage.removeItem('luo.clothLightEl');
    });
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    expect((await clothPixels(page)).sum).toBe(fallback);
  });

  test('色织：选经线、纬线的颜色和排法，布跟着重画、文字替代跟着变；像真布也能用；选择记住', async ({
    page,
  }) => {
    await prime(page, { tour: '1' });
    await open(page, '#si-top');
    const card = page.locator('#cloth');
    const canvas = card.getByRole('img');
    const colors = card.getByRole('group', { name: '颜色' });
    const dyed = colors.getByRole('button', { name: '色织', exact: true });
    const warp = card.getByRole('group', { name: '经线' });
    const weft = card.getByRole('group', { name: '纬线' });
    const pattern = card.getByRole('group', { name: '排法' });
    const pressed = (group: typeof warp) => group.locator('[aria-pressed="true"]');
    /** 画布上偏蓝、偏红的像素各占多少。 */
    const tint = () =>
      canvas.evaluate((c: HTMLCanvasElement) => {
        const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? [];
        let blue = 0;
        let red = 0;
        for (let i = 0; i < d.length; i += 4) {
          if ((d[i + 2] as number) - (d[i] as number) > 30) blue++;
          if ((d[i] as number) - (d[i + 2] as number) > 80) red++;
        }
        const n = d.length / 4;
        return { blue: blue / n, red: red / n };
      });
    await clothReady(page);
    // 本色时没有配色的那几排，也没有色织的说明。
    await expect(warp).toBeHidden();
    await expect(weft).toBeHidden();
    await expect(pattern).toBeHidden();
    await expect(card.getByText('色织：纱先染好颜色再织')).toBeHidden();
    await expect(canvas).not.toHaveAttribute('aria-label', /色织/);
    const natural = await clothPixels(page);
    expect((await tint()).blue).toBeLessThan(0.005);

    // 选色织：默认经线靛蓝、纬线本白、不排条格。
    await dyed.click();
    await expect(dyed).toHaveAttribute('aria-pressed', 'true');
    await expect(warp).toBeVisible();
    await expect(warp.getByRole('button')).toHaveText([
      '本白',
      '杏黄',
      '朱红',
      '紫',
      '靛蓝',
      '墨绿',
    ]);
    await expect(pattern.getByRole('button')).toHaveText(['素', '经条', '纬条', '格子']);
    await expect(pressed(warp)).toHaveText('靛蓝');
    await expect(pressed(weft)).toHaveText('本白');
    await expect(pressed(pattern)).toHaveText('素');
    await expect(card.getByText('色织：纱先染好颜色再织')).toBeVisible();
    await clothReady(page);
    await expect(canvas).toHaveAttribute('aria-label', /色织：经线靛蓝、纬线本白；深色处是孔/);
    const indigo = await clothPixels(page);
    // 只是换了颜色：纱和孔的位置不变。
    expect(indigo.yarn).toBe(natural.yarn);
    expect(indigo.sum).not.toBe(natural.sum);
    expect((await tint()).blue).toBeGreaterThan(0.2);

    // 换经线的颜色。
    await warp.getByRole('button', { name: '朱红', exact: true }).click();
    await expect(pressed(warp)).toHaveText('朱红');
    await expect(pressed(weft)).toHaveText('本白');
    await clothReady(page);
    await expect(canvas).toHaveAttribute('aria-label', /经线朱红、纬线本白/);
    const red = await tint();
    expect(red.blue).toBeLessThan(0.005);
    expect(red.red).toBeGreaterThan(0.2);

    // 换纬线的颜色，再排成格子：两色都在。
    await weft.getByRole('button', { name: '靛蓝', exact: true }).click();
    await pattern.getByRole('button', { name: '格子', exact: true }).click();
    await expect(pressed(pattern)).toHaveText('格子');
    await card.getByRole('button', { name: '远看', exact: true }).click();
    await clothReady(page);
    await expect(canvas).toHaveAttribute(
      'aria-label',
      /经线朱红、纬线靛蓝，经线、纬线都两色相间，成格子/,
    );
    const check = await tint();
    expect(check.blue).toBeGreaterThan(0.1);
    expect(check.red).toBeGreaterThan(0.1);

    // 像真布也能色织：配色的几排还在，分色收起，衬底是灰的。
    await card.getByRole('button', { name: '像真布', exact: true }).click();
    await clothReady(page);
    await expect(dyed).toHaveAttribute('aria-pressed', 'true');
    await expect(warp).toBeVisible();
    await expect(colors.getByRole('button', { name: '分色', exact: true })).toBeHidden();
    await expect(canvas).toHaveAttribute(
      'aria-label',
      /照接近真布的样子画，纱线按受力后的位置画，远看.*色织：经线朱红、纬线靛蓝.*灰色的衬底/,
    );
    await expect(canvas).not.toHaveAttribute('aria-label', /蓝灰色/);
    const fabric = await tint();
    expect(fabric.blue).toBeGreaterThan(0.05);
    expect(fabric.red).toBeGreaterThan(0.05);

    // 刷新后都还在。
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    await expect(dyed).toHaveAttribute('aria-pressed', 'true');
    await expect(pressed(warp)).toHaveText('朱红');
    await expect(pressed(weft)).toHaveText('靛蓝');
    await expect(pressed(pattern)).toHaveText('格子');
    expect(
      await page.evaluate(() =>
        ['clothColors', 'clothWarp', 'clothWeft', 'clothStripes'].map((k) =>
          window.localStorage.getItem(`luo.${k}`),
        ),
      ),
    ).toEqual(['dyed', 'red', 'indigo', 'check']);

    // 换回本色：配色的几排收起，选过的颜色还记着。
    await colors.getByRole('button', { name: '本色', exact: true }).click();
    await expect(warp).toBeHidden();
    await clothReady(page);
    await expect(canvas).not.toHaveAttribute('aria-label', /色织/);
    await dyed.click();
    await expect(pressed(warp)).toHaveText('朱红');
  });

  test('色织：存下的值不认识时退回默认配色；织金罗的金线不染', async ({ page }) => {
    await prime(page, {
      tour: '1',
      clothColors: 'dyed',
      clothWarp: 'nope',
      clothWeft: '',
      clothStripes: 'zigzag',
    });
    await open(page, '#jin-top');
    const card = page.locator('#cloth');
    await clothReady(page);
    const pressed = (name: string) =>
      card.getByRole('group', { name }).locator('[aria-pressed="true"]');
    await expect(pressed('经线')).toHaveText('靛蓝');
    await expect(pressed('纬线')).toHaveText('本白');
    await expect(pressed('排法')).toHaveText('素');
    // 金线还是金色：又红又绿而不蓝的亮像素。
    const gold = await card.getByRole('img').evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? [];
      let n = 0;
      for (let i = 0; i < d.length; i += 4)
        if ((d[i] as number) > 180 && (d[i + 1] as number) > 140 && (d[i + 2] as number) < 110) n++;
      return n / (d.length / 4);
    });
    expect(gold).toBeGreaterThan(0.03);
  });

  test('后台线程的脚本加载不了时改在主线程画，不会一直停在“正在画”', async ({ page }) => {
    // 比如页面开着的时候站点更新了，旧的线程脚本已经不在。
    let blocked = 0;
    await page.route(/swatch\.worker[^/]*\.js/, (route) => {
      blocked++;
      return route.abort();
    });
    await open(page, '#si-top');
    await clothReady(page);
    expect(blocked).toBeGreaterThan(0);
    await expect(page.locator('.cloth__status')).toHaveText('');
    expect((await clothPixels(page)).yarn).toBeGreaterThan(0.5);
    // 之后换组织也照常画。
    const before = await clothPixels(page);
    await page.getByRole('button', { name: '二经绞纱' }).click();
    await clothReady(page);
    expect((await clothPixels(page)).sum).not.toBe(before.sum);
    // 像真布要的纱的位置也改在主线程算，再交给显卡画。
    await page.locator('#cloth').getByRole('button', { name: '像真布', exact: true }).click();
    await clothReady(page);
    await expect(page.locator('#cloth').getByRole('img')).toHaveAttribute('data-renderer', 'gpu');
    await expect(page.locator('.cloth__status')).toHaveText('');
    expect((await clothPixels(page)).yarn).toBeGreaterThan(0.3);
    // 一步一步收紧、换松紧接着走，也都在主线程照常进行。
    const settled = (await clothPixels(page)).sum;
    await page.locator('#cloth').getByRole('slider', { name: '纬线松紧' }).fill('4');
    await clothReady(page);
    await expect(page.locator('.cloth__status')).toHaveText('');
    expect((await clothPixels(page)).sum).not.toBe(settled);
  });

  test('连点几下只留最后一次的结果', async ({ page }) => {
    await prime(page);
    await open(page, '#sha-top');
    await clothReady(page);
    const card = page.locator('#cloth');
    for (const name of ['远看', '近看', '远看', '分色', '本色']) {
      await card.getByRole('button', { name, exact: true }).click();
    }
    await clothReady(page);
    const quick = await clothPixels(page);
    // 与直接打开同一状态画出来的一样。
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await clothReady(page);
    expect((await clothPixels(page)).sum).toBe(quick.sum);
  });
});

test.describe('首次访问的引导', () => {
  test('三步：照着做就前进，做完记住', async ({ page, isMobile }) => {
    test.skip(isMobile, '拖动用鼠标模拟');
    await open(page);
    const tour = page.getByRole('dialog', { name: '上手引导' });
    await expect(tour).toContainText('拖动画面转一转');
    await expect(tour).toContainText('1 / 3');
    const box = await page.locator('#viewport').boundingBox();
    if (!box) throw new Error('没有画面');
    await page.mouse.move(box.x + 200, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 300, box.y + 120, { steps: 5 });
    await page.mouse.up();
    await expect(tour).toContainText('2 / 3');
    await page.getByRole('button', { name: '下一步' }).click();
    await expect(tour).toContainText('3 / 3');
    await page.getByRole('button', { name: '综片特写' }).click();
    await expect(tour).toBeHidden();
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await expect(tour).toBeHidden();
  });

  test('可以跳过，跳过后不再出现', async ({ page }) => {
    await open(page);
    const tour = page.getByRole('dialog', { name: '上手引导' });
    await expect(tour).toBeVisible();
    await tour.getByRole('button', { name: '跳过引导' }).click();
    await expect(tour).toBeHidden();
    await page.reload();
    await page.waitForFunction(() => window.__luo !== undefined);
    await expect(tour).toBeHidden();
  });
});

test.describe('减少动态效果', () => {
  test.use({ reducedMotion: 'reduce' });
  test('默认暂停；下一步直接到位', async ({ page }) => {
    await prime(page);
    await open(page);
    expect((await state(page)).mode).toBe('pause');
    await page.getByRole('button', { name: '下一步' }).click();
    expect(await state(page)).toMatchObject({ stage: 'shed', progress: 0, mode: 'pause' });
  });
});

test.describe('没有 WebGL 时', () => {
  test('显示说明和静态示意图，文字内容照常可用', async ({ page }) => {
    await prime(page);
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ) {
        if (type.includes('webgl')) return null;
        return (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof original;
    });
    await open(page, '#san-all');
    expect(await page.evaluate(() => window.__luo?.webgl)).toBe(false);
    await expect(page.locator('.fallback')).toContainText('WebGL');
    const img = page.getByRole('img', { name: /三经绞罗的织机示意图/ });
    await expect(img).toBeVisible();
    expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    await page.getByRole('button', { name: '下一步' }).click();
    await expect(page.locator('.caption__title')).toHaveText('第 1 梭 · 开口');
    await page.getByRole('button', { name: '花罗', exact: true }).click();
    await expect(page.getByRole('img', { name: /花罗的织机示意图/ })).toBeVisible();
    // 织成的布照常画：看结构本来就不用 WebGL，像真布退回逐像素的画法。
    await clothReady(page);
    expect((await clothPixels(page)).yarn).toBeGreaterThan(0.5);
    const cloth = page.locator('#cloth');
    await cloth.getByRole('button', { name: '像真布', exact: true }).click();
    await clothReady(page);
    await expect(cloth.getByRole('img')).toHaveAttribute('data-renderer', 'cpu');
    expect((await clothPixels(page)).yarn).toBeGreaterThan(0.3);
  });

  test('上下文丢失时给出提示，恢复后继续', async ({ page }) => {
    await prime(page);
    await open(page);
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl');
      const ext = gl?.getExtension('WEBGL_lose_context');
      (window as unknown as { __ext: typeof ext }).__ext = ext;
      ext?.loseContext();
    });
    await expect(page.locator('.viewport__lost')).toBeVisible();
    await expect(page.locator('.viewport__lost')).toContainText('中断');
    const stopped = await state(page);
    await settle(page);
    expect(await state(page)).toEqual(stopped);
    expect(await page.evaluate(() => window.__luo?.fps())).toBe(0);
    await page.evaluate(() =>
      (window as unknown as { __ext: WEBGL_lose_context }).__ext.restoreContext(),
    );
    await expect(page.locator('.viewport__lost')).toBeHidden();
    await page.waitForFunction(() => (window.__luo?.fps() ?? 0) > 0);
    expect((await state(page)).mode).toBe(stopped.mode);
    if (stopped.mode === 'play') {
      await page.waitForFunction((t) => window.__luo?.state().progress !== t, stopped.progress);
    }
  });
});
