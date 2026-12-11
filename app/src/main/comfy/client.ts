// ComfyUI REST와 WebSocket 통신
import WebSocket from 'ws'
import type { ApiWorkflow } from './workflow'

export class ComfyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ComfyError'
  }
}

export interface OutputImage {
  filename: string
  subfolder: string
  type: string
}

export type HistoryResult =
  | { state: 'pending' }
  | { state: 'success'; images: OutputImage[] }
  | { state: 'error'; message: string }

export interface ProgressEvent {
  promptId: string
  value: number
  max: number
}

const REQUEST_TIMEOUT_MS = 10_000
const RECONNECT_MS = 3_000

export class ComfyClient {
  private ws: WebSocket | null = null
  private reconnectTimer: NodeJS.Timeout | null = null
  private closed = false

  constructor(
    readonly baseUrl: string,
    private readonly clientId: string,
    private readonly onProgress: (event: ProgressEvent) => void
  ) {}

  private url(path: string): string {
    return new URL(path, this.baseUrl).toString()
  }

  private async request(path: string, init?: RequestInit): Promise<Response> {
    try {
      return await fetch(this.url(path), {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new ComfyError(`ComfyUI(${this.baseUrl})에 연결할 수 없습니다: ${reason}`)
    }
  }

  /** 연결 확인 */
  async ping(): Promise<void> {
    const res = await this.request('/system_stats')
    if (!res.ok) throw new ComfyError(`ComfyUI 응답 오류: HTTP ${res.status}`)
  }

  /** 워크플로를 대기열에 넣고 prompt_id를 돌려준다 */
  async queuePrompt(workflow: ApiWorkflow): Promise<string> {
    const res = await this.request('/prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow, client_id: this.clientId })
    })
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      throw new ComfyError(`ComfyUI가 워크플로를 거부했습니다: ${describePromptError(body)}`)
    }
    if (typeof body.prompt_id !== 'string') {
      throw new ComfyError('ComfyUI 응답에 prompt_id가 없습니다.')
    }
    return body.prompt_id
  }

  /**
   * 기준 이미지를 ComfyUI의 input 폴더에 올린다.
   * 돌려주는 값은 LoadImage 노드의 image 입력에 그대로 넣는다.
   */
  async uploadImage(data: Buffer, fileName: string): Promise<string> {
    const form = new FormData()
    form.append('image', new Blob([new Uint8Array(data)]), fileName)
    form.append('subfolder', 'imagegen')
    form.append('overwrite', 'true')
    const res = await this.request('/upload/image', { method: 'POST', body: form })
    if (!res.ok) throw new ComfyError(`기준 이미지 업로드 실패: HTTP ${res.status}`)
    const body = (await res.json()) as { name?: string; subfolder?: string }
    if (!body.name) throw new ComfyError('업로드 응답에 파일 이름이 없습니다.')
    return body.subfolder ? `${body.subfolder}/${body.name}` : body.name
  }

  /** 실행 기록에서 완료 여부와 결과 이미지를 확인한다 */
  async history(promptId: string): Promise<HistoryResult> {
    const res = await this.request(`/history/${encodeURIComponent(promptId)}`)
    if (!res.ok) throw new ComfyError(`실행 기록 조회 실패: HTTP ${res.status}`)
    const body = (await res.json()) as Record<string, HistoryEntry>
    const entry = body[promptId]
    if (!entry) return { state: 'pending' }

    if (entry.status?.status_str === 'error') {
      return { state: 'error', message: describeExecutionError(entry) }
    }
    if (!entry.status?.completed) return { state: 'pending' }

    const images: OutputImage[] = []
    for (const output of Object.values(entry.outputs ?? {})) {
      for (const image of output.images ?? []) {
        if (image.type === 'output') images.push(image)
      }
    }
    return { state: 'success', images }
  }

  /** 결과 이미지 내용을 받는다 */
  async viewImage(image: OutputImage): Promise<Buffer> {
    const params = new URLSearchParams({
      filename: image.filename,
      subfolder: image.subfolder,
      type: image.type
    })
    const res = await this.request(`/view?${params}`)
    if (!res.ok) throw new ComfyError(`이미지 받기 실패: HTTP ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
  }

  /** 진행률 수신용 WebSocket을 연결하고, 끊기면 계속 다시 연결한다 */
  connect(): void {
    if (this.closed || this.ws) return
    const wsUrl = new URL(`/ws?clientId=${encodeURIComponent(this.clientId)}`, this.baseUrl)
    wsUrl.protocol = wsUrl.protocol === 'https:' ? 'wss:' : 'ws:'

    const ws = new WebSocket(wsUrl)
    this.ws = ws
    ws.on('message', (data, isBinary) => {
      // 바이너리는 미리보기 이미지라 무시한다
      if (isBinary) return
      try {
        const message = JSON.parse(data.toString()) as { type?: string; data?: Record<string, unknown> }
        if (message.type === 'progress' && message.data) {
          const { prompt_id, value, max } = message.data
          if (typeof prompt_id === 'string' && typeof value === 'number' && typeof max === 'number') {
            this.onProgress({ promptId: prompt_id, value, max })
          }
        }
      } catch {
        // 알 수 없는 메시지는 무시
      }
    })
    ws.on('error', () => {
      // close 이벤트에서 다시 연결한다
    })
    ws.on('close', () => {
      this.ws = null
      if (!this.closed) {
        this.reconnectTimer = setTimeout(() => this.connect(), RECONNECT_MS)
      }
    })
  }

  close(): void {
    this.closed = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.ws?.close()
    this.ws = null
  }
}

interface HistoryEntry {
  status?: {
    status_str?: string
    completed?: boolean
    messages?: [string, Record<string, unknown>][]
  }
  outputs?: Record<string, { images?: OutputImage[] }>
}

function describeExecutionError(entry: HistoryEntry): string {
  for (const [type, data] of entry.status?.messages ?? []) {
    if (type === 'execution_error') {
      const node = data.node_type ? `${String(data.node_type)}: ` : ''
      return `${node}${String(data.exception_message ?? '실행 중 오류')}`.trim()
    }
  }
  return 'ComfyUI 실행 중 오류가 발생했습니다.'
}

function describePromptError(body: Record<string, unknown>): string {
  const error = body.error as { message?: string; details?: string } | undefined
  const parts: string[] = []
  if (error?.message) parts.push(error.message)
  if (error?.details) parts.push(error.details)
  const nodeErrors = body.node_errors as
    | Record<string, { class_type?: string; errors?: { message?: string; details?: string }[] }>
    | undefined
  for (const [id, info] of Object.entries(nodeErrors ?? {})) {
    for (const e of info.errors ?? []) {
      parts.push(`노드 ${id}(${info.class_type ?? '?'}): ${e.message ?? ''} ${e.details ?? ''}`.trim())
    }
  }
  return parts.length > 0 ? parts.join(' / ') : '알 수 없는 오류'
}
