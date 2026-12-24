import { ArrowRight, FolderOpen, LockKeyhole } from 'lucide-react'
import { BrandMark } from './BrandMark'

export function Welcome({
  onChoose,
  version
}: {
  onChoose: () => void
  version?: string | null
}): React.JSX.Element {
  return (
    <main className="welcome">
      <div className="welcome-aura" aria-hidden="true" />
      <section className="welcome-inner" aria-labelledby="welcome-title">
        <div className="welcome-logo-wrap">
          <BrandMark size={84} title="SheetPocket" />
        </div>
        <p className="welcome-eyebrow">你的本地 Excel 工作区</p>
        <h1 id="welcome-title">表格，就在手边。</h1>
        <p className="welcome-lead">
          选择一个文件夹，SheetPocket 会递归整理所有 Excel 工作簿。
          <br />
          子表、内容、更新，一眼就清楚。
        </p>
        <button type="button" className="welcome-cta" onClick={onChoose}>
          <FolderOpen size={19} aria-hidden="true" />
          选择表格文件夹
          <ArrowRight size={17} aria-hidden="true" />
        </button>
        <div className="welcome-features" aria-label="主要功能">
          <span>递归加载</span>
          <i aria-hidden="true" />
          <span>子表概览</span>
          <i aria-hidden="true" />
          <span>内容快搜</span>
          <i aria-hidden="true" />
          <span>Git / SVN 更新</span>
        </div>
        <p className="welcome-note">
          <LockKeyhole size={13} aria-hidden="true" />
          所有内容只在这台电脑上读取 · 支持 .xlsx / .xlsm / .xlsb / .xls
          {version ? ` · v${version}` : ''}
        </p>
      </section>
    </main>
  )
}
