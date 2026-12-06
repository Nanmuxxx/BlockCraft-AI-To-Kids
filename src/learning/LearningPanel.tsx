import { useEffect, useState } from 'react'
import { STEPS, emptyProgress, parseProgress, type LearningProgress } from './course'
import { PROGRESS_KEY } from './storage'
import './learning.css'

export function LearningPanel({ hasProject, disabled, onStart, saveState, recoveryError }: {
  hasProject: boolean; disabled: boolean; onStart: () => void; saveState: string; recoveryError: string
}) {
  const [progress, setProgress] = useState<LearningProgress>(emptyProgress)
  const [storageError, setStorageError] = useState('')
  const [ready, setReady] = useState(false)
  useEffect(() => {
    try { const saved = localStorage.getItem(PROGRESS_KEY); if (saved) setProgress(parseProgress(saved)) }
    catch { setStorageError('无法读取学习笔记，原记录未覆盖。请先导出浏览器中已有数据。') }
    setReady(true)
  }, [])
  function update(next: LearningProgress) {
    setProgress(next)
    if (storageError) return
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(next)) }
    catch { setStorageError('学习笔记未能保存，请复制笔记并检查浏览器存储。') }
  }
  const step = STEPS[progress.step]
  function exportNotes() {
    const content = ['BlockCraft AI · 第一课学习记录（学生自述）', ...STEPS.map((s, i) => `${s.title} · ${s.label}\n${progress.notes[i] || '尚未记录'}\n自述完成：${progress.completed[i] ? '是' : '否'}`)].join('\n\n')
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a'); link.href = url; link.download = '我的零花钱App-学习记录.txt'; link.click(); URL.revokeObjectURL(url)
  }
  return <section className="learn-panel" aria-label="第一课学习任务">
    <div className="learn-heading"><div><span className="learn-kicker">BLOCKCRAFT LEARN · 体验首版</span><h2>第一课：我的零花钱记录 App</h2><p>用功能积木和 AI 协作，走完一次软件创造。建议 45 分钟，10–14 岁在教师或家长指导下体验。</p></div><a className="btn-secondary" href="https://nanmuxxx-blockcraft-ai-test-7a2adbb-20261020.ms.show" target="_blank" rel="noopener noreferrer">返回创作版 ↗</a></div>
    <div className="learn-actions"><button className="btn-primary" type="button" disabled={disabled || !ready || hasProject} onClick={onStart}>{hasProject ? '学习项目已打开' : '开始第一课 · 加载离线模板'}</button><span role="status">{saveState}</span><button className="btn-secondary" type="button" onClick={exportNotes}>下载学习记录</button></div>
    <p className="learn-storage">作品与笔记仅保存在当前浏览器、当前网址；清除站点数据或换设备后无法恢复。请定期下载项目 JSON / ZIP 和学习记录。不要录入真实个人信息。</p>
    {recoveryError && <p role="alert">{recoveryError}</p>}{storageError && <p role="alert">{storageError}</p>}
    <fieldset className="learn-editor" disabled={disabled || !ready}><nav className="learn-steps" aria-label="五步创作法">{STEPS.map((s, i) => <button type="button" key={s.title} aria-current={progress.step === i ? 'step' : undefined} onClick={() => update({ ...progress, step: i })}><b>{s.title}</b><span>{s.label}</span>{progress.completed[i] && <small>已自述完成</small>}</button>)}</nav>
    <div className="learn-task"><div><h3>{step.title} · {step.label}</h3><p>{step.task}</p><details><summary>需要一点帮助？</summary><p>{step.hint}</p></details></div><div><label htmlFor="learning-notes">我的思考 / 测试记录</label><textarea id="learning-notes" maxLength={2000} rows={3} value={progress.notes[progress.step]} placeholder="用自己的话记下来，也可以请老师代为记录。" onChange={e => update({ ...progress, notes: progress.notes.map((n, i) => i === progress.step ? e.target.value : n) })} /><label className="learn-check"><input type="checkbox" checked={progress.completed[progress.step]} onChange={e => update({ ...progress, completed: progress.completed.map((c, i) => i === progress.step ? e.target.checked : c) })} />我已尝试，并留下自己的记录（自述）</label></div></div>
  </fieldset></section>
}
