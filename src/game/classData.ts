/**
 * 第五十一轮：班级名单可以由玩家自己导入。
 * 游戏里出现名字的地方——班务栏（职务、暂定任务）、表扬栏、班级提醒、后黑板班级日志——都从这里读。
 * 默认值是作者班级的名单；玩家在开始 / 暂停界面的“班级名单”窗口里粘贴或导入文件后，存在本机浏览器
 * （localStorage），不会上传到任何地方。重新进入教室时生效。
 */
export interface ClassData {
  /** 全班名单（班务栏的暂定任务从没有职务的同学里随机分配） */
  roster: string[];
  /** [职务, 姓名]，一个职务可以有多人，用“、”隔开 */
  roles: [string, string][];
  /** 后黑板班级日志第一行 */
  dutyLeader: string;
  weekLeader: string;
  /** 左侧“表扬栏”：每项一段 */
  praise: string[];
  /** 右侧“班级提醒”：每项一条 */
  reminders: string[];
}

/**
 * 班级名称：界面副标题、前黑板公告纸的落款、挂在红色立管上的班级牌都读它。
 * 换成别的班只改这两行即可（这是写进代码的默认值，所有人打开都看到新的）。
 */
export const CLASS_NAME = '高三六班';
/** 班级牌那一小块位置放不下的长名字，用它 */
export const CLASS_SHORT = '六班';

export const DEFAULT_CLASS_DATA: ClassData = {
  roster: [
    '高立奥', '郭家用', '闫帅琪', '贺永昌', '付苗苗', '李梦迪', '郑凯笛', '刘文阳', '悦梓宸', '冯文经',
    '王俊颖', '梁家琦', '卢佳慧', '王诗琪', '邓佳薇', '陈好', '张冰冰', '丁一鸣', '武一纯', '宋佳慧',
    '赵晓宁', '袁玉翘', '王筱雅', '张梦瑶', '宋鑫垚', '闫泉莹', '户肖静', '冉小如', '申语凡', '刘瑞月',
    '刘雨彤', '曹粉银', '王裕', '张丹', '郭双福', '王小如', '杨梓涵', '樊鑫如', '缑宇路', '韩子怡',
    '贺研洁', '郭书含', '魏欣妍', '刘家兴', '王森博', '祁奥腾', '毛乾隧',
  ],
  roles: [
    ['语文课代表', ''], ['数学课代表', '户肖静、贺永昌'], ['英语课代表', ''],
    ['物理课代表', ''], ['化学课代表', ''], ['生物课代表', ''],
    ['文艺委员', ''], ['体育委员', ''],
    ['值周班长', '高立奥'], ['值日班长', '闫帅琪'],
  ],
  dutyLeader: '闫帅琪',
  weekLeader: '高立奥',
  praise: [
    '表扬闫帅琪同学拾金不昧，捡到100元现金立马贡献到班费中。',
    '表扬贺永昌、郭家用同学，积极为上厕所忘带纸的高立奥带卫生纸。',
    `希望大家互相关心、互相帮助，共同构建温暖的${CLASS_SHORT}。`,
  ],
  reminders: ['提醒武一纯、缑宇路上课不专心，张冰冰上课打瞌睡，请大家引以为戒。'],
};

/** 班务栏、公告纸的版面放得下的上限（超出的部分不显示，窗口里会提示） */
export const CLASS_LIMITS = { roster: 120, roles: 10, praise: 4, reminders: 6, nameLen: 8, lineLen: 80 };

const KEY = 'hs3d.classData.v1';

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const nameList = (s: string) =>
  s
    .split(/[\n,，、;；\t ]+/)
    .map((n) => n.trim())
    .filter(Boolean);

/** Validate anything (parsed JSON, older saves) into a usable ClassData; missing parts fall back to the defaults. */
export function normalizeClassData(raw: unknown): ClassData {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof ClassData, unknown>>;
  const L = CLASS_LIMITS;
  const strs = (v: unknown, max: number, len: number, fb: string[]) =>
    Array.isArray(v) ? v.map((x) => clean(x, len)).filter(Boolean).slice(0, max) : fb;
  const roster = Array.isArray(d.roster) ? [...new Set(strs(d.roster, L.roster, L.nameLen, []))] : DEFAULT_CLASS_DATA.roster;
  const roles = Array.isArray(d.roles)
    ? (d.roles as unknown[])
        .map((r) => (Array.isArray(r) ? ([clean(r[0], 12), clean(r[1], 40)] as [string, string]) : null))
        .filter((r): r is [string, string] => !!r && !!r[0])
        .slice(0, L.roles)
    : DEFAULT_CLASS_DATA.roles;
  return {
    roster,
    roles,
    dutyLeader: typeof d.dutyLeader === 'string' ? clean(d.dutyLeader, L.nameLen) : DEFAULT_CLASS_DATA.dutyLeader,
    weekLeader: typeof d.weekLeader === 'string' ? clean(d.weekLeader, L.nameLen) : DEFAULT_CLASS_DATA.weekLeader,
    praise: strs(d.praise, L.praise, L.lineLen, DEFAULT_CLASS_DATA.praise),
    reminders: strs(d.reminders, L.reminders, L.lineLen, DEFAULT_CLASS_DATA.reminders),
  };
}

