// Electron 메인 프로세스: 앱판의 백엔드 역할
import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { GenerateRequest, JobState, WorkflowCheck } from '../../../web/src/api/types'
import { ComfyClient } from './comfy/client'
import { locateTextTargets, parseWorkflow, WorkflowError } from './comfy/workflow'
import { SettingsStore } from './config'
import { JobManager } from './jobs'
import { validateGenerateRequest } from './validate'

const IMAGE_SCHEME = 'imagegen'

protocol.registerSchemesAsPrivileged([
  { scheme: IMAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

let mainWindow: BrowserWindow | null = null
let client: ComfyClient | null = null
const clientId = randomUUID()

const dataDir = (): string => app.getPath('userData')
const imageDir = (): string => join(dataDir(), 'images')
const settings = new SettingsStore(app.getPath('userData'))

/** 설정의 ComfyUI 주소에 맞는 클라이언트를 돌려준다. 주소가 바뀌면 새로 만든다 */
function getClient(): ComfyClient {
  const url = settings.get().comfyUrl
  if (!client || client.baseUrl !== url) {
    client?.close()
    client = new ComfyClient(url, clientId, (e) => jobs.handleProgress(e.promptId, e.value, e.max))
    client.connect()
  }
  return client
}

async function loadWorkflowFile(path: string) {
  let json: string
  try {
    json = await fs.readFile(path, 'utf8')
  } catch {
    throw new WorkflowError(`워크플로 파일을 읽을 수 없습니다: ${path}`)
  }
  return parseWorkflow(json)
}

function sendJobUpdate(job: JobState): void {
  mainWindow?.webContents.send('job:update', job)
}

const jobs = new JobManager({
  backend: getClient,
  loadWorkflow: async (workflowId) => {
    const entry = settings.get().workflows.find((w) => w.id === workflowId)
    if (!entry) throw new Error('선택한 워크플로가 설정에 없습니다.')
    return loadWorkflowFile(entry.path)
  },
  saveImage: async (jobId, index, data, source) => {
    await fs.mkdir(imageDir(), { recursive: true })
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '')
    const ext = extname(source.filename) || '.png'
    const name = `${stamp}_${jobId.slice(0, 8)}_${index}${ext}`
    await fs.writeFile(join(imageDir(), name), data)
    return name
  },
  emit: sendJobUpdate,
  timeoutMs: () => settings.get().timeoutSec * 1000
})

/** 결과 이미지 이름을 실제 경로로 바꾼다. 폴더 밖을 가리키는 이름은 거부한다 */
function resolveImage(fileName: string): string | null {
  const name = basename(fileName)
  if (!name || name !== fileName) return null
  return join(imageDir(), name)
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => settings.get())
  ipcMain.handle('settings:save', async (_e, next: unknown) => {
    const saved = await settings.save(next)
    getClient()
    return saved
  })

  ipcMain.handle('workflow:pick', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'API 형식 워크플로 선택',
      filters: [{ name: 'ComfyUI 워크플로 (API)', extensions: ['json'] }],
      properties: ['openFile']
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('workflow:check', async (_e, path: unknown): Promise<WorkflowCheck> => {
    if (typeof path !== 'string') return { ok: false, error: '파일 경로가 없습니다.' }
    try {
      locateTextTargets(await loadWorkflowFile(path))
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('comfy:status', async () => {
    const c = getClient()
    try {
      await c.ping()
      return { connected: true, url: c.baseUrl }
    } catch (error) {
      return {
        connected: false,
        url: c.baseUrl,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  })

  ipcMain.handle('job:generate', (_e, request: unknown) => {
    const valid: GenerateRequest = validateGenerateRequest(request, settings.get())
    return { jobId: jobs.submit(valid) }
  })

  ipcMain.handle('job:get', (_e, jobId: unknown) =>
    typeof jobId === 'string' ? jobs.get(jobId) : null
  )

  ipcMain.handle('image:download', async (_e, fileName: unknown) => {
    if (typeof fileName !== 'string') return false
    const source = resolveImage(fileName)
    if (!source) return false
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: '이미지 저장',
      defaultPath: fileName
    })
    if (result.canceled || !result.filePath) return false
    await fs.copyFile(source, result.filePath)
    return true
  })
}

function registerImageProtocol(): void {
  // imagegen://image/<파일 이름> → 앱 데이터 폴더의 결과 이미지
  protocol.handle(IMAGE_SCHEME, async (request) => {
    const url = new URL(request.url)
    const file = url.host === 'image' ? resolveImage(decodeURIComponent(url.pathname.slice(1))) : null
    if (!file) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: 'imagegen',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // 외부 링크는 기본 브라우저로 연다
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(async () => {
  await fs.mkdir(dataDir(), { recursive: true })
  await settings.load()
  registerImageProtocol()
  registerIpc()
  getClient()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  client?.close()
  if (process.platform !== 'darwin') app.quit()
})
