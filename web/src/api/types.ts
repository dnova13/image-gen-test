// 화면과 백엔드(서버판 FastAPI, 앱판 Electron 메인 프로세스)가 공유하는 타입

/** 워크플로 종류: text = 텍스트 생성, reference = 캐릭터 기준 생성 */
export type WorkflowKind = 'text' | 'reference'

/** 등록된 워크플로 */
export interface WorkflowEntry {
  id: string
  name: string
  kind: WorkflowKind
  /** 모델 계열 (anima, sdxl, qwen-edit 등). LoRA 목록을 거르는 기준 */
  family: string
  /** ComfyUI에서 API 형식으로 내보낸 JSON 파일 경로 */
  path: string
}

export interface Settings {
  comfyUrl: string
  workflows: WorkflowEntry[]
  /** 생성 한 건의 시간 제한 (초) */
  timeoutSec: number
}

export interface GenerateRequest {
  workflowId: string
  prompt: string
  negative: string
  /** 텍스트 생성은 필수. 캐릭터 기준 생성에서 비우면 워크플로(기준 이미지) 크기를 따른다 */
  width?: number
  height?: number
  /** 캐릭터 기준 생성의 기준 이미지 이름 (importReference가 돌려준 값) */
  referenceImage?: string
  /** 비우면 랜덤. 실제로 쓴 값은 JobState.seed에 기록된다 */
  seed?: number
  steps?: number
  cfg?: number
}

export type JobStatus = 'queued' | 'running' | 'done' | 'error'

export interface JobState {
  id: string
  status: JobStatus
  progress: { value: number; max: number } | null
  /** 저장된 결과 이미지 파일 이름 */
  images: string[]
  seed: number
  error?: string
}

export interface ComfyStatus {
  connected: boolean
  url: string
  error?: string
}

export interface WorkflowCheck {
  ok: boolean
  error?: string
}
