import { useEffect, useState } from 'react'
import type { Api, Settings, WorkflowEntry, WorkflowKind } from '../api'
import { cleanIpcError } from './GeneratePage'

interface Props {
  api: Api
  settings: Settings
  onSave: (settings: Settings) => Promise<Settings>
}

const FAMILIES = ['anima', 'sdxl', 'qwen-edit']

const KIND_LABEL: Record<WorkflowKind, string> = {
  text: '텍스트 생성',
  reference: '캐릭터 기준 생성'
}

export function SettingsPage({ api, settings, onSave }: Props) {
  const [comfyUrl, setComfyUrl] = useState(settings.comfyUrl)
  const [timeoutSec, setTimeoutSec] = useState(settings.timeoutSec)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    setComfyUrl(settings.comfyUrl)
    setTimeoutSec(settings.timeoutSec)
  }, [settings])

  const saveConnection = async () => {
    const saved = await onSave({ ...settings, comfyUrl, timeoutSec })
    setMessage(`저장했습니다. ComfyUI 주소: ${saved.comfyUrl}`)
  }

  const removeWorkflow = async (id: string) => {
    await onSave({ ...settings, workflows: settings.workflows.filter((w) => w.id !== id) })
  }

  return (
    <div className="settings">
      <section className="panel">
        <h2>ComfyUI 연결</h2>
        <label>
          주소
          <input value={comfyUrl} onChange={(e) => setComfyUrl(e.target.value)} placeholder="http://127.0.0.1:8188" />
        </label>
        <label>
          생성 시간 제한 (초)
          <input type="number" min={10} max={3600} value={timeoutSec} onChange={(e) => setTimeoutSec(Number(e.target.value))} />
        </label>
        <button className="primary" onClick={() => void saveConnection()}>
          저장
        </button>
        {message && <p className="muted">{message}</p>}
      </section>

      <section className="panel">
        <h2>워크플로</h2>
        {settings.workflows.length === 0 ? (
          <p className="muted">등록된 워크플로가 없습니다.</p>
        ) : (
          <table className="workflows">
            <thead>
              <tr>
                <th>이름</th>
                <th>종류</th>
                <th>모델 계열</th>
                <th>파일</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {settings.workflows.map((w) => (
                <tr key={w.id}>
                  <td>{w.name}</td>
                  <td>{KIND_LABEL[w.kind]}</td>
                  <td>{w.family}</td>
                  <td className="path" title={w.path}>
                    {w.path}
                  </td>
                  <td>
                    <button onClick={() => void removeWorkflow(w.id)}>삭제</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <AddWorkflow api={api} onAdd={(entry) => onSave({ ...settings, workflows: [...settings.workflows, entry] })} />
      </section>
    </div>
  )
}

function AddWorkflow({ api, onAdd }: { api: Api; onAdd: (entry: WorkflowEntry) => Promise<Settings> }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<WorkflowKind>('text')
  const [family, setFamily] = useState(FAMILIES[0])
  const [path, setPath] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const pick = async () => {
    setError(null)
    const picked = await api.pickWorkflowFile()
    if (!picked) return
    const check = await api.checkWorkflow(picked, kind)
    if (!check.ok) {
      setPath(null)
      setError(check.error ?? '워크플로를 인식하지 못했습니다.')
      return
    }
    setPath(picked)
    if (!name) setName(picked.split(/[\\/]/).pop()?.replace(/\.json$/i, '') ?? '')
  }

  const add = async () => {
    if (!path || !name.trim()) return
    try {
      await onAdd({ id: crypto.randomUUID(), name: name.trim(), kind, family, path })
      setName('')
      setPath(null)
    } catch (e) {
      setError(cleanIpcError(e))
    }
  }

  return (
    <div className="add-workflow">
      <h3>워크플로 추가</h3>
      <label>
        종류
        <select
          value={kind}
          onChange={(e) => {
            // 종류가 바뀌면 검사 기준이 달라지므로 파일을 다시 고르게 한다
            setKind(e.target.value as WorkflowKind)
            setPath(null)
            setError(null)
          }}
        >
          <option value="text">{KIND_LABEL.text}</option>
          <option value="reference">{KIND_LABEL.reference}</option>
        </select>
      </label>
      <div className="row">
        <button onClick={() => void pick()}>파일 선택…</button>
        <span className="path">{path ?? '선택한 파일 없음'}</span>
      </div>
      <label>
        이름
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: Qwen-Image-Edit" />
      </label>
      <label>
        모델 계열
        <select value={family} onChange={(e) => setFamily(e.target.value)}>
          {FAMILIES.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
      </label>
      <button className="primary" disabled={!path || !name.trim()} onClick={() => void add()}>
        추가
      </button>
      {error && <p className="error-text">{error}</p>}
    </div>
  )
}
