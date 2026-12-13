import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { createContext, type PropsWithChildren, useCallback, useContext, useState } from 'react'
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

  const enqueue = useCallback((kind: ToastMessage['kind'], text: string): void => {
    const id = nextToastId++
    setMessages((current) => [...current, { id, text, kind }])
    setTimeout(
      () => {
        setMessages((current) => current.filter((item) => item.id !== id))
      },
      kind === 'error' ? 3_500 : 2_400,
    )
  }, [])

  const showError = useCallback((text: string): void => enqueue('error', text), [enqueue])
  const showInfo = useCallback((text: string): void => enqueue('info', text), [enqueue])

  return (
    <ToastContext.Provider value={{ showError, showInfo }}>
      {children}
      {messages.length > 0 && (
        <div className={styles.viewport} role="status" aria-live="polite">
          {messages.map((item) => (
            <div
              key={item.id}
              className={`${styles.toast} ${item.kind === 'error' ? styles.error : styles.info}`}
            >
              {item.kind === 'error' ? (
                <AlertCircle size={14} className={styles.errorIcon} />
              ) : (
                <CheckCircle2 size={14} className={styles.infoIcon} />
              )}
              <span>{item.text}</span>
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  )
}

export const useToast = (): ToastContextValue => useContext(ToastContext)
