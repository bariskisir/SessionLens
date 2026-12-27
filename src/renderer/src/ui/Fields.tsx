import { Eye, EyeOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from '@renderer/hooks/useTranslation'
import styles from './Field.module.css'

const TEXT_COMMIT_DELAY_MS = 450
const NUMBER_COMMIT_DELAY_MS = 600

interface UseDraftTextOptions {
  value: string
  normalize?: ((value: string) => string) | undefined
  onChange?: ((value: string) => void) | undefined
}

const useDraftText = ({ value, normalize, onChange }: UseDraftTextOptions) => {
  const [draft, setDraft] = useState(value)
  const focusedRef = useRef(false)
  const dirtyRef = useRef(false)
  const draftRef = useRef(value)
  const valueRef = useRef(value)
  const normalizeRef = useRef(normalize)
  const onChangeRef = useRef(onChange)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  valueRef.current = value
  normalizeRef.current = normalize
  onChangeRef.current = onChange

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(value)
      draftRef.current = value
      dirtyRef.current = false
    }
  }, [value])

  const commit = useCallback(
    (syncDraft: boolean): void => {
      clearTimer()
      const current = draftRef.current
      const normalized = normalizeRef.current ? normalizeRef.current(current) : current
      if (syncDraft) {
        setDraft(normalized)
        draftRef.current = normalized
      }
      if (!dirtyRef.current && normalized === valueRef.current) return
      dirtyRef.current = false
      if (normalized !== valueRef.current) {
        onChangeRef.current?.(normalized)
      }
    },
    [clearTimer],
  )

  useEffect(() => {
    return () => {
      clearTimer()
      if (!dirtyRef.current) return
      const normalized = normalizeRef.current
        ? normalizeRef.current(draftRef.current)
        : draftRef.current
      dirtyRef.current = false
      if (normalized !== valueRef.current) {
        onChangeRef.current?.(normalized)
      }
    }
  }, [clearTimer])

  const handleFocus = (): void => {
    focusedRef.current = true
  }

  const handleChange = (next: string): void => {
    setDraft(next)
    draftRef.current = next
    dirtyRef.current = true
    clearTimer()
    if (!onChangeRef.current) return
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      commit(false)
    }, TEXT_COMMIT_DELAY_MS)
  }

  const handleBlur = (): void => {
    focusedRef.current = false
    commit(true)
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      commit(true)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      clearTimer()
      dirtyRef.current = false
      setDraft(valueRef.current)
      draftRef.current = valueRef.current
      event.currentTarget.blur()
    }
  }

  return { draft, handleFocus, handleChange, handleBlur, handleKeyDown }
}

interface TextFieldProps {
  value: string
  placeholder?: string | undefined
  disabled?: boolean
  readOnly?: boolean
  className?: string | undefined
  ariaLabel?: string | undefined
  normalize?: ((value: string) => string) | undefined
  onChange?: (value: string) => void
}

export const TextField = ({
  value,
  placeholder,
  disabled = false,
  readOnly = false,
  className,
  ariaLabel,
  normalize,
  onChange,
}: TextFieldProps): React.JSX.Element => {
  const { draft, handleFocus, handleChange, handleBlur, handleKeyDown } = useDraftText({
    value,
    normalize,
    onChange,
  })

  return (
    <input
      type="text"
      className={`${styles.field} ${className ?? ''}`}
      value={readOnly ? value : draft}
      placeholder={placeholder}
      disabled={disabled}
      readOnly={readOnly}
      aria-label={ariaLabel}
      onFocus={readOnly ? undefined : handleFocus}
      onChange={readOnly ? undefined : (event) => handleChange(event.target.value)}
      onBlur={readOnly ? undefined : handleBlur}
      onKeyDown={readOnly ? undefined : handleKeyDown}
    />
  )
}

interface SecretFieldProps {
  value: string
  placeholder?: string | undefined
  disabled?: boolean
  readOnly?: boolean
  className?: string | undefined
  ariaLabel?: string | undefined
  normalize?: ((value: string) => string) | undefined
  onChange?: (value: string) => void
}

