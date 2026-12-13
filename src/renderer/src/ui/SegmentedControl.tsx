import type { ReactNode } from 'react'
import styles from './SegmentedControl.module.css'

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
}

interface SegmentedControlProps<T extends string> {
  value: T
  options: readonly SegmentedOption<T>[]
  onChange: (value: T) => void
}

export const SegmentedControl = <T extends string>({
  value,
  options,
  onChange,
}: SegmentedControlProps<T>): React.JSX.Element => (
  <fieldset className={styles.group}>
    {options.map((option) => {
      const selected = option.value === value
      return (
        <button
          key={option.value}
          type="button"
          aria-pressed={selected}
          className={`${styles.option} ${selected ? styles.selected : ''}`}
          onClick={() => {
            if (!selected) onChange(option.value)
          }}
        >
          {option.label}
        </button>
      )
    })}
  </fieldset>
)
