import { GAOKAO_DATE } from './config';

/**
 * 高考倒计时的时间计算（第十八轮）。只用真实系统时间换算到北京时间，和游戏内的太阳时间、季节、加速完全无关。
 * 天数按日历日期相减（两个日期都放在 UTC 零点再相减，结果是精确整数），不对毫秒差向下取整，
 * 因此与电脑所在时区、夏令时和一天中的几点都无关。
 */
export interface CalendarDate {
  year: number;
  month: number; // 1–12
  day: number;
}

let fmt: Intl.DateTimeFormat | null | undefined;
/** Today's calendar date in Beijing for the given instant. */
export function beijingDate(now: Date): CalendarDate {
  if (fmt === undefined) {
    try {
      fmt = new Intl.DateTimeFormat('en-US', { timeZone: GAOKAO_DATE.timeZone, year: 'numeric', month: 'numeric', day: 'numeric' });
    } catch {
      fmt = null; // no time-zone data: China has a fixed UTC+8 offset (no daylight saving)
    }
  }
  if (fmt) {
    const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]));
    return { year: +p.year, month: +p.month, day: +p.day };
  }
  const t = new Date(now.getTime() + GAOKAO_DATE.utcOffsetHours * 3600e3);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

export interface Countdown {
  /** Beijing date it was computed for */
  today: CalendarDate;
  /** the gaokao it counts down to (configured default date, not an official one) */
  target: CalendarDate;
  /** whole calendar days from today to the target date */
  days: number;
}

export function gaokaoCountdown(now = new Date()): Countdown {
  const today = beijingDate(now);
  const target = { year: today.year + GAOKAO_DATE.yearsAhead, month: GAOKAO_DATE.month, day: GAOKAO_DATE.day };
  const days = Math.round((Date.UTC(target.year, target.month - 1, target.day) - Date.UTC(today.year, today.month - 1, today.day)) / 86400000);
  return { today, target, days };
}