export const SecretField = ({
  value,
  placeholder,
  disabled = false,
  readOnly = false,
  className,
  ariaLabel,
  normalize,
  onChange,
}: SecretFieldProps): React.JSX.Element => {
  const [visible, setVisible] = useState(false)
  const { t } = useTranslation()
  const { draft, handleFocus, handleChange, handleBlur, handleKeyDown } = useDraftText({
    value,
    normalize,
    onChange,
  })

  return (
    <div className={`${styles.secretWrap} ${className ?? ''}`}>
      <input
        type={visible ? 'text' : 'password'}
        autoComplete="new-password"
        className={`${styles.field} ${styles.secretInput}`}
        value={readOnly ? value : draft}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        aria-label={ariaLabel}
        onFocus={readOnly ? undefined : handleFocus}
        onChange={readOnly ? undefined : (event) => handleChange(event.target.value)}
        onBlur={readOnly ? undefined : handleBlur}
        onKeyDown={readOnly ? undefined : handleKeyDown}
      />
      <button
        type="button"
        className={styles.eyeButton}
        disabled={disabled}
        aria-pressed={visible}
        aria-label={visible ? t('common.hide') : t('common.show')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </div>
  )
}

interface NumberFieldProps {
  value: number
  min: number
  max: number
  className?: string | undefined
  disabled?: boolean
  ariaLabel?: string | undefined
  onChange: (value: number) => void
}

export const NumberField = ({
  value,
  min,
  max,
  className,
  disabled = false,
  ariaLabel,
  onChange,
}: NumberFieldProps): React.JSX.Element => {
  const [draft, setDraft] = useState(String(value))
  const focusedRef = useRef(false)
  const draftRef = useRef(String(value))
  const valueRef = useRef(value)
  const boundsRef = useRef({ min, max })
  const onChangeRef = useRef(onChange)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  valueRef.current = value
  boundsRef.current = { min, max }
  onChangeRef.current = onChange

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!focusedRef.current) {
      const next = String(value)
      setDraft(next)
      draftRef.current = next
    }
  }, [value])

  const commit = useCallback(
    (raw: string): void => {
      clearTimer()
      const trimmed = raw.trim()
      const parsed = Number(trimmed)
      if (trimmed === '' || !Number.isFinite(parsed)) {
        const fallback = String(valueRef.current)
        setDraft(fallback)
        draftRef.current = fallback
        return
      }
      const { min: lo, max: hi } = boundsRef.current
      const clamped = Math.min(hi, Math.max(lo, Math.round(parsed)))
      const nextText = String(clamped)
      setDraft(nextText)
      draftRef.current = nextText
      if (clamped !== valueRef.current) onChangeRef.current(clamped)
    },
    [clearTimer],
  )

  useEffect(() => {
    return () => {
      clearTimer()
      const trimmed = draftRef.current.trim()
      const parsed = Number(trimmed)
      if (trimmed === '' || !Number.isFinite(parsed)) return
      const { min: lo, max: hi } = boundsRef.current
      const clamped = Math.min(hi, Math.max(lo, Math.round(parsed)))
      if (clamped !== valueRef.current) onChangeRef.current(clamped)
    }
  }, [clearTimer])

  const stepBy = (delta: number): void => {
    clearTimer()
    const parsed = Number(draftRef.current.trim())
    const base = draftRef.current.trim() !== '' && Number.isFinite(parsed) ? parsed : value
    const clamped = Math.min(max, Math.max(min, Math.round(base) + delta))
    const nextText = String(clamped)
    setDraft(nextText)
    draftRef.current = nextText
    if (clamped !== value) onChange(clamped)
  }

  const trimmedDraft = draft.trim()
  const parsedDraft = Number(trimmedDraft)
  const invalidDraft =
    trimmedDraft !== '' && (!/^-?\d+$/.test(trimmedDraft) || parsedDraft < min || parsedDraft > max)

  return (
    <input
      type="text"
      inputMode="numeric"
      role="spinbutton"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-invalid={invalidDraft || undefined}
      className={`${styles.field} ${styles.numberField} ${className ?? ''}`}
      value={draft}
      disabled={disabled}
      aria-label={ariaLabel}
      onFocus={() => {
        focusedRef.current = true
      }}
      onChange={(event) => {
        const next = event.target.value
        setDraft(next)
        draftRef.current = next
        clearTimer()
        const trimmed = next.trim()
        if (!/^-?\d+$/.test(trimmed)) return
        const parsed = Number(trimmed)
        if (parsed < min || parsed > max) return
        timerRef.current = setTimeout(() => {
          timerRef.current = null
          if (parsed !== valueRef.current) onChangeRef.current(parsed)
        }, NUMBER_COMMIT_DELAY_MS)
      }}
      onBlur={() => {
        focusedRef.current = false
        commit(draftRef.current)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          commit(draftRef.current)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          clearTimer()
          const fallback = String(valueRef.current)
          setDraft(fallback)
          draftRef.current = fallback
          event.currentTarget.blur()
        } else if (event.key === 'ArrowUp') {
          event.preventDefault()
          stepBy(1)
        } else if (event.key === 'ArrowDown') {
          event.preventDefault()
          stepBy(-1)
        }
      }}
    />
  )
}
