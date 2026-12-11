// 앱 설정: 앱 데이터 폴더의 settings.json에 저장한다
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { Settings, WorkflowEntry } from '../../../web/src/api/types'

export const DEFAULT_SETTINGS: Settings = {
  comfyUrl: 'http://127.0.0.1:8188',
  workflows: [],
  timeoutSec: 600
}

const KINDS = new Set(['text', 'reference'])

/** 저장된 값이 깨져 있어도 쓸 수 있는 값으로 정리한다 */
export function normalizeSettings(input: unknown): Settings {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<Settings>
  const comfyUrl = normalizeUrl(raw.comfyUrl) ?? DEFAULT_SETTINGS.comfyUrl
  const timeoutSec =
    typeof raw.timeoutSec === 'number' && raw.timeoutSec >= 10 && raw.timeoutSec <= 3600
      ? Math.round(raw.timeoutSec)
      : DEFAULT_SETTINGS.timeoutSec
  const workflows = Array.isArray(raw.workflows)
    ? raw.workflows.filter(isWorkflowEntry)
    : []
  return { comfyUrl, timeoutSec, workflows }
}

function normalizeUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.origin
  } catch {
    return null
  }
}

function isWorkflowEntry(value: unknown): value is WorkflowEntry {
  const w = value as Partial<WorkflowEntry> | null
  return (
    !!w &&
    typeof w.id === 'string' &&
    typeof w.name === 'string' &&
    typeof w.family === 'string' &&
    typeof w.path === 'string' &&
    typeof w.kind === 'string' &&
    KINDS.has(w.kind)
  )
}

export class SettingsStore {
  private readonly file: string
  private current: Settings = DEFAULT_SETTINGS

  constructor(dataDir: string) {
    this.file = join(dataDir, 'settings.json')
  }

  async load(): Promise<Settings> {
    try {
      this.current = normalizeSettings(JSON.parse(await fs.readFile(this.file, 'utf8')))
    } catch {
      this.current = { ...DEFAULT_SETTINGS }
    }
    return this.current
  }

  get(): Settings {
    return this.current
  }

  async save(next: unknown): Promise<Settings> {
    this.current = normalizeSettings(next)
    await fs.writeFile(this.file, JSON.stringify(this.current, null, 2), 'utf8')
    return this.current
  }
}
