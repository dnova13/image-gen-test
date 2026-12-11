import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { JobState } from '../../web/src/api/types'
import type { HistoryResult } from '../src/main/comfy/client'
import { parseWorkflow, type ApiWorkflow } from '../src/main/comfy/workflow'
import { JobManager, type ComfyBackend } from '../src/main/jobs'

const workflow = parseWorkflow(
  readFileSync(resolve(__dirname, '../../fixtures/sdxl-text.json'), 'utf8')
)

const request = {
  workflowId: 'w1',
  prompt: 'cat',
  negative: 'lowres',
  width: 1024,
  height: 1024
}

function setup(historySequence: HistoryResult[], timeoutMs = 1000) {
  const sent: ApiWorkflow[] = []
  const updates: JobState[] = []
  let call = 0
  const backend: ComfyBackend = {
    queuePrompt: async (wf) => {
      sent.push(wf)
      return 'p1'
    },
    history: async () => historySequence[Math.min(call++, historySequence.length - 1)],
    viewImage: async () => Buffer.from('png')
  }
  const manager = new JobManager({
    backend: () => backend,
    loadWorkflow: async () => workflow,
    saveImage: async (jobId, index) => `${jobId}_${index}.png`,
    emit: (job) => updates.push(job),
    timeoutMs: () => timeoutMs,
    pollIntervalMs: 5
  })
  return { manager, sent, updates }
}

async function waitFor(manager: JobManager, id: string): Promise<JobState> {
  for (let i = 0; i < 200; i++) {
    const job = manager.get(id)!
    if (job.status === 'done' || job.status === 'error') return job
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error('작업이 끝나지 않았습니다')
}

describe('JobManager', () => {
  it('값을 넣은 워크플로를 보내고 결과 이미지를 저장한다', async () => {
    const { manager, sent } = setup([
      { state: 'pending' },
      { state: 'success', images: [{ filename: 'a.png', subfolder: '', type: 'output' }] }
    ])
    const id = manager.submit({ ...request, seed: 7 })
    const job = await waitFor(manager, id)

    expect(job.status).toBe('done')
    expect(job.images).toEqual([`${id}_0.png`])
    expect(job.seed).toBe(7)
    expect(sent[0]['6'].inputs.text).toBe('cat')
    expect(sent[0]['3'].inputs.seed).toBe(7)
  })

  it('seed를 비우면 랜덤 값을 만들어 기록한다', async () => {
    const { manager, sent } = setup([
      { state: 'success', images: [{ filename: 'a.png', subfolder: '', type: 'output' }] }
    ])
    const id = manager.submit(request)
    const job = await waitFor(manager, id)
    expect(Number.isInteger(job.seed)).toBe(true)
    expect(sent[0]['3'].inputs.seed).toBe(job.seed)
  })

  it('ComfyUI 실행 오류를 작업 오류로 전달한다', async () => {
    const { manager } = setup([{ state: 'error', message: 'CUDA out of memory' }])
    const job = await waitFor(manager, manager.submit(request))
    expect(job.status).toBe('error')
    expect(job.error).toContain('out of memory')
  })

  it('시간 안에 끝나지 않으면 시간 초과로 처리한다', async () => {
    const { manager } = setup([{ state: 'pending' }], 30)
    const job = await waitFor(manager, manager.submit(request))
    expect(job.status).toBe('error')
    expect(job.error).toContain('시간 초과')
  })

  it('진행률 이벤트를 해당 작업에 반영한다', async () => {
    const { manager, updates } = setup([
      { state: 'pending' },
      { state: 'pending' },
      { state: 'success', images: [{ filename: 'a.png', subfolder: '', type: 'output' }] }
    ])
    const id = manager.submit(request)
    await new Promise((r) => setTimeout(r, 2))
    manager.handleProgress('p1', 5, 20)
    await waitFor(manager, id)
    expect(updates.some((u) => u.progress?.value === 5 && u.progress.max === 20)).toBe(true)
  })

  it('작업을 한 번에 하나씩 순서대로 처리한다', async () => {
    const { manager, sent } = setup([
      { state: 'success', images: [{ filename: 'a.png', subfolder: '', type: 'output' }] }
    ])
    const first = manager.submit({ ...request, prompt: 'first' })
    const second = manager.submit({ ...request, prompt: 'second' })
    expect(manager.get(second)!.status).toBe('queued')
    await waitFor(manager, first)
    await waitFor(manager, second)
    expect(sent.map((w) => w['6'].inputs.text)).toEqual(['first', 'second'])
  })
})
