import { useLanguageStore } from '@/store/useLanguageStore'

type Action = 'delete' | 'clear' | 'stop' | 'restore'
const labels = {
  delete: ['删除', 'Delete'],
  clear: ['清空', 'Clear'],
  stop: ['停止', 'Stop'],
  restore: ['恢复', 'Restore'],
}

export function confirmAction(message: string, action: Action = 'delete', signal?: AbortSignal) {
  if (signal?.aborted || document.querySelector('dialog.fh-confirm[open]')) return Promise.resolve(false)
  const zh = useLanguageStore.getState().lang === 'zh'
  const dialog = document.createElement('dialog')
  dialog.className = 'fh-confirm'
  dialog.setAttribute('aria-labelledby', 'fh-confirm-question')
  const question = document.createElement('p')
  question.id = 'fh-confirm-question'
  question.textContent = message
  const actions = document.createElement('div')
  const cancel = document.createElement('button')
  cancel.textContent = zh ? '取消' : 'Cancel'
  cancel.onclick = () => dialog.close()
  const accept = document.createElement('button')
  accept.textContent = labels[action][zh ? 0 : 1]
  accept.className = action === 'restore' ? 'primary' : 'danger'
  accept.onclick = () => dialog.close('accept')
  actions.append(cancel, accept)
  dialog.append(question, actions)
  document.body.append(dialog)
  return new Promise<boolean>(resolve => {
    const abort = () => dialog.close()
    signal?.addEventListener('abort', abort, { once: true })
    dialog.onclose = () => {
      signal?.removeEventListener('abort', abort)
      dialog.remove()
      resolve(dialog.returnValue === 'accept' && !signal?.aborted)
    }
    dialog.showModal()
  })
}
