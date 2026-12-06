import { classData } from './classData';

/** 职务和名单都来自 classData（默认是作者班级的名单，玩家可在“班级名单”窗口导入自己的）；其余任务是游戏中的暂定安排。 */
export const fixedClassRoles: readonly (readonly [string, string])[] = classData.roles;
export const classRoster: readonly string[] = classData.roster;

const fixedStudents = new Set(fixedClassRoles.flatMap(([, names]) => names.split('、').map((n) => n.trim())));
/** 没有指定职务的同学（默认名单是 50 位） */
const available = classRoster.filter((name) => !fixedStudents.has(name));
const taskNames = ['黑板清洁', '讲台整理', '地面清扫', '窗台整理', '课桌整理', '图书管理', '设备检查', '作业收发', '早读组织', '课间秩序'];

/** 固定种子的随机打乱：每次打开游戏结果都一样，但不是按名单顺序 */
function shuffled<T>(list: readonly T[], seed: number): T[] {
  const out = [...list];
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 游戏里的暂定日常任务（随机分配，不是真实职务）：10 项任务平均分；班务栏每项最多写得下 6 人 */
const drawn = shuffled(available, 20261125);
const per = Math.min(6, Math.max(1, Math.ceil(drawn.length / taskNames.length)));
export const classTaskGroups = taskNames.map((task, index) => ({ task, students: drawn.slice(index * per, index * per + per) }));
