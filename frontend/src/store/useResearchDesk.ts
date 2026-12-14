import { create } from 'zustand'

interface Desk {
  assistantOpen: boolean
  setAssistantOpen: (open: boolean) => void
}

export const useResearchDesk = create<Desk>((set) => ({
  assistantOpen: location.pathname === '/' && window.innerWidth >= 1220,
  setAssistantOpen: (assistantOpen) => set({ assistantOpen }),
}))
