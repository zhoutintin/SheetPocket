import type { ReactNode } from 'react'
import {
  CheckCircle2,
  ChevronRight,
  CircleX,
  FolderTree,
  GitBranch,
  History,
  Info,
  LoaderCircle,
  Square,
  TriangleAlert,
  X
} from 'lucide-react'
import type { VcsKind, VcsTarget, VcsUpdateResult } from '@shared/types'
import { formatNumber, normalizeDisplayText } from '../format'
import type { NoticeState, VcsDialogState } from '../types'
import { Modal } from './Modal'

interface DialogCloseProps {
  onClose: () => void
}

function DialogHeader({
  titleId,
  title,
  onClose,
  icon,
  dismissible = true
}: {
  titleId: string
  title: string
  onClose?: () => void
  icon?: ReactNode
  dismissible?: boolean
}): React.JSX.Element {
  return (
    <div className="dialog-head">
      <div className="dialog-title-row">
        {icon}
        <h2 id={titleId}>{title}</h2>
      </div>
      {dismissible && onClose && (
        <button
          type="button"
          className="dialog-close"
          aria-label="关闭对话框"
          title="关闭"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function DialogActions({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className="dialog-actions">{children}</div>
}

function detailBlock(detail?: string | null): React.JSX.Element | null {
  if (!detail || !detail.trim()) return null
  return (
    <details className="tech-details dialog-details">
      <summary>技术详情</summary>
      <pre>{detail}</pre>
    </details>
  )
}

function kindIcon(kind: VcsKind, size = 16): React.JSX.Element {
  return kind === 'git' ? (
    <GitBranch size={size} aria-hidden="true" />
  ) : (
    <History size={size} aria-hidden="true" />
  )
}

function kindName(kind: VcsKind): string {
  return kind === 'git' ? 'Git 仓库' : 'SVN 工作副本'
}

function resultPresentation(result: VcsUpdateResult): {
  title: string
  icon: ReactNode
  tone: 'success' | 'warning' | 'danger' | 'neutral'
} {
  if (result.code === 'conflict') {
    return {
      title: '更新完成，但有冲突',
      icon: <TriangleAlert size={20} aria-hidden="true" />,
      tone: 'warning'
    }
  }
  if (result.code === 'diverged') {
    return {
      title: '本地与远程已经分叉',
      icon: <TriangleAlert size={20} aria-hidden="true" />,
      tone: 'warning'
    }
  }
  if (result.code === 'blocked') {
    return {
      title: '更新已暂停',
      icon: <TriangleAlert size={20} aria-hidden="true" />,
      tone: 'warning'
    }
  }
  if (result.code === 'cancelled') {
    return {
      title: '更新已取消',
      icon: <CircleX size={20} aria-hidden="true" />,
      tone: 'neutral'
    }
  }
  if (result.code === 'busy') {
    return {
      title: '已有更新在进行',
      icon: <Info size={20} aria-hidden="true" />,
      tone: 'neutral'
    }
  }
  return {
    title: '更新没有完成',
    icon: <CircleX size={20} aria-hidden="true" />,
    tone: 'danger'
  }
}

interface VcsDialogsProps {
  state: VcsDialogState
  onClose: () => void
  onChooseTarget: (target: VcsTarget) => void
  onConfirmScope: (kind: VcsKind) => void
  onCancelUpdate: () => void
}

export function VcsDialogs({
  state,
  onClose,
  onChooseTarget,
  onConfirmScope,
  onCancelUpdate
}: VcsDialogsProps): React.JSX.Element {
  if (state.type === 'choice') {
    return (
      <Modal labelledBy="vcs-title" onClose={onClose}>
        <DialogHeader
          titleId="vcs-title"
          title="选择要更新的版本库"
          onClose={onClose}
          icon={<FolderTree size={19} aria-hidden="true" />}
        />
        <p className="dialog-lead">
          这个文件夹同时包含 Git 和 SVN 的信息。请选择这次要更新的一种。
        </p>
        <div className="vcs-choice-list">
          {state.targets.map((target) => (
            <button
              type="button"
              className="vcs-choice"
              key={target.kind}
              onClick={() => onChooseTarget(target)}
            >
              <span className="vcs-choice-icon">{kindIcon(target.kind, 18)}</span>
              <span className="vcs-choice-text">
                <strong>{target.kind === 'git' ? 'Git 工作区' : 'SVN 工作副本'}</strong>
                <span>
                  {target.state === 'blocked'
                    ? target.blockedReason ?? '暂时不可用'
                    : target.kind === 'git'
                      ? `${target.branch ?? '当前分支'} → ${target.upstream ?? '未设置上游'}`
                      : target.upstream ?? target.repoRoot}
                </span>
              </span>
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          ))}
        </div>
        <DialogActions>
          <button type="button" className="btn" onClick={onClose} autoFocus>
            取消
          </button>
        </DialogActions>
      </Modal>
    )
  }

  if (state.type === 'confirm') {
    const { result, kind } = state
    return (
      <Modal labelledBy="vcs-title" onClose={onClose}>
        <DialogHeader
          titleId="vcs-title"
          title="确认更新范围"
          onClose={onClose}
          icon={<FolderTree size={19} aria-hidden="true" />}
        />
        <p className="dialog-lead">{result.message}</p>
        <div className="dialog-path">
          <FolderTree size={15} aria-hidden="true" />
          <span title={result.repoRoot ?? ''}>{result.repoRoot}</span>
        </div>
        {result.branch && (
          <div className="dialog-context">
            <span>{result.branch}</span>
            {result.upstream && (
              <>
                <span aria-hidden="true">→</span>
                <span>{result.upstream}</span>
              </>
            )}
          </div>
        )}
        <p className="dialog-note">
          {kind === 'git'
            ? 'Git 只会快进更新，不会强制重置或覆盖未提交的修改。'
            : 'SVN 更新会把冲突文件保留下来并提示你处理。'}
        </p>
        <DialogActions>
          <button type="button" className="btn" onClick={onClose} autoFocus>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onConfirmScope(kind)}
          >
            更新整个{kind === 'git' ? '仓库' : '工作副本'}
          </button>
        </DialogActions>
      </Modal>
    )
  }

  if (state.type === 'running') {
    return (
      <Modal labelledBy="vcs-title" onClose={onClose} dismissible={false}>
        <DialogHeader
          titleId="vcs-title"
          title={state.kind === 'git' ? '正在更新 Git 仓库' : '正在更新 SVN 工作副本'}
          icon={<LoaderCircle size={19} className="spin" aria-hidden="true" />}
          dismissible={false}
        />
        <p className="dialog-lead">正在和远程版本库同步，请不要关闭窗口。</p>
        <ol className="update-steps" aria-live="polite">
          {state.logs.map((log, index) => (
            <li
              key={`${log.phase}:${index}:${log.message}`}
              className={index === state.logs.length - 1 ? 'is-current' : 'is-done'}
            >
              <span className="step-marker" aria-hidden="true">
                {index === state.logs.length - 1 ? (
                  <LoaderCircle size={13} className="spin" />
                ) : (
                  <CheckCircle2 size={13} />
                )}
              </span>
              <span>{log.message}</span>
            </li>
          ))}
        </ol>
        <DialogActions>
          {state.cancellable ? (
            <>
              <span className="dialog-caption">现在可以停止获取远程信息</span>
              <button
                type="button"
                className="btn btn-quiet-danger"
                onClick={onCancelUpdate}
                disabled={state.cancelling}
                autoFocus
              >
                {state.cancelling ? (
                  <LoaderCircle size={14} className="spin" aria-hidden="true" />
                ) : (
                  <Square size={12} aria-hidden="true" />
                )}
                {state.cancelling ? '正在停止…' : '停止更新'}
              </button>
            </>
          ) : (
            <span className="dialog-caption">更新正在进行，请稍候…</span>
          )}
        </DialogActions>
      </Modal>
    )
  }

  const presentation = resultPresentation(state.result)
  return (
    <Modal labelledBy="vcs-title" onClose={onClose}>
      <DialogHeader
        titleId="vcs-title"
        title={presentation.title}
        onClose={onClose}
        dismissible
        icon={
          <span className={`dialog-status-icon tone-${presentation.tone}`}>
            {presentation.icon}
          </span>
        }
      />
      <p className="dialog-lead">{state.result.message}</p>
      {state.result.conflicts.length > 0 && (
        <div className="conflict-list">
          <strong>冲突文件</strong>
          <ul>
            {state.result.conflicts.slice(0, 12).map((conflict) => (
              <li key={conflict} title={conflict}>
                {normalizeDisplayText(conflict)}
              </li>
            ))}
          </ul>
          {state.result.conflicts.length > 12 && (
            <span>还有 {state.result.conflicts.length - 12} 个文件，详见技术详情。</span>
          )}
        </div>
      )}
      {detailBlock(state.result.detail)}
      <DialogActions>
        <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>
          知道了
        </button>
      </DialogActions>
    </Modal>
  )
}

export function NoticeDialog({
  notice,
  onClose
}: {
  notice: NoticeState
  onClose: () => void
}): React.JSX.Element {
  const tone = notice.tone ?? 'info'
  return (
    <Modal labelledBy="notice-title" onClose={onClose}>
      <DialogHeader
        titleId="notice-title"
        title={notice.title}
        onClose={onClose}
        icon={
          <span className={`dialog-status-icon tone-${tone === 'info' ? 'neutral' : tone}`}>
            {tone === 'info' ? (
              <Info size={20} aria-hidden="true" />
            ) : (
              <TriangleAlert size={20} aria-hidden="true" />
            )}
          </span>
        }
      />
      <p className="dialog-lead">{notice.message}</p>
      {notice.lines && notice.lines.length > 0 && (
        <ul className="notice-list">
          {notice.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {detailBlock(notice.detail)}
      <DialogActions>
        <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>
          知道了
        </button>
      </DialogActions>
    </Modal>
  )
}
