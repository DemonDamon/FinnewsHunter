import { useLayoutEffect, useRef } from 'react'

// Keep one checkpoint per view. A row anchor survives new items arriving while away.
export function useReadingPosition(view: string, scope: string, ready: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const pane = ref.current
    if (!ready || !pane) return
    const key = `fh.news.position.${view}`
    pane.scrollTop = 0
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null')
      if (saved?.scope === scope && Number.isFinite(saved.top)) {
        const row = Number.isSafeInteger(saved.id)
          ? pane.querySelector<HTMLElement>(`[data-news-id="${saved.id}"]`)
          : null
        pane.scrollTop = row && Number.isFinite(saved.offset)
          ? row.getBoundingClientRect().top - pane.getBoundingClientRect().top - saved.offset
          : saved.top
      }
    } catch {
      // Storage may be disabled or contain obsolete data.
    }

    let timer: number | undefined
    let top = pane.scrollTop
    function save() {
      window.clearTimeout(timer)
      // The old pane may already be detached by a view change before debounce fires.
      if (!pane || (!pane.clientHeight && timer === undefined)) return
      timer = undefined
      if (pane.clientHeight) top = pane.scrollTop
      const boundary = pane.getBoundingClientRect().top
      const row = pane.clientHeight && top > 0
        ? Array.from(pane.querySelectorAll<HTMLElement>('[data-news-id]'))
            .find(node => node.getBoundingClientRect().bottom > boundary)
        : undefined
      const id = row ? Number(row.dataset.newsId) : null
      const offset = row ? row.getBoundingClientRect().top - boundary : 0
      try {
        localStorage.setItem(key, JSON.stringify({ scope, top, id, offset }))
      } catch {
        // Keep reading possible in private browsing.
      }
    }
    function onScroll() {
      if (!pane?.clientHeight) return
      top = pane.scrollTop
      window.clearTimeout(timer)
      timer = window.setTimeout(save, 180)
    }
    pane.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pagehide', save)
    return () => {
      save()
      pane.removeEventListener('scroll', onScroll)
      window.removeEventListener('pagehide', save)
    }
  }, [view, scope, ready])
  return ref
}
