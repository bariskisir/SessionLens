import { AlertCircle, CheckCircle2 } from 'lucide-react'
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import styles from './Toast.module.css'

interface ToastMessage {
  id: number
  text: string
  kind: 'error' | 'info'
}

interface ToastContextValue {
  showError(text: string): void
  showInfo(text: string): void
}

const ToastContext = createContext<ToastContextValue>({
  showError: () => undefined,
  showInfo: () => undefined,
})

let nextToastId = 1

export const ToastProvider = ({ children }: PropsWithChildren): React.JSX.Element => {
  const [messages, setMessages] = useState<ToastMessage[]>([])
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())

  const dismiss = useCallback((id: number): void => {
    const timer = timersRef.current.get(id)
    if (timer !== undefined) {
      clearTimeout(timer)
      timersRef.current.delete(id)
    }
    setMessages((current) => current.filter((item) => item.id !== id))
  }, [])

  const enqueue = useCallback((kind: ToastMessage['kind'], text: string): void => {
    const id = nextToastId++
    setMessages((current) => [...current, { id, text, kind }])
    const timer = setTimeout(
      () => {
        timersRef.current.delete(id)
        setMessages((current) => current.filter((item) => item.id !== id))
      },
      kind === 'error' ? 3_500 : 2_400,
    )
    timersRef.current.set(id, timer)
  }, [])

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    }
  }, [])

  const showError = useCallback((text: string): void => enqueue('error', text), [enqueue])
  const showInfo = useCallback((text: string): void => enqueue('info', text), [enqueue])

  return (
    <ToastContext.Provider value={{ showError, showInfo }}>
      {children}
      {messages.length > 0 && (
        <div className={styles.viewport} aria-live="polite">
          {messages.map((item) => (
            <button
              key={item.id}
              type="button"
              role={item.kind === 'error' ? 'alert' : 'status'}
              className={`${styles.toast} ${item.kind === 'error' ? styles.error : styles.info}`}
              onClick={() => dismiss(item.id)}
            >
              {item.kind === 'error' ? (
                <AlertCircle size={14} className={styles.errorIcon} />
              ) : (
                <CheckCircle2 size={14} className={styles.infoIcon} />
              )}
              <span className={styles.toastText}>{item.text}</span>
            </button>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  )
}

export const useToast = (): ToastContextValue => useContext(ToastContext)
