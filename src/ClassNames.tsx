import { useMemo, useRef, useState } from 'react';
import { CLASS_LIMITS, DEFAULT_CLASS_DATA, classData, classDataToText, clearClassData, hasCustomClassData, parseClassText, saveClassData, unassignedShown } from './game/classData';

/**
 * 第五十一轮：“班级名单”窗口。玩家可以粘贴、编辑或从文件导入自己班的名单、职务、表扬和提醒，
 * 保存在这台设备的浏览器里，重新载入教室后，班务栏、表扬栏、班级提醒和后黑板班级日志都会换成新的名字。
 */
export function ClassNames({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState(() => classDataToText(classData));
  const [msg, setMsg] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const custom = hasCustomClassData();

  // live check of what the text would give
  const parsed = useMemo(() => parseClassText(text, classData), [text]);
  const d = parsed.data;
  const board = unassignedShown(d);

  const importFile = async (f: File) => {
    const t = await f.text();
    setText(t);
    setMsg(`已读入“${f.name}”，确认无误后点“保存并重新载入”。`);
  };
  const exportFile = () => {
    const blob = new Blob(['﻿' + text.replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '班级名单.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const save = () => {
    if (!saveClassData(d)) {
      setMsg('保存失败：这个浏览器不允许本地存储（例如无痕模式）。');
      return;
    }
    location.reload();
  };
  const reset = () => {
    clearClassData();
    location.reload();
  };

  return (
    <div className="cn-backdrop" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="cn-dialog" role="dialog" aria-modal="true" aria-label="班级名单">
        <div className="cn-head">
          <h2>班级名单</h2>
          <span className="cn-state">{custom ? '正在使用：你导入的名单' : '正在使用：默认名单'}</span>
        </div>
        <p className="cn-intro">
          把你们班的名单粘贴到下面（或从 .txt 文件导入），保存后会出现在班务栏、表扬栏、班级提醒和后黑板的班级日志上。
          只保存在这台设备的浏览器里，不会上传。
        </p>
        <textarea className="cn-text" value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} aria-label="名单内容" />
        <div className="cn-summary">
          名单 {d.roster.length} 人 · 职务 {d.roles.length} 行 · 班务栏任务里显示 {board.shown} 人
          {board.free > board.shown ? `（另有 ${board.free - board.shown} 人放不下）` : ''} · 表扬 {d.praise.length} 段 · 提醒 {d.reminders.length} 条
        </div>
        {parsed.notes.length > 0 && (
          <ul className="cn-notes">
            {parsed.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        {msg && <p className="cn-msg">{msg}</p>}
        <p className="cn-help">
          格式：用 [名单] [职务] [值日班长] [值周班长] [表扬栏] [班级提醒] 分区，一行一项；只写名字、不写分区时，整段当作名单。
          没写的分区保持不变。上限：名单 {CLASS_LIMITS.roster} 人、职务 {CLASS_LIMITS.roles} 行、表扬 {CLASS_LIMITS.praise} 段、提醒 {CLASS_LIMITS.reminders} 条。
        </p>
        <div className="cn-actions">
          <input ref={file} type="file" accept=".txt,.json,.csv,text/plain,application/json" hidden onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} />
          <button className="switch-btn" onClick={() => file.current?.click()}>从文件导入</button>
          <button className="switch-btn" onClick={exportFile}>导出为文件</button>
          <button className="switch-btn" onClick={() => setText(classDataToText(DEFAULT_CLASS_DATA))}>填入默认名单</button>
          {custom && (
            <button className="switch-btn" onClick={reset}>
              清除我导入的名单
            </button>
          )}
          <span className="cn-spacer" />
          <button className="switch-btn" onClick={onClose}>取消</button>
          <button className="start cn-save" onClick={save}>保存并重新载入</button>
        </div>
      </div>
    </div>
  );
}
