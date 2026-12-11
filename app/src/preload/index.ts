// 화면에 허용한 API만 노출한다
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Api } from '../../../web/src/api/Api'
import type { JobState } from '../../../web/src/api/types'

const api: Api = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  pickWorkflowFile: () => ipcRenderer.invoke('workflow:pick'),
  checkWorkflow: (path, kind) => ipcRenderer.invoke('workflow:check', path, kind),
  pickReferenceImage: () => ipcRenderer.invoke('reference:pick'),
  importReferenceImage: (data, fileName) => ipcRenderer.invoke('reference:import', data, fileName),
  useResultAsReference: (fileName) => ipcRenderer.invoke('reference:fromResult', fileName),
  referenceUrl: (name) => `imagegen://reference/${encodeURIComponent(name)}`,
  getStatus: () => ipcRenderer.invoke('comfy:status'),
  generate: (request) => ipcRenderer.invoke('job:generate', request),
  getJob: (jobId) => ipcRenderer.invoke('job:get', jobId),
  onJobUpdate: (callback) => {
    const listener = (_event: IpcRendererEvent, job: JobState) => callback(job)
    ipcRenderer.on('job:update', listener)
    return () => ipcRenderer.removeListener('job:update', listener)
  },
  imageUrl: (fileName) => `imagegen://image/${encodeURIComponent(fileName)}`,
  downloadImage: (fileName) => ipcRenderer.invoke('image:download', fileName)
}

contextBridge.exposeInMainWorld('imagegen', api)
