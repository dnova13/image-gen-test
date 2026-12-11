import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import type { Api, JobState, Settings } from '../api'

interface Props {
  api: Api
  settings: Settings
  onOpenSettings: () => void
}

interface SizePreset {
  label: string
  width?: number
  height?: number
}

const SIZE_PRESETS: SizePreset[] = [
  { label: '정사각 1024×1024', width: 1024, height: 1024 },
  { label: '세로 832×1216', width: 832, height: 1216 },
  { label: '가로 1216×832', width: 1216, height: 832 },
  { label: '세로 896×1152', width: 896, height: 1152 },
  { label: '가로 1152×896', width: 1152, height: 896 }
]

/** 캐릭터 기준 생성에서만 쓰는 선택지: 크기를 넣지 않고 워크플로(기준 이미지)를 따른다 */
const AUTO_SIZE: SizePreset = { label: '자동 (워크플로 설정을 따름)' }

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])

export function GeneratePage({ api, settings, onOpenSettings }: Props) {
  const [reference, setReference] = useState<string | null>(null)
  const kind = reference ? 'reference' : 'text'
  // 기준 이미지가 있으면 캐릭터 기준 워크플로, 없으면 텍스트 생성 워크플로를 보여준다
  const workflows = useMemo(
    () => settings.workflows.filter((w) => w.kind === kind),
    [settings.workflows, kind]
  )
  const sizes = kind === 'reference' ? [AUTO_SIZE, ...SIZE_PRESETS] : SIZE_PRESETS

  const [workflowId, setWorkflowId] = useState(workflows[0]?.id ?? '')
  const [prompt, setPrompt] = useState('')
  const [negative, setNegative] = useState('')
  const [sizeIndex, setSizeIndex] = useState(0)
  const [job, setJob] = useState<JobState | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const currentJobId = useRef<string | null>(null)

  // 워크플로 목록이 바뀌면 선택값을 맞춘다
  useEffect(() => {
    if (!workflows.some((w) => w.id === workflowId)) {
      setWorkflowId(workflows[0]?.id ?? '')
    }
  }, [workflows, workflowId])

  // 텍스트 생성과 캐릭터 기준 생성을 오가면 크기 선택을 처음 값으로 돌린다
  useEffect(() => setSizeIndex(0), [kind])

  // 현재 작업의 상태 변경을 받는다
  useEffect(
    () =>
      api.onJobUpdate((update) => {
        if (update.id === currentJobId.current) setJob(update)
      }),
    [api]
  )

  const busy = job?.status === 'queued' || job?.status === 'running'

  const run = async (action: () => Promise<string | null>) => {
    setSubmitError(null)
    try {
      const name = await action()
      if (name) setReference(name)
    } catch (error) {
      setSubmitError(cleanIpcError(error))
    }
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files[0]
    if (!file) return
    if (!IMAGE_TYPES.has(file.type)) {
      setSubmitError('PNG, JPG, WEBP 이미지만 기준 이미지로 쓸 수 있습니다.')
      return
    }
    void run(async () => api.importReferenceImage(await file.arrayBuffer(), file.name))
  }

  const generate = async () => {
    setSubmitError(null)
    const size = sizes[sizeIndex] ?? sizes[0]
    try {
      const { jobId } = await api.generate({
        workflowId,
        prompt,
        negative,
        width: size.width,
        height: size.height,
        referenceImage: reference ?? undefined
      })
      currentJobId.current = jobId
      // 구독 전에 지나간 상태 변경이 있을 수 있어 현재 상태를 한 번 읽는다
      setJob(await api.getJob(jobId))
    } catch (error) {
      setSubmitError(cleanIpcError(error))
    }
  }

  return (
    <div className="generate">
      <section className="panel form">
        <div className="field">
          <span className="field-label">기준 이미지 (선택)</span>
          {reference ? (
            <div className="reference">
              <img src={api.referenceUrl(reference)} alt="기준 이미지" />
              <div className="reference-actions">
                <button onClick={() => void run(() => api.pickReferenceImage())}>바꾸기</button>
                <button onClick={() => setReference(null)}>빼기</button>
              </div>
            </div>
          ) : (
            <div
              className={dragging ? 'dropzone dragging' : 'dropzone'}
              onDragOver={(e) => {
                e.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <p>캐릭터 이미지를 끌어다 놓거나</p>
              <button onClick={() => void run(() => api.pickReferenceImage())}>파일 선택…</button>
              <p className="muted">넣지 않으면 텍스트만으로 생성합니다.</p>
            </div>
          )}
        </div>

        {workflows.length === 0 ? (
          <div className="notice">
            <p>
              등록된 {kind === 'reference' ? '캐릭터 기준 생성' : '텍스트 생성'} 워크플로가 없습니다.
            </p>
            <button onClick={onOpenSettings}>설정에서 등록하기</button>
          </div>
        ) : (
          <label>
            모델 (워크플로)
            <select value={workflowId} onChange={(e) => setWorkflowId(e.target.value)}>
              {workflows.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.family})
                </option>
              ))}
            </select>
          </label>
        )}

        <label>
          {kind === 'reference' ? '요구사항 (표정, 포즈, 옷, 배경 등)' : '프롬프트'}
          <textarea
            rows={6}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              kind === 'reference'
                ? '예: 같은 캐릭터가 바닷가에서 웃으며 손을 흔드는 모습'
                : '1girl, silver hair, smile, ...'
            }
          />
        </label>

        <label>
          네거티브 프롬프트
          <textarea rows={3} value={negative} onChange={(e) => setNegative(e.target.value)} placeholder="lowres, bad anatomy, ..." />
        </label>

        <label>
          크기
          <select value={sizeIndex} onChange={(e) => setSizeIndex(Number(e.target.value))}>
            {sizes.map((s, i) => (
              <option key={s.label} value={i}>
                {s.label}
              </option>
            ))}
          </select>
        </label>

        <button
          className="primary"
          disabled={busy || !prompt.trim() || !workflowId}
          onClick={() => void generate()}
        >
          {busy ? '생성 중…' : '생성'}
        </button>
        {submitError && <p className="error-text">{submitError}</p>}
      </section>

      <section className="panel result">
        <JobView
          api={api}
          job={job}
          onUseAsReference={(name) => void run(() => api.useResultAsReference(name))}
        />
      </section>
    </div>
  )
}

function JobView({
  api,
  job,
  onUseAsReference
}: {
  api: Api
  job: JobState | null
  onUseAsReference: (fileName: string) => void
}) {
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
        {percent === null && <p className="muted">모델을 불러오는 중일 수 있습니다. 처음 실행은 오래 걸립니다.</p>}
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
            <button onClick={() => onUseAsReference(name)}>기준 이미지로 쓰기</button>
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
