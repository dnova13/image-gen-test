// 생성 작업 대기열. 작업은 한 번에 하나씩 처리한다.
import { randomUUID } from 'node:crypto'
import type { GenerateRequest, JobState } from '../../../web/src/api/types'
import type { HistoryResult, OutputImage } from './comfy/client'
import { injectReference, injectText, randomSeed, type ApiWorkflow } from './comfy/workflow'

/** 작업 처리에 필요한 ComfyUI 기능 (테스트에서 가짜로 바꿀 수 있게 분리) */
export interface ComfyBackend {
  queuePrompt(workflow: ApiWorkflow): Promise<string>
  uploadImage(data: Buffer, fileName: string): Promise<string>
  history(promptId: string): Promise<HistoryResult>
  viewImage(image: OutputImage): Promise<Buffer>
}

export interface JobManagerDeps {
  backend: () => ComfyBackend
  /** 워크플로 ID로 워크플로를 읽는다. 없거나 형식이 틀리면 오류 */
  loadWorkflow: (workflowId: string) => Promise<ApiWorkflow>
  /** 앱 데이터에 저장된 기준 이미지를 읽는다 */
  readReference: (name: string) => Promise<Buffer>
  /** 결과 이미지를 저장하고 파일 이름을 돌려준다 */
  saveImage: (jobId: string, index: number, data: Buffer, source: OutputImage) => Promise<string>
  /** 작업 상태가 바뀔 때마다 호출된다 */
  emit: (job: JobState) => void
  timeoutMs: () => number
  pollIntervalMs?: number
}

interface QueuedJob {
  state: JobState
  request: GenerateRequest
}

const MAX_KEPT_JOBS = 50

export class JobManager {
  private readonly jobs = new Map<string, QueuedJob>()
  private readonly queue: QueuedJob[] = []
  private running = false
  /** prompt_id → 작업 ID (진행률 연결용) */
  private readonly promptToJob = new Map<string, string>()

  constructor(private readonly deps: JobManagerDeps) {}

  submit(request: GenerateRequest): string {
    const id = randomUUID()
    const job: QueuedJob = {
      request,
      state: {
        id,
        status: 'queued',
        progress: null,
        images: [],
        seed: request.seed ?? randomSeed()
      }
    }
    this.jobs.set(id, job)
    this.queue.push(job)
    this.prune()
    this.deps.emit({ ...job.state })
    void this.runNext()
    return id
  }

  get(id: string): JobState | null {
    const job = this.jobs.get(id)
    return job ? { ...job.state } : null
  }

  /** WebSocket 진행률 이벤트 */
  handleProgress(promptId: string, value: number, max: number): void {
    const jobId = this.promptToJob.get(promptId)
    const job = jobId ? this.jobs.get(jobId) : undefined
    if (!job || job.state.status !== 'running') return
    this.update(job, { progress: { value, max } })
  }

  private update(job: QueuedJob, patch: Partial<JobState>): void {
    Object.assign(job.state, patch)
    this.deps.emit({ ...job.state })
  }

  private async runNext(): Promise<void> {
    if (this.running) return
    const job = this.queue.shift()
    if (!job) return
    this.running = true
    try {
      await this.execute(job)
    } catch (error) {
      this.update(job, {
        status: 'error',
        error: error instanceof Error ? error.message : String(error)
      })
    } finally {
      this.running = false
      void this.runNext()
    }
  }

  private async execute(job: QueuedJob): Promise<void> {
    const { request } = job
    this.update(job, { status: 'running' })

    const base = await this.deps.loadWorkflow(request.workflowId)
    const backend = this.deps.backend()
    const common = {
      prompt: request.prompt,
      negative: request.negative,
      seed: job.state.seed,
      steps: request.steps,
      cfg: request.cfg
    }

    let workflow: ApiWorkflow
    if (request.referenceImage) {
      const data = await this.deps.readReference(request.referenceImage)
      const image = await backend.uploadImage(data, request.referenceImage)
      workflow = injectReference(base, {
        ...common,
        image,
        width: request.width,
        height: request.height
      })
    } else {
      if (request.width === undefined || request.height === undefined) {
        throw new Error('텍스트 생성에는 크기가 필요합니다.')
      }
      workflow = injectText(base, { ...common, width: request.width, height: request.height })
    }

    const promptId = await backend.queuePrompt(workflow)
    this.promptToJob.set(promptId, job.state.id)
    try {
      const images = await this.waitForResult(backend, promptId)
      if (images.length === 0) {
        throw new Error('결과 이미지가 없습니다. 워크플로에 SaveImage 노드가 있는지 확인하세요.')
      }
      const saved: string[] = []
      for (const [index, image] of images.entries()) {
        const data = await backend.viewImage(image)
        saved.push(await this.deps.saveImage(job.state.id, index, data, image))
      }
      this.update(job, { status: 'done', images: saved, progress: null })
    } finally {
      this.promptToJob.delete(promptId)
    }
  }

  /** 실행 기록을 주기적으로 확인해 완료를 기다린다 */
  private async waitForResult(backend: ComfyBackend, promptId: string): Promise<OutputImage[]> {
    const timeoutMs = this.deps.timeoutMs()
    const interval = this.deps.pollIntervalMs ?? 1000
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const result = await backend.history(promptId)
      if (result.state === 'success') return result.images
      if (result.state === 'error') throw new Error(result.message)
      if (Date.now() >= deadline) {
        throw new Error(`시간 초과: ${Math.round(timeoutMs / 1000)}초 안에 생성이 끝나지 않았습니다.`)
      }
      await new Promise((resolve) => setTimeout(resolve, interval))
    }
  }

  /** 끝난 작업이 너무 많이 쌓이지 않게 오래된 것부터 지운다 */
  private prune(): void {
    if (this.jobs.size <= MAX_KEPT_JOBS) return
    for (const [id, job] of this.jobs) {
      if (this.jobs.size <= MAX_KEPT_JOBS) break
      if (job.state.status === 'done' || job.state.status === 'error') this.jobs.delete(id)
    }
  }
}
