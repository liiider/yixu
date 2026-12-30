import { cloneElement, type ReactElement, type ReactNode, useLayoutEffect, useId, useRef } from 'react'
import { ArrowLeft, Sparkle, X } from 'lucide-react'
import { useStore } from '../state'

export function Sheet({
  title,
  children,
  footer,
  onDismiss,
  onBack,
  wide = false,
}: {
  title: string
  children: ReactNode
  footer?: ReactNode
  onDismiss?: () => void
  onBack?: () => void
  wide?: boolean
}) {
  const { close: closePanel } = useStore()
  const close = onDismiss ?? closePanel
  const ref = useRef<HTMLDialogElement>(null)
  const label = useId()
  useLayoutEffect(() => {
    const el = ref.current
    el?.showModal()
    return () => el?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`sheet${wide ? ' wide' : ''}`}
      aria-labelledby={label}
      onCancel={(e) => {
        // A cancelled file picker also emits a bubbling cancel event.
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        close()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === ref.current) close()
      }}
    >
      <div className="sheet-inner">
        <header>
          {onBack && (
            <button type="button" className="icon" aria-label="换一件" onClick={onBack}>
              <ArrowLeft />
            </button>
          )}
          <h2 id={label}>{title}</h2>
          <button className="icon" type="button" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  )
}
export function AssistantButton({ label = false }: { label?: boolean }) {
  const { open } = useStore()
  return (
    <button
      type="button"
      className={`btn ask${label ? ' with-label' : ''}`}
      aria-label="询问衣序 AI"
      title="询问衣序 AI"
      onClick={() => open({ type: 'chat' })}
    >
      <Sparkle />
      {label ? '问衣序' : ''}
    </button>
  )
}
export function PageHead({
  kicker,
  title,
  children,
}: {
  kicker: string
  title: string
  children?: ReactNode
}) {
  return (
    <div className="page-head">
      <div>
        <div className="overline">{kicker}</div>
        <h2>{title}</h2>
      </div>
      <div className="row">
        {children}
        <AssistantButton />
      </div>
    </div>
  )
}
export function Field({
  label,
  children,
  tip,
}: {
  label: string
  children: ReactElement<{ id?: string }>
  tip?: string
}) {
  const fallback = useId()
  const id = children.props.id ?? fallback
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id })}
      {tip && <small>{tip}</small>}
    </div>
  )
}
export function Text({
  label,
  value,
  onChange,
  required = false,
  placeholder,
  limit = 100,
  type = 'text',
  min,
  max,
  disabled = false,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  required?: boolean
  placeholder?: string
  limit?: number
  type?: 'text' | 'url' | 'date' | 'password' | 'email'
  min?: string
  max?: string
  disabled?: boolean
}) {
  return (
    <Field label={label}>
      <input
        type={type}
        value={value}
        maxLength={limit}
        required={required}
        placeholder={placeholder}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  )
}
export function NumberField({
  id,
  label,
  value,
  onChange,
  min = 0,
  max = 10000000,
  step = 'any',
  placeholder,
  required = false,
}: {
  label: string
  value?: number
  onChange: (n: number | undefined) => void
  id?: string
  min?: number
  max?: number
  step?: string | number
  placeholder?: string
  required?: boolean
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        id={id}
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        value={value ?? ''}
        required={required}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.valueAsNumber)}
      />
    </Field>
  )
}
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  optional,
  disabled = false,
}: {
  label: string
  value: T
  options: readonly T[]
  onChange: (v: T) => void
  optional?: string
  disabled?: boolean
}) {
  return (
    <Field label={label}>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
        {optional && <option value="">{optional}</option>}
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </Field>
  )
}
export function Check({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  )
}
export function Segment<T extends string>({
  label,
  value,
  options,
  onChange,
  compact = false,
}: {
  label: string
  value: T
  options: readonly T[]
  onChange: (v: T) => void
  compact?: boolean
}) {
  return (
    <fieldset className={`segment${compact ? ' compact' : ''}`} aria-label={label}>
      {options.map((v) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>
          {v}
        </button>
      ))}
    </fieldset>
  )
}
export function Tags<T extends string>({
  label,
  values,
  options,
  onChange,
}: {
  label: string
  values: T[]
  options: readonly T[]
  onChange: (v: T[]) => void
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="chips">
        {options.map((o) => (
          <button
            type="button"
            key={o}
            aria-pressed={values.includes(o)}
            onClick={() => onChange(values.includes(o) ? values.filter((v) => v !== o) : [...values, o])}
          >
            {o}
          </button>
        ))}
      </div>
    </fieldset>
  )
}
