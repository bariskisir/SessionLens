import styles from './Switch.module.css'

interface SwitchProps {
  checked: boolean
  disabled?: boolean
  ariaLabel?: string
  onChange: (checked: boolean) => void
}

export const Switch = ({
  checked,
  disabled = false,
  ariaLabel,
  onChange,
}: SwitchProps): React.JSX.Element => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    className={`${styles.switch} ${checked ? styles.checked : ''}`}
    onClick={() => onChange(!checked)}
  >
    <span className={styles.thumb} />
  </button>
)
