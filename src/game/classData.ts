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
    '祁康乐', '韩梓韬', '刘晨辉', '杨路超', '崔朝恒', '段铭硕', '吕旷涵', '张涛', '苑宸源', '刘嘉航',
    '乔祝祥', '时安迪', '江振亚', '刘庆翔', '冯栋涵', '郭康宁', '秦峥硕', '张嘉浩', '陈旭阳', '张科磊',
    '杨庆尧', '卢瑞锋', '张潇天', '李光辉', '常云天', '罗振营', '魏程浩', '肖兴龙', '郭佳龙', '闰嘉航',
    '姚涵珂', '杨子楚', '李润华', '王潇雅', '黄琪玉', '柴一晴', '郜英楠', '王思颖', '张诗倩', '牛艺婵',
    '马雪凡', '孙佳荣', '雷诗仪', '张欣茹', '孔新淼', '朱淑君', '雷佳彤', '张朋娟', '赵一丹', '黄嘉慧',
    '王新芳', '冯亦彤', '杨舒涵', '冯子骞', '刘姝汐', '李婧扬', '韩珊姗', '史晨茜', '李云熙', '孙颖莎',
  ],
  roles: [
    ['语文课代表', '雷诗仪'], ['数学课代表', '祁康乐'], ['英语课代表', '李婧扬'],
    ['物理课代表', '李云熙'], ['化学课代表', '孙颖莎'], ['生物课代表', '张涛'],
    ['文艺委员', '陈旭阳'], ['体育委员', '秦峥硕、韩梓韬'],
    ['值周班长', '闰嘉航'], ['值日班长', '祁康乐'],
  ],
  dutyLeader: '祁康乐',
  weekLeader: '闰嘉航',
  praise: [
    '表扬郭康宁、姚涵珂两位同学：主动帮助食堂阿姨打饭，还热心地为上厕所忘带纸的同学送纸。感谢你们的热心帮助！',
    '表扬张潇天同学：感谢你积极参与班级活动，认真完成班级任务！',
    `希望大家互相关心、互相帮助，共同建设温暖的${CLASS_SHORT}。`,
  ],
  reminders: [
    '郭康宁：请勿在校长办公室抽烟。',
    '吕旷涵、刘晨辉：上课期间请勿打闹。',
    '陈旭阳：上课口渴的话，等下课再喝水哦，请注意课堂秩序。',
    '闰嘉航：请拉好校服拉链，按规定穿着校服。',
  ],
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
