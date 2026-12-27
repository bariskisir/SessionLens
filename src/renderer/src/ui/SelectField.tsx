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
  maxHeight: number
  top?: number
  bottom?: number
}

const POPUP_GAP = 4
const POPUP_MAX_HEIGHT = 256
const POPUP_MIN_HEIGHT = 80
const VIEWPORT_MARGIN = 8
const TITLEBAR_SAFE_TOP = 42

const findScrollBounds = (element: HTMLElement): { top: number; bottom: number } => {
  let top = TITLEBAR_SAFE_TOP
  let bottom = window.innerHeight
  let parent = element.parentElement
  while (parent && parent !== document.body) {
    const overflowY = getComputedStyle(parent).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') {
      const bounds = parent.getBoundingClientRect()
      top = Math.max(top, bounds.top)
      bottom = Math.min(bottom, bounds.bottom)
    }
    parent = parent.parentElement
  }
  return { top, bottom }
}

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
  const popupRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const selectedIndex = options.findIndex((option) => option.value === value)
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : options[0]

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false)
    setHighlightedIndex(-1)
    if (returnFocus) triggerRef.current?.focus()
  }, [])

  const updatePosition = useCallback((): boolean => {
    const trigger = triggerRef.current
    if (!trigger) return false
    const rect = trigger.getBoundingClientRect()
    const scrollBounds = findScrollBounds(trigger)
    if (rect.top < scrollBounds.top || rect.bottom > scrollBounds.bottom) {
      return false
    }

    const estimatedHeight = Math.min(POPUP_MAX_HEIGHT, options.length * 32 + 10)
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - VIEWPORT_MARGIN)
    const spaceAbove = Math.max(0, rect.top - TITLEBAR_SAFE_TOP - VIEWPORT_MARGIN)
    const placeAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow
    const available = placeAbove ? spaceAbove : spaceBelow
    const maxHeight = Math.max(
      POPUP_MIN_HEIGHT,
      Math.min(POPUP_MAX_HEIGHT, Math.floor(available - POPUP_GAP)),
    )
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, window.innerWidth - rect.width - VIEWPORT_MARGIN),
    )

    if (placeAbove) {
      setPosition({
        left,
        width: rect.width,
        maxHeight,
        bottom: window.innerHeight - rect.top + POPUP_GAP,
      })
      return true
    }
    setPosition({
      left,
      width: rect.width,
      maxHeight,
      top: rect.bottom + POPUP_GAP,
    })
    return true
  }, [options.length])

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

  useEffect(() => {
    if (disabled && open) closeMenu(false)
  }, [closeMenu, disabled, open])

  useLayoutEffect(() => {
    if (!open) return
    if (!updatePosition()) closeMenu(false)
  }, [closeMenu, open, updatePosition])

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
      if (!updatePosition()) closeMenu(false)
    }

    const handleResize = (): void => {
      if (!updatePosition()) closeMenu(false)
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

  const positioned = position !== null

  useEffect(() => {
    if (!open || !positioned || highlightedIndex < 0) return
    const item = popupRef.current?.children.item(highlightedIndex)
    if (item instanceof HTMLElement) {
      item.scrollIntoView({ block: 'nearest' })
    }
  }, [highlightedIndex, open, positioned])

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
      return
    }

    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const needle = event.key.toLowerCase()
      const start = open && highlightedIndex >= 0 ? highlightedIndex + 1 : 0
      for (let step = 0; step < options.length; step += 1) {
        const candidateIndex = (start + step) % options.length
        const candidate = options[candidateIndex]
        if (candidate?.label.toLowerCase().startsWith(needle)) {
          event.preventDefault()
          if (!open) openMenu(candidateIndex)
          else setHighlightedIndex(candidateIndex)
          return
        }
      }
    }
  }

  return (
    <span className={`${styles.selectWrap} ${className ?? ''}`}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        className={styles.selectTrigger}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={
          open && highlightedIndex >= 0 ? `${listId}-option-${highlightedIndex}` : undefined
        }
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
          <div
            ref={popupRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            className={styles.selectPopup}
            style={{
              left: `${position.left}px`,
              width: `${position.width}px`,
              maxHeight: `${position.maxHeight}px`,
              ...(position.top !== undefined ? { top: `${position.top}px` } : {}),
              ...(position.bottom !== undefined ? { bottom: `${position.bottom}px` } : {}),
            }}
          >
            {options.map((option, index) => {
              const selected = option.value === value
              const highlighted = index === highlightedIndex
              return (
                <button
                  key={option.value}
                  type="button"
                  id={`${listId}-option-${index}`}
                  role="option"
                  aria-selected={selected}
                  className={styles.selectOption}
                  data-selected={selected ? 'true' : undefined}
                  data-highlighted={highlighted ? 'true' : undefined}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => selectIndex(index)}
                >
                  <span className={styles.selectOptionLabel}>{option.label}</span>
                </button>
              )
            })}
          </div>,
          document.body,
        )}
    </span>
  )
}
