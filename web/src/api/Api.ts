import type {
  ComfyStatus,
  GenerateRequest,
  JobState,
  Settings,
  WorkflowCheck,
  WorkflowKind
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
  /** 워크플로 파일이 해당 종류로 주입 가능한 구조인지 검사 */
  checkWorkflow(path: string, kind: WorkflowKind): Promise<WorkflowCheck>
  /** 기준 이미지 파일을 고르는 대화상자. 앱 데이터로 복사한 뒤 이름을 돌려준다. 취소하면 null */
  pickReferenceImage(): Promise<string | null>
  /** 끌어다 놓거나 붙여 넣은 이미지를 기준 이미지로 저장하고 이름을 돌려준다 */
  importReferenceImage(data: ArrayBuffer, fileName: string): Promise<string>
  /** 생성 결과를 기준 이미지로 복사하고 이름을 돌려준다 */
  useResultAsReference(fileName: string): Promise<string>
  /** 기준 이미지를 화면에 표시할 URL */
  referenceUrl(name: string): string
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
