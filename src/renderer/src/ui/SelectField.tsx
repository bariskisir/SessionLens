import { ChevronDown } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import styles from './Field.module.css'

export interface SelectOption<T extends string> {
  value: T
  label: string
}

interface SelectFieldProps<T extends string> {
  value: T
  options: readonly SelectOption<T>[]
  className?: string | undefined
  disabled?: boolean
  ariaLabel?: string | undefined
  onChange: (value: T) => void
}

interface PopupPosition {
  left: number
  width: number
  top?: number
  bottom?: number
}

const POPUP_GAP = 4
const POPUP_MAX_HEIGHT = 256
const VIEWPORT_MARGIN = 8

export const SelectField = <T extends string>({
  value,
  options,
  className,
  disabled = false,
  ariaLabel,
  onChange,
}: SelectFieldProps<T>): React.JSX.Element => {
  const [open, setOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const [position, setPosition] = useState<PopupPosition | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLUListElement>(null)
  const listId = useId()

  const selectedIndex = options.findIndex((option) => option.value === value)
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : options[0]

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const estimatedHeight = Math.min(POPUP_MAX_HEIGHT, options.length * 32 + 10)
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN
    const spaceAbove = rect.top - VIEWPORT_MARGIN
    const placeAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow

    if (placeAbove) {
      setPosition({
        left: rect.left,
        width: rect.width,
        bottom: window.innerHeight - rect.top + POPUP_GAP,
      })
      return
    }
    setPosition({
      left: rect.left,
      width: rect.width,
      top: rect.bottom + POPUP_GAP,
    })
  }, [options.length])

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false)
    setHighlightedIndex(-1)
    if (returnFocus) triggerRef.current?.focus()
  }, [])

  const openMenu = useCallback(
    (initialIndex?: number) => {
      if (disabled || options.length === 0) return
      setHighlightedIndex(initialIndex ?? Math.max(selectedIndex, 0))
      setOpen(true)
    },
    [disabled, options.length, selectedIndex],
  )

  const selectIndex = useCallback(
    (index: number) => {
      const option = options[index]
      if (!option) return
      if (option.value !== value) onChange(option.value)
      closeMenu(true)
    },
    [closeMenu, onChange, options, value],
  )

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target as Node | null
      if (!target) return
      if (triggerRef.current?.contains(target) || popupRef.current?.contains(target)) return
      closeMenu(false)
    }

    const handleScroll = (event: Event): void => {
      const target = event.target as Node | null
      if (target && popupRef.current?.contains(target)) return
      updatePosition()
    }

    const handleResize = (): void => {
      updatePosition()
    }

    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', handleResize)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', handleResize)
    }
  }, [closeMenu, open, updatePosition])

  useEffect(() => {
    if (!open || highlightedIndex < 0) return
    const item = popupRef.current?.children.item(highlightedIndex)
    if (item instanceof HTMLElement) {
      item.scrollIntoView({ block: 'nearest' })
    }
  }, [highlightedIndex, open])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (disabled || options.length === 0) return

    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        closeMenu(true)
      }
      return
    }

    if (event.key === 'Tab') {
      if (open) closeMenu(false)
      return
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) {
        openMenu()
      } else {
        setHighlightedIndex((current) => (current + 1) % options.length)
      }
      return
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        openMenu()
      } else {
        setHighlightedIndex((current) => (current - 1 + options.length) % options.length)
      }
      return
    }

    if (event.key === 'Home' && open) {
      event.preventDefault()
      setHighlightedIndex(0)
      return
    }

    if (event.key === 'End' && open) {
      event.preventDefault()
      setHighlightedIndex(options.length - 1)
      return
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!open) {
        openMenu()
      } else if (highlightedIndex >= 0) {
        selectIndex(highlightedIndex)
      }
    }
  }

  return (
    <span className={`${styles.selectWrap} ${className ?? ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.selectTrigger}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        data-open={open ? 'true' : undefined}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className={styles.selectValue}>{selectedOption?.label ?? ''}</span>
        <ChevronDown size={13} className={styles.chevron} />
      </button>
      {open &&
        position &&
        createPortal(
          <ul
            ref={popupRef}
            id={listId}
            className={styles.selectPopup}
            style={{
              left: `${position.left}px`,
              width: `${position.width}px`,
              ...(position.top !== undefined ? { top: `${position.top}px` } : {}),
              ...(position.bottom !== undefined ? { bottom: `${position.bottom}px` } : {}),
            }}
          >
            {options.map((option, index) => {
              const selected = option.value === value
              const highlighted = index === highlightedIndex
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    className={styles.selectOption}
                    aria-current={selected ? 'true' : undefined}
                    data-selected={selected ? 'true' : undefined}
                    data-highlighted={highlighted ? 'true' : undefined}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectIndex(index)}
                  >
                    <span className={styles.selectOptionLabel}>{option.label}</span>
                  </button>
                </li>
              )
            })}
          </ul>,
          document.body,
        )}
    </span>
  )
}
