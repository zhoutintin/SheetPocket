import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

interface CodexSliderProps {
  value: 0 | 1
  onChange: (value: 0 | 1) => void
  leftLabel: string
  rightLabel: string
  ariaLabel: string
  tone?: 'theme' | 'language'
  onPreview?: (value: 0 | 1 | null) => void
}

export function CodexSlider({
  value,
  onChange,
  leftLabel,
  rightLabel,
  ariaLabel,
  tone = 'theme',
  onPreview
}: CodexSliderProps): React.JSX.Element {
  const trackRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [preview, setPreview] = useState<number | null>(null)

  const ratioFromClientX = useCallback((clientX: number): number => {
    const track = trackRef.current
    if (!track) return value
    const rect = track.getBoundingClientRect()
    const inset = 18
    const usable = Math.max(1, rect.width - inset * 2)
    return Math.min(1, Math.max(0, (clientX - rect.left - inset) / usable))
  }, [value])

  const commit = useCallback(
    (ratio: number) => {
      onChange(ratio >= 0.5 ? 1 : 0)
      setPreview(null)
    },
    [onChange]
  )

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
    const ratio = ratioFromClientX(event.clientX)
    setPreview(ratio)
    onPreview?.(ratio >= 0.5 ? 1 : 0)
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    if (!dragging) return
    const ratio = ratioFromClientX(event.clientX)
    setPreview(ratio)
    onPreview?.(ratio >= 0.5 ? 1 : 0)
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>): void {
    if (!dragging) return
    const ratio = ratioFromClientX(event.clientX)
    setDragging(false)
    commit(ratio)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'ArrowLeft' || event.key === 'Home') {
      event.preventDefault()
      onChange(0)
    } else if (event.key === 'ArrowRight' || event.key === 'End') {
      event.preventDefault()
      onChange(1)
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      onChange(value === 0 ? 1 : 0)
    }
  }

  const visual = preview ?? value
  const thumbLeft = `calc(18px + (100% - 36px) * ${visual})`

  return (
    <div className={`codex-slider tone-${tone} ${dragging ? 'is-dragging' : ''}`}>
      <div
        ref={trackRef}
        className="codex-slider-track"
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={value}
        aria-valuetext={value === 0 ? leftLabel : rightLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          setDragging(false)
          setPreview(null)
          onPreview?.(null)
        }}
        onKeyDown={handleKeyDown}
      >
        <span className="codex-slider-fill" style={{ width: thumbLeft }} />
        <span className="codex-slider-stop is-left" />
        <span className="codex-slider-stop is-right" />
        <span className="codex-slider-thumb" style={{ left: thumbLeft }} />
      </div>
      <div className="codex-slider-labels">
        <button type="button" className={value === 0 ? 'is-active' : ''} onClick={() => onChange(0)}>
          {leftLabel}
        </button>
        <button type="button" className={value === 1 ? 'is-active' : ''} onClick={() => onChange(1)}>
          {rightLabel}
        </button>
      </div>
    </div>
  )
}
