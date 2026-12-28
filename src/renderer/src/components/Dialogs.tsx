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
import { normalizeDisplayText } from '../format'
import { useI18n } from '../i18n'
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
  const { t } = useI18n()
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
          aria-label={t('closeDialog')}
          title={t('close')}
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

function DetailBlock({ detail }: { detail?: string | null }): React.JSX.Element | null {
  const { t } = useI18n()
  if (!detail || !detail.trim()) return null
  return (
    <details className="tech-details dialog-details">
      <summary>{t('technicalDetails')}</summary>
      <pre>{detail}</pre>
    </details>
  )
}

function localizeNoticeLine(
  line: string,
  localize: (text: string | null | undefined) => string
): string {
  const split = line.indexOf(': ')
  if (split > 0) {
    const name = line.slice(0, split)
    const message = line.slice(split + 2)
    return `${name}: ${localize(message)}`
  }
  const pathMatch = line.match(/^(.*) \((.*)\)$/)
  if (pathMatch) return `${localize(pathMatch[1])} (${pathMatch[2]})`
  return localize(line)
}

function kindIcon(kind: VcsKind, size = 16): React.JSX.Element {
  return kind === 'git' ? (
    <GitBranch size={size} aria-hidden="true" />
  ) : (
    <History size={size} aria-hidden="true" />
  )
}

function resultPresentation(
  result: VcsUpdateResult,
  t: ReturnType<typeof useI18n>['t']
): {
  title: string
  icon: ReactNode
  tone: 'success' | 'warning' | 'danger' | 'neutral'
} {
  if (result.code === 'conflict') {
    return {
      title: t('updatedWithConflicts'),
      icon: <TriangleAlert size={20} aria-hidden="true" />,
      tone: 'warning'
    }
  }
  if (result.code === 'diverged') {
    return {
      title: t('divergedTitle'),
      icon: <TriangleAlert size={20} aria-hidden="true" />,
      tone: 'warning'
    }
  }
  if (result.code === 'blocked') {
    return {
      title: t('updatePaused'),
      icon: <TriangleAlert size={20} aria-hidden="true" />,
      tone: 'warning'
    }
  }
  if (result.code === 'cancelled') {
    return {
      title: t('updateCancelled'),
      icon: <CircleX size={20} aria-hidden="true" />,
      tone: 'neutral'
    }
  }
  if (result.code === 'busy') {
    return {
      title: t('updateRunning'),
      icon: <Info size={20} aria-hidden="true" />,
      tone: 'neutral'
    }
  }
  return {
    title: t('updateDidNotFinish'),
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
  const { t, localize } = useI18n()
  if (state.type === 'choice') {
    return (
      <Modal labelledBy="vcs-title" onClose={onClose}>
        <DialogHeader
          titleId="vcs-title"
          title={t('chooseWhatToUpdate')}
          onClose={onClose}
          icon={<FolderTree size={19} aria-hidden="true" />}
        />
        <p className="dialog-lead">{t('bothVcs')}</p>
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
                <strong>{target.kind === 'git' ? t('gitWorkspace') : t('svnWorkingCopy')}</strong>
                <span>
                  {target.state === 'blocked'
                    ? localize(target.blockedReason) || t('unavailable')
                    : target.kind === 'git'
                      ? `${target.branch ?? t('currentBranch')} → ${target.upstream ?? t('noUpstream')}`
                      : target.upstream ?? target.repoRoot}
                </span>
              </span>
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          ))}
        </div>
        <DialogActions>
          <button type="button" className="btn" onClick={onClose} autoFocus>
            {t('cancel')}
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
          title={t('confirmScope')}
          onClose={onClose}
          icon={<FolderTree size={19} aria-hidden="true" />}
        />
        <p className="dialog-lead">{localize(result.message)}</p>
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
        <p className="dialog-note">{kind === 'git' ? t('gitFfNote') : t('svnConflictNote')}</p>
        <DialogActions>
          <button type="button" className="btn" onClick={onClose} autoFocus>
            {t('cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onConfirmScope(kind)}
          >
            {kind === 'git' ? t('updateEntireRepo') : t('updateEntireCopy')}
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
          title={state.kind === 'git' ? t('updatingGit') : t('updatingSvn')}
          icon={<LoaderCircle size={19} className="spin" aria-hidden="true" />}
          dismissible={false}
        />
        <p className="dialog-lead">{t('syncing')}</p>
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
              <span>{localize(log.message)}</span>
            </li>
          ))}
        </ol>
        <DialogActions>
          {state.cancellable ? (
            <>
              <span className="dialog-caption">{t('canStopFetch')}</span>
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
                {state.cancelling ? t('stopping') : t('stopUpdate')}
              </button>
            </>
          ) : (
            <span className="dialog-caption">{t('updateInProgress')}</span>
          )}
        </DialogActions>
      </Modal>
    )
  }

  const presentation = resultPresentation(state.result, t)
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
      <p className="dialog-lead">{localize(state.result.message)}</p>
      {state.result.conflicts.length > 0 && (
        <div className="conflict-list">
          <strong>{t('conflictedFiles')}</strong>
          <ul>
            {state.result.conflicts.slice(0, 12).map((conflict) => (
              <li key={conflict} title={conflict}>
                {normalizeDisplayText(conflict)}
              </li>
            ))}
          </ul>
          {state.result.conflicts.length > 12 && (
            <span>{t('moreFiles', { count: state.result.conflicts.length - 12 })}</span>
          )}
        </div>
      )}
      <DetailBlock detail={state.result.detail} />
      <DialogActions>
        <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>
          {t('gotIt')}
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
  const { t, localize } = useI18n()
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
      <p className="dialog-lead">{localize(notice.message)}</p>
      {notice.lines && notice.lines.length > 0 && (
        <ul className="notice-list">
          {notice.lines.map((line) => (
            <li key={line}>{localizeNoticeLine(line, localize)}</li>
          ))}
        </ul>
      )}
      <DetailBlock detail={notice.detail} />
      <DialogActions>
        <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>
          {t('gotIt')}
        </button>
      </DialogActions>
    </Modal>
  )
}
