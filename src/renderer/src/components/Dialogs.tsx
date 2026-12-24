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
          aria-label="Close dialog"
          title="Close"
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
      <summary>Technical details</summary>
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
  return kind === 'git' ? 'Git repository' : 'SVN working copy'
}

function resultPresentation(result: VcsUpdateResult): {
  title: string
  icon: ReactNode
  tone: 'success' | 'warning' | 'danger' | 'neutral'
} {
  if (result.code === 'conflict') {
    return {
      title: 'Updated with conflicts',
      icon: <TriangleAlert size={20} aria-hidden="true" />,
      tone: 'warning'
    }
  }
  if (result.code === 'diverged') {
    return {
      title: 'Local and remote have diverged',
      icon: <TriangleAlert size={20} aria-hidden="true" />,
      tone: 'warning'
    }
  }
  if (result.code === 'blocked') {
    return {
      title: 'Update paused',
      icon: <TriangleAlert size={20} aria-hidden="true" />,
      tone: 'warning'
    }
  }
  if (result.code === 'cancelled') {
    return {
      title: 'Update cancelled',
      icon: <CircleX size={20} aria-hidden="true" />,
      tone: 'neutral'
    }
  }
  if (result.code === 'busy') {
    return {
      title: 'An update is already running',
      icon: <Info size={20} aria-hidden="true" />,
      tone: 'neutral'
    }
  }
  return {
    title: 'Update did not finish',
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
          title="Choose what to update"
          onClose={onClose}
          icon={<FolderTree size={19} aria-hidden="true" />}
        />
        <p className="dialog-lead">
          This folder contains both Git and SVN metadata. Choose one to update.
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
                <strong>{target.kind === 'git' ? 'Git workspace' : 'SVN working copy'}</strong>
                <span>
                  {target.state === 'blocked'
                    ? target.blockedReason ?? 'Unavailable'
                    : target.kind === 'git'
                      ? `${target.branch ?? 'Current branch'} → ${target.upstream ?? 'No upstream'}`
                      : target.upstream ?? target.repoRoot}
                </span>
              </span>
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          ))}
        </div>
        <DialogActions>
          <button type="button" className="btn" onClick={onClose} autoFocus>
            Cancel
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
          title="Confirm update scope"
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
            ? 'Git will only fast-forward. It will not reset or overwrite uncommitted changes.'
            : 'SVN will keep conflicted files and ask you to resolve them.'}
        </p>
        <DialogActions>
          <button type="button" className="btn" onClick={onClose} autoFocus>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onConfirmScope(kind)}
          >
            Update entire {kind === 'git' ? 'repository' : 'working copy'}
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
          title={state.kind === 'git' ? 'Updating Git repository' : 'Updating SVN working copy'}
          icon={<LoaderCircle size={19} className="spin" aria-hidden="true" />}
          dismissible={false}
        />
        <p className="dialog-lead">Syncing with the remote. Please keep this window open.</p>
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
              <span className="dialog-caption">You can still stop the remote fetch</span>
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
                {state.cancelling ? 'Stopping…' : 'Stop update'}
              </button>
            </>
          ) : (
            <span className="dialog-caption">Update in progress. Please wait…</span>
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
          <strong>Conflicted files</strong>
          <ul>
            {state.result.conflicts.slice(0, 12).map((conflict) => (
              <li key={conflict} title={conflict}>
                {normalizeDisplayText(conflict)}
              </li>
            ))}
          </ul>
          {state.result.conflicts.length > 12 && (
            <span>
              {state.result.conflicts.length - 12} more files. See technical details.
            </span>
          )}
        </div>
      )}
      {detailBlock(state.result.detail)}
      <DialogActions>
        <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>
          Got it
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
          Got it
        </button>
      </DialogActions>
    </Modal>
  )
}
