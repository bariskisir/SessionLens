import type { ReactNode } from 'react'
import styles from './Feedback.module.css'

interface TooltipProps {
  title: string
  placement?: 'top' | 'top-end' | 'bottom' | 'bottom-end' | 'right'
  className?: string | undefined
  children: ReactNode
}

const PLACEMENT_CLASSES: Record<NonNullable<TooltipProps['placement']>, string> = {
  top: styles.top ?? '',
  'top-end': styles.topEnd ?? '',
  bottom: styles.bottom ?? '',
  'bottom-end': styles.bottomEnd ?? '',
  right: styles.right ?? '',
}

export const Tooltip = ({
  title,
  placement = 'top',
  className,
  children,
}: TooltipProps): React.JSX.Element => (
  <span className={`${styles.tooltipWrap} ${className ?? ''}`}>
    {children}
    <span role="tooltip" className={`${styles.bubble} ${PLACEMENT_CLASSES[placement]}`}>
      {title}
    </span>
  </span>
)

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
