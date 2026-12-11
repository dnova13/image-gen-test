import type {
  ComfyStatus,
  GenerateRequest,
  JobState,
  Settings,
  WorkflowCheck
} from './types'

/**
 * 화면이 쓰는 API.
 * 앱판은 ipcApi.ts(Electron IPC), 서버판은 httpApi.ts(fetch)로 구현한다.
 */
export interface Api {
  getSettings(): Promise<Settings>
  saveSettings(settings: Settings): Promise<Settings>
  /** 워크플로 JSON 파일을 고르는 대화상자. 취소하면 null */
  pickWorkflowFile(): Promise<string | null>
  /** 워크플로 파일이 주입 가능한 구조인지 검사 */
  checkWorkflow(path: string): Promise<WorkflowCheck>
  getStatus(): Promise<ComfyStatus>
  generate(request: GenerateRequest): Promise<{ jobId: string }>
  getJob(jobId: string): Promise<JobState | null>
  /** 작업 상태가 바뀔 때마다 호출된다. 반환값은 구독 해제 함수 */
  onJobUpdate(callback: (job: JobState) => void): () => void
  /** 결과 이미지를 화면에 표시할 URL */
  imageUrl(fileName: string): string
  /** 결과 이미지를 다른 이름으로 저장. 저장했으면 true */
  downloadImage(fileName: string): Promise<boolean>
}
