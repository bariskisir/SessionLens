import { Loader2 } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import styles from './Button.module.css'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'ghost'
  size?: 'sm' | 'md'
  active?: boolean
  loading?: boolean
  icon?: ReactNode
}

export const Button = ({
  variant = 'default',
  size = 'md',
  active = false,
  loading = false,
  icon,
  children,
  className,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps): React.JSX.Element => {
  const iconOnly = children === undefined || children === null
  const classes = [
    styles.button,
    size === 'sm' ? styles.sm : '',
    variant === 'primary' ? styles.primary : '',
    variant === 'ghost' ? styles.ghost : '',
    active ? styles.active : '',
    iconOnly ? styles.iconOnly : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button type={type} className={classes} disabled={disabled || loading} {...rest}>
      {loading ? <Loader2 size={14} className={styles.spinner} /> : icon}
      {children}
    </button>
  )
}
