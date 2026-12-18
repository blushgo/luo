/**
 * 全部界面文案集中在这里。界面代码不出现硬编码字符串；
 * 增加语言时照这个结构再写一份即可。
 */
export const zhCN = {
  title: '罗的织造',
  /** M1 阶段的临时页面：只有模型线框，没有正式界面。 */
  dev: {
    notice: '模型线框预览（M1）。正式的 3D 界面在后续里程碑加入。',
    views: { iso: '轴测', side: '侧视', top: '俯视布面' },
  },
  weaves: {
    gauze: { name: '二经绞纱' },
    hengluo3: { name: '横罗·三梭' },
    hengluo5: { name: '横罗·五梭' },
  },
  stages: {
    twist: '绞转',
    shed: '开口',
    insert: '投纬',
    beat: '打纬',
    takeup: '卷取并综平',
  },
} as const;

/** 文案表的结构，其他语言须保持一致。 */
export type Content = typeof zhCN;
