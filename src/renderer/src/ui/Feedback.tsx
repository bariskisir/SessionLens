import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import styles from './Feedback.module.css'

interface TooltipProps {
  title: string
  placement?: 'top' | 'top-end' | 'bottom' | 'bottom-end' | 'right'
  className?: string | undefined
  children: ReactNode
}

const TOOLTIP_GAP = 6
const TOOLTIP_MARGIN = 8
const TOOLTIP_SHOW_DELAY_MS = 180

export const Tooltip = ({
  title,
  placement = 'top',
  className,
  children,
}: TooltipProps): React.JSX.Element => {
  const wrapRef = useRef<HTMLSpanElement>(null)
  const bubbleRef = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null)

  useEffect(() => {
    const element = wrapRef.current
    if (!element || !title) return
    let timer: number | null = null

    const clearTimer = (): void => {
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
    }

    const show = (): void => {
      clearTimer()
      timer = window.setTimeout(() => {
        timer = null
        setOpen(true)
      }, TOOLTIP_SHOW_DELAY_MS)
    }

    const showImmediate = (): void => {
      clearTimer()
      setOpen(true)
    }

    const hide = (): void => {
      clearTimer()
      setOpen(false)
    }

    element.addEventListener('mouseenter', show)
    element.addEventListener('mouseleave', hide)
    element.addEventListener('pointerdown', hide)
    element.addEventListener('focusin', showImmediate)
    element.addEventListener('focusout', hide)

    return () => {
      clearTimer()
      element.removeEventListener('mouseenter', show)
      element.removeEventListener('mouseleave', hide)
      element.removeEventListener('pointerdown', hide)
      element.removeEventListener('focusin', showImmediate)
      element.removeEventListener('focusout', hide)
    }
  }, [title])

  useEffect(() => {
    if (!open) return
    const dismiss = (): void => setOpen(false)
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !title) {
      setCoords(null)
      return
    }
    const trigger = wrapRef.current
    const bubble = bubbleRef.current
    if (!trigger || !bubble) return
    const rect = trigger.getBoundingClientRect()
    const bubbleRect = bubble.getBoundingClientRect()
    const width = bubbleRect.width
    const height = bubbleRect.height
    const maxLeft = Math.max(TOOLTIP_MARGIN, window.innerWidth - width - TOOLTIP_MARGIN)
    const maxTop = Math.max(TOOLTIP_MARGIN, window.innerHeight - height - TOOLTIP_MARGIN)

    if (placement === 'right') {
      const rightLeft = rect.right + TOOLTIP_GAP
      const fitsRight = rightLeft + width <= window.innerWidth - TOOLTIP_MARGIN
      const left = fitsRight ? rightLeft : Math.max(TOOLTIP_MARGIN, rect.left - width - TOOLTIP_GAP)
      const top = Math.min(maxTop, Math.max(TOOLTIP_MARGIN, rect.top + (rect.height - height) / 2))
      setCoords({ left, top })
      return
    }

    const rawLeft = placement.endsWith('-end')
      ? rect.right - width
      : rect.left + (rect.width - width) / 2
    const left = Math.min(maxLeft, Math.max(TOOLTIP_MARGIN, rawLeft))
    const aboveTop = rect.top - height - TOOLTIP_GAP
    const belowTop = rect.bottom + TOOLTIP_GAP
    const preferBottom = placement.startsWith('bottom')
    const top = preferBottom
      ? belowTop + height <= window.innerHeight - TOOLTIP_MARGIN || aboveTop < TOOLTIP_MARGIN
        ? Math.min(maxTop, belowTop)
        : Math.max(TOOLTIP_MARGIN, aboveTop)
      : aboveTop >= TOOLTIP_MARGIN || belowTop + height > window.innerHeight - TOOLTIP_MARGIN
        ? Math.max(TOOLTIP_MARGIN, aboveTop)
        : Math.min(maxTop, belowTop)
    setCoords({ left, top })
  }, [open, placement, title])

  return (
    <span ref={wrapRef} className={`${styles.tooltipWrap} ${className ?? ''}`}>
      {children}
      {open &&
        title &&
        createPortal(
          <span
            ref={bubbleRef}
            role="tooltip"
            className={`${styles.bubble} ${coords ? styles.bubbleVisible : ''}`}
            style={
              coords
                ? { left: `${coords.left}px`, top: `${coords.top}px` }
                : { left: '-9999px', top: '-9999px' }
            }
          >
            {title}
          </span>,
          document.body,
        )}
    </span>
  )
}

export const ProgressBar = ({ percent }: { percent: number }): React.JSX.Element => {
  const clamped = Math.min(100, Math.max(0, percent))
  return (
    <div
      className={styles.progressTrack}
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={styles.progressFill} style={{ width: `${clamped}%` }} />
    </div>
  )
}

export const Tag = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <span className={styles.tag}>{children}</span>
)

export const SettingLabel = ({
  title,
  description,
}: {
  title: string
  description: string
}): React.JSX.Element => (
  <div className={styles.settingLabel}>
    <strong>{title}</strong>
    <span>{description}</span>
  </div>
)
