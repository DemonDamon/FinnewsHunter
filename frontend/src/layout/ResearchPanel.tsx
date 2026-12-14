import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2, Minimize2, PanelRight, PanelsTopLeft } from 'lucide-react'
import { useLanguageStore } from '@/store/useLanguageStore'

const MIN_WIDTH = 360
const MAX_WIDTH = 880
const MIN_READING_WIDTH = 640

export function BrandMark({ className = '' }: { className?: string }) {
  return <img src="/favicon.svg" alt="" className={`fh-eye shrink-0 ${className}`} />
}

interface Props {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  wide?: boolean
}

export function ResearchPanel({ open, onClose, title, children, wide }: Props) {
  const zh = useLanguageStore(s => s.lang === 'zh')
  const [viewport, setViewport] = useState(window.innerWidth)
  const [preferred, setPreferred] = useState<number>()
  const [floating, setFloating] = useState(false)
  const [full, setFull] = useState(false)
  const panel = useRef<HTMLDialogElement>(null)
  const width = Math.min(viewport - 24, wide ? MAX_WIDTH : preferred ?? Math.max(380, Math.min(510, Math.round(viewport * 0.34))))
  const docked = !floating && !full && viewport - width - 32 >= MIN_READING_WIDTH

  useEffect(() => {
    const resize = () => setViewport(window.innerWidth)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  useLayoutEffect(() => {
    const el = panel.current
    if (!open || !el) return
    if (docked) {
      // A docked reading pane must not steal focus from the main document.
      el.open = true
    } else {
      el.showModal()
    }
    return () => el.close()
  }, [open, docked])

  useLayoutEffect(() => {
    if (!open || !docked) return
    const root = document.documentElement.style
    root.setProperty('--fh-panel-space', `${width + 28}px`)
    return () => { root.removeProperty('--fh-panel-space') }
  }, [open, docked, width])

  const toggle = zh ? (floating ? '停靠' : '浮动') : (floating ? 'Dock' : 'Float')
  const expand = zh ? (full ? '退出全屏' : '全屏') : (full ? 'Restore' : 'Full screen')
  const resizeTo = (n: number) => setPreferred(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, n)))

  return createPortal(
    <dialog
      className="fh-research-panel"
      ref={panel}
      aria-label={title}
      data-full={full}
      data-docked={docked}
      style={{ width: full ? 'calc(100vw - 24px)' : width }}
      onCancel={e => { e.preventDefault(); if (full) setFull(false); else onClose() }}
      onKeyDown={e => {
        if (docked && e.key === 'Escape' && !e.defaultPrevented) onClose()
      }}
      onClick={e => {
        if (e.target === e.currentTarget && e.clientX < e.currentTarget.getBoundingClientRect().left) onClose()
      }}
    >
      {children}
      <div className="fh-panel-options">
        {!full && viewport - width - 32 >= MIN_READING_WIDTH && (
          <button type="button" title={toggle} aria-label={toggle} onClick={() => setFloating(!floating)}>
            {floating ? <PanelRight size={15} /> : <PanelsTopLeft size={15} />}
          </button>
        )}
        <button type="button" title={expand} aria-label={expand} onClick={() => setFull(!full)}>
          {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
      </div>
      {!full && !wide && viewport > MIN_WIDTH + 24 && (
        <div
          role="separator" aria-orientation="vertical" tabIndex={0}
          aria-label={zh ? '调整面板宽度' : 'Resize panel'}
          aria-valuemin={MIN_WIDTH} aria-valuemax={MAX_WIDTH} aria-valuenow={width}
          className="fh-panel-resizer"
          onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              resizeTo(Math.min(viewport - (docked ? MIN_READING_WIDTH + 32 : 24), viewport - e.clientX - 12))
            }
          }}
          onKeyDown={e => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              resizeTo(width + (e.key === 'ArrowLeft' ? 24 : -24))
            }
          }}
        />
      )}
    </dialog>,
    document.body,
  )
}
