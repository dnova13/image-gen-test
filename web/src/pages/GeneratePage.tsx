import { useEffect, useMemo, useRef, useState } from 'react'
import type { Api, JobState, Settings } from '../api'

interface Props {
  api: Api
  settings: Settings
  onOpenSettings: () => void
}

const SIZE_PRESETS: { label: string; width: number; height: number }[] = [
  { label: '정사각 1024×1024', width: 1024, height: 1024 },
  { label: '세로 832×1216', width: 832, height: 1216 },
  { label: '가로 1216×832', width: 1216, height: 832 },
  { label: '세로 896×1152', width: 896, height: 1152 },
  { label: '가로 1152×896', width: 1152, height: 896 }
]

export function GeneratePage({ api, settings, onOpenSettings }: Props) {
  const textWorkflows = useMemo(
    () => settings.workflows.filter((w) => w.kind === 'text'),
    [settings.workflows]
  )
  const [workflowId, setWorkflowId] = useState(textWorkflows[0]?.id ?? '')
  const [prompt, setPrompt] = useState('')
  const [negative, setNegative] = useState('')
  const [sizeIndex, setSizeIndex] = useState(0)
  const [job, setJob] = useState<JobState | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const currentJobId = useRef<string | null>(null)

  // 워크플로 목록이 바뀌면 선택값을 맞춘다
  useEffect(() => {
    if (!textWorkflows.some((w) => w.id === workflowId)) {
      setWorkflowId(textWorkflows[0]?.id ?? '')
    }
  }, [textWorkflows, workflowId])

  // 현재 작업의 상태 변경을 받는다
  useEffect(
    () =>
      api.onJobUpdate((update) => {
        if (update.id === currentJobId.current) setJob(update)
      }),
    [api]
  )

  const busy = job?.status === 'queued' || job?.status === 'running'

  const generate = async () => {
    setSubmitError(null)
    const size = SIZE_PRESETS[sizeIndex]
    try {
      const { jobId } = await api.generate({
        workflowId,
        prompt,
        negative,
        width: size.width,
        height: size.height
      })
      currentJobId.current = jobId
      // 구독 전에 지나간 상태 변경이 있을 수 있어 현재 상태를 한 번 읽는다
      setJob(await api.getJob(jobId))
    } catch (error) {
      setSubmitError(cleanIpcError(error))
    }
  }

  if (textWorkflows.length === 0) {
    return (
      <section className="empty">
        <p>등록된 텍스트 생성 워크플로가 없습니다.</p>
        <p className="muted">ComfyUI에서 "Export (API)"로 내보낸 워크플로 파일을 설정에서 등록하세요.</p>
        <button className="primary" onClick={onOpenSettings}>
          설정으로 이동
        </button>
      </section>
    )
  }

  return (
    <div className="generate">
      <section className="panel form">
        <label>
          모델 (워크플로)
          <select value={workflowId} onChange={(e) => setWorkflowId(e.target.value)}>
            {textWorkflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.family})
              </option>
            ))}
          </select>
        </label>

        <label>
          프롬프트
          <textarea rows={6} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="1girl, silver hair, smile, ..." />
        </label>

        <label>
          네거티브 프롬프트
          <textarea rows={3} value={negative} onChange={(e) => setNegative(e.target.value)} placeholder="lowres, bad anatomy, ..." />
        </label>

        <label>
          크기
          <select value={sizeIndex} onChange={(e) => setSizeIndex(Number(e.target.value))}>
            {SIZE_PRESETS.map((s, i) => (
              <option key={s.label} value={i}>
                {s.label}
              </option>
            ))}
          </select>
        </label>

        <button className="primary" disabled={busy || !prompt.trim() || !workflowId} onClick={() => void generate()}>
          {busy ? '생성 중…' : '생성'}
        </button>
        {submitError && <p className="error-text">{submitError}</p>}
      </section>

      <section className="panel result">
        <JobView api={api} job={job} />
      </section>
    </div>
  )
}

function JobView({ api, job }: { api: Api; job: JobState | null }) {
  if (!job) return <p className="muted">생성한 이미지가 여기에 표시됩니다.</p>

  if (job.status === 'queued') return <p className="muted">대기 중…</p>

  if (job.status === 'running') {
    const percent = job.progress ? Math.round((job.progress.value / job.progress.max) * 100) : null
    return (
      <div className="progress">
        <p>생성 중{percent !== null ? ` ${percent}%` : '…'}</p>
        <div className="bar">
          <div className="fill" style={{ width: `${percent ?? 0}%` }} />
        </div>
      </div>
    )
  }

  if (job.status === 'error') {
    return (
      <div className="error-box">
        <strong>생성 실패</strong>
        <p>{job.error}</p>
      </div>
    )
  }

  return (
    <div className="images">
      <p className="muted">seed: {job.seed}</p>
      {job.images.map((name) => (
        <figure key={name}>
          <img src={api.imageUrl(name)} alt="생성 결과" />
          <figcaption>
            <button onClick={() => void api.downloadImage(name)}>다운로드</button>
          </figcaption>
        </figure>
      ))}
    </div>
  )
}

/** Electron IPC 오류 메시지 앞에 붙는 내부 문구를 지운다 */
export function cleanIpcError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
