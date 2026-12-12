import { useEffect, useState } from 'react'
import tokens from './appearance-tokens.json'

export type AppearanceMode = 'light' | 'dark'

export interface SurfaceTokens {
  bg: string
  surface: string
  text: string
  textSecondary: string
  border: string
  grid: string
  axis: string
  axisText: string
  crosshair: string
  tagBg: string
  success: string
  danger: string
}

export interface AppearanceTokens extends SurfaceTokens {
  up: string
  down: string
  flat: string
  series: readonly string[]
}

export const APPEARANCE_STORAGE_KEY = 'finnews-appearance'
export const APPEARANCE_EVENT = 'finnews-appearance-change'
export type ThemePreference = 'system' | AppearanceMode
export const THEME_PREF_KEY = 'finnews-theme-pref'
export const THEME_PREF_EVENT = 'finnews-theme-pref-change'

const CSS_VARIABLES: Record<Exclude<keyof AppearanceTokens, 'series'>, string> = {
  bg: '--fh-bg',
  surface: '--fh-surface',
  text: '--fh-text',
  textSecondary: '--fh-text-secondary',
  border: '--fh-border',
  grid: '--fh-grid',
  axis: '--fh-axis',
  axisText: '--fh-axis-text',
  crosshair: '--fh-crosshair',
  tagBg: '--fh-tag-bg',
  success: '--fh-success',
  danger: '--fh-danger',
  up: '--fh-up',
  down: '--fh-down',
  flat: '--fh-flat',
}

const DEFAULT_MODE: AppearanceMode = tokens.defaultMode === 'dark' ? 'dark' : 'light'

export function resolveAppearanceMode(stored: string | null | undefined): AppearanceMode {
  return stored === 'dark' ? 'dark' : DEFAULT_MODE
}

export function tokensFor(mode: AppearanceMode): AppearanceTokens {
  const surface = mode === 'dark' ? tokens.dark : tokens.light
  return {
    ...surface,
    up: tokens.direction.up,
    down: tokens.direction.down,
    flat: tokens.direction.flat,
    series: tokens.series,
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const raw = hex.replace('#', '')
  if (!/^[\da-fA-F]{6}$/.test(raw)) {
    throw new Error(`appearance color must be #RRGGBB, got ${hex}`)
  }
  const value = Number.parseInt(raw, 16)
  const red = (value >> 16) & 255
  const green = (value >> 8) & 255
  const blue = value & 255
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

export function readStoredMode(): AppearanceMode {
  try {
    return resolveAppearanceMode(window.localStorage.getItem(APPEARANCE_STORAGE_KEY))
  } catch (error) {
    console.error('Failed to read appearance mode:', error)
    return DEFAULT_MODE
  }
}

export function applyAppearance(mode: AppearanceMode, syncPreference = true): AppearanceMode {
  const resolved = resolveAppearanceMode(mode)
  const paint = tokensFor(resolved)
  const root = document.documentElement
  root.dataset.appearance = resolved
  root.classList.toggle('dark', resolved === 'dark')
  ;(Object.keys(CSS_VARIABLES) as Array<keyof typeof CSS_VARIABLES>).forEach((key) => {
    root.style.setProperty(CSS_VARIABLES[key], paint[key])
  })
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, resolved)
  } catch (error) {
    console.error('Failed to store appearance mode:', error)
  }
  window.dispatchEvent(new CustomEvent<AppearanceMode>(APPEARANCE_EVENT, { detail: resolved }))
  if (syncPreference) {
    try {
      window.localStorage.setItem(THEME_PREF_KEY, resolved)
    } catch (error) {
      console.error('Failed to store theme preference:', error)
    }
    window.dispatchEvent(new CustomEvent<ThemePreference>(THEME_PREF_EVENT, { detail: resolved }))
  }
  return resolved
}

export function readThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_PREF_KEY)
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
  } catch (error) {
    console.error('Failed to read theme preference:', error)
    return 'system'
  }
}

function systemAppearanceMode(): AppearanceMode {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

let systemListenerRegistered = false

export function applyThemePreference(preference: ThemePreference): AppearanceMode {
  try {
    window.localStorage.setItem(THEME_PREF_KEY, preference)
  } catch (error) {
    console.error('Failed to store theme preference:', error)
  }
  window.dispatchEvent(new CustomEvent<ThemePreference>(THEME_PREF_EVENT, { detail: preference }))
  if (!systemListenerRegistered && typeof window !== 'undefined') {
    systemListenerRegistered = true
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      if (readThemePreference() === 'system') {
        applyAppearance(systemAppearanceMode(), false)
      }
    })
  }
  return applyAppearance(preference === 'system' ? systemAppearanceMode() : preference, false)
}

export function applyStoredAppearance(): AppearanceMode {
  return applyThemePreference(readThemePreference())
}

export function useThemePreference(): [ThemePreference, (preference: ThemePreference) => void] {
  const [preference, setPreference] = useState<ThemePreference>(() => readThemePreference())
  useEffect(() => {
    const handler = (event: Event) => {
      setPreference((event as CustomEvent<ThemePreference>).detail)
    }
    window.addEventListener(THEME_PREF_EVENT, handler)
    return () => window.removeEventListener(THEME_PREF_EVENT, handler)
  }, [])
  return [preference, applyThemePreference]
}

export function subscribeAppearance(listener: (mode: AppearanceMode) => void): () => void {
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<AppearanceMode>).detail
    listener(resolveAppearanceMode(detail))
  }
  window.addEventListener(APPEARANCE_EVENT, handler)
  return () => window.removeEventListener(APPEARANCE_EVENT, handler)
}

export function useAppearanceMode(): AppearanceMode {
  const [mode, setMode] = useState<AppearanceMode>(() => readStoredMode())
  useEffect(() => subscribeAppearance(setMode), [])
  return mode
}