export function loadClassData(): ClassData {
  try {
    const s = localStorage.getItem(KEY);
    if (s) return normalizeClassData(JSON.parse(s));
  } catch {
    /* private window / blocked storage / broken save: use the defaults */
  }
  return DEFAULT_CLASS_DATA;
}
export function saveClassData(d: ClassData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(normalizeClassData(d)));
    return true;
  } catch {
    return false;
  }
}
export function clearClassData() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing saved */
  }
}
export function hasCustomClassData() {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

/** The data the classroom is built from (read once when the game starts). */
export const classData: ClassData = loadClassData();

// ------------------------------------------------------------------ text format (import / export)
const SECTIONS = { roster: '名单', roles: '职务', dutyLeader: '值日班长', weekLeader: '值周班长', praise: '表扬栏', reminders: '班级提醒' } as const;

/** A plain-text file people can edit in Notepad: sections in [brackets], one item per line. */
export function classDataToText(d: ClassData): string {
  return [
    '# 高中教室 3D · 班级名单（一行一项；以 # 开头的是注释）',
    `[${SECTIONS.roster}]`,
    '# 可以一行一个，也可以用逗号、顿号或空格隔开',
    ...chunk(d.roster, 10).map((r) => r.join('、')),
    '',
    `[${SECTIONS.roles}]`,
    '# 格式：职务：姓名（多人用顿号隔开），最多 10 行',
    ...d.roles.map(([r, n]) => `${r}：${n}`),
    '',
    `[${SECTIONS.dutyLeader}]`,
    d.dutyLeader,
    '',
    `[${SECTIONS.weekLeader}]`,
    d.weekLeader,
    '',
    `[${SECTIONS.praise}]`,
    '# 每行一段，最多 4 段',
    ...d.praise,
    '',
    `[${SECTIONS.reminders}]`,
    '# 每行一条，最多 6 条',
    ...d.reminders,
    '',
  ].join('\n');
}

function chunk<T>(a: T[], n: number) {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
  return out;
}

/**
 * Read the text format above, a JSON export, or — with no [sections] at all — a bare list of names.
 * Sections that are missing keep their current value (so a file with only [名单] just replaces the roster).
 */
export function parseClassText(text: string, base: ClassData): { data: ClassData; notes: string[] } {
  const notes: string[] = [];
  const t = text.replace(/^﻿/, '').trim();
  if (t.startsWith('{')) {
    try {
      return { data: normalizeClassData({ ...base, ...JSON.parse(t) }), notes };
    } catch {
      notes.push('看起来是 JSON，但格式不对，已按普通文本读取。');
    }
  }
  const byName = Object.fromEntries(Object.entries(SECTIONS).map(([k, v]) => [v, k])) as Record<string, keyof ClassData>;
  const lines = t.split(/\r?\n/);
  const found: Partial<Record<keyof ClassData, string[]>> = {};
  let cur: keyof ClassData | null = null;
  let any = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^[[【](.+?)[\]】]$/.exec(line);
    if (m) {
      cur = byName[m[1].trim()] ?? null;
      any = true;
      if (!cur) notes.push(`不认识的分区“${m[1]}”，已跳过。`);
      else found[cur] = [];
      continue;
    }
    if (!any) (found.roster ??= []).push(line);
    else if (cur) found[cur]!.push(line);
  }
  const d: ClassData = { ...base };
  // a column copied from a spreadsheet often brings its header along
  if (found.roster) d.roster = found.roster.flatMap(nameList).filter((n) => !/^(姓名|名字|学生姓名|学生|name|names)$/i.test(n));
  if (found.roles)
    d.roles = found.roles.map((l) => {
      const i = l.search(/[:：]/);
      return (i < 0 ? [l, ''] : [l.slice(0, i), l.slice(i + 1)]) as [string, string];
    });
  if (found.dutyLeader) d.dutyLeader = found.dutyLeader[0] ?? '';
  if (found.weekLeader) d.weekLeader = found.weekLeader[0] ?? '';
  if (found.praise) d.praise = found.praise;
  if (found.reminders) d.reminders = found.reminders;
  const out = normalizeClassData(d);
  const L = CLASS_LIMITS;
  if ((found.roles?.length ?? 0) > L.roles) notes.push(`职务最多 ${L.roles} 行，多出的没有导入。`);
  if ((found.praise?.length ?? 0) > L.praise) notes.push(`表扬栏最多 ${L.praise} 段，多出的没有导入。`);
  if ((found.reminders?.length ?? 0) > L.reminders) notes.push(`班级提醒最多 ${L.reminders} 条，多出的没有导入。`);
  if (d.roster.length > L.roster) notes.push(`名单最多 ${L.roster} 人，多出的没有导入。`);
  if (d.roster.some((n) => n.length > L.nameLen)) notes.push(`超过 ${L.nameLen} 个字的名字已截短。`);
  return { data: out, notes };
}

/** How many people the duty board can actually show (10 tasks × 6) */
export function unassignedShown(d: ClassData) {
  const fixed = new Set(d.roles.flatMap(([, n]) => n.split('、').map((x) => x.trim())));
  const free = d.roster.filter((n) => !fixed.has(n)).length;
  return { free, shown: Math.min(free, 60) };
}
