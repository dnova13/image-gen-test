import { useCallback, useEffect, useMemo, useState } from 'react'
import { createApi, type ComfyStatus, type Settings } from './api'
import { GeneratePage } from './pages/GeneratePage'
import { SettingsPage } from './pages/SettingsPage'

type Page = 'generate' | 'settings'

const STATUS_INTERVAL_MS = 5000

export function App() {
  const api = useMemo(() => createApi(), [])
  const [page, setPage] = useState<Page>('generate')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [status, setStatus] = useState<ComfyStatus | null>(null)

  const refreshStatus = useCallback(async () => {
    setStatus(await api.getStatus())
  }, [api])

  useEffect(() => {
    void api.getSettings().then(setSettings)
  }, [api])

  useEffect(() => {
    void refreshStatus()
    const timer = setInterval(() => void refreshStatus(), STATUS_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [refreshStatus])

  const saveSettings = async (next: Settings) => {
    const saved = await api.saveSettings(next)
    setSettings(saved)
    void refreshStatus()
    return saved
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1>imagegen</h1>
        <nav>
          <button className={page === 'generate' ? 'tab active' : 'tab'} onClick={() => setPage('generate')}>
            생성
          </button>
          <button className={page === 'settings' ? 'tab active' : 'tab'} onClick={() => setPage('settings')}>
            설정
          </button>
        </nav>
        <StatusBadge status={status} />
      </header>

      {status && !status.connected && (
        <div className="banner error">
          ComfyUI에 연결되지 않았습니다. ComfyUI를 실행했는지, 설정의 주소({status.url})가 맞는지 확인하세요.
        </div>
      )}

      <main className="content">
        {!settings ? (
          <p className="muted">불러오는 중…</p>
        ) : page === 'generate' ? (
          <GeneratePage api={api} settings={settings} onOpenSettings={() => setPage('settings')} />
        ) : (
          <SettingsPage api={api} settings={settings} onSave={saveSettings} />
        )}
      </main>
    </div>
  )
}

function StatusBadge({ status }: { status: ComfyStatus | null }) {
  if (!status) return <span className="badge">확인 중</span>
  return status.connected ? (
    <span className="badge ok" title={status.url}>
      ComfyUI 연결됨
    </span>
  ) : (
    <span className="badge error" title={status.error}>
      ComfyUI 연결 안 됨
    </span>
  )
}
