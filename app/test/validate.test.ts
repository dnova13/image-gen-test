import { describe, expect, it } from 'vitest'
import type { Settings } from '../../web/src/api/types'
import { normalizeSettings } from '../src/main/config'
import { validateGenerateRequest } from '../src/main/validate'

const settings: Settings = {
  comfyUrl: 'http://127.0.0.1:8188',
  timeoutSec: 600,
  workflows: [
    { id: 't', name: 'Anima', kind: 'text', family: 'anima', path: 'a.json' },
    { id: 'r', name: 'Qwen', kind: 'reference', family: 'qwen-edit', path: 'q.json' }
  ]
}

const base = { workflowId: 't', prompt: ' cat ', negative: '', width: 1024, height: 1024 }

describe('validateGenerateRequest', () => {
  it('올바른 요청을 정리해서 돌려준다', () => {
    expect(validateGenerateRequest(base, settings)).toMatchObject({ prompt: 'cat', width: 1024 })
  })

  it('없는 워크플로를 거부한다', () => {
    expect(() => validateGenerateRequest({ ...base, workflowId: 'x' }, settings)).toThrow()
  })

  it('캐릭터 기준 워크플로는 기준 이미지가 필요하고 크기는 비울 수 있다', () => {
    const ref = { workflowId: 'r', prompt: 'smile', negative: '' }
    expect(() => validateGenerateRequest(ref, settings)).toThrow(/기준 이미지/)
    expect(validateGenerateRequest({ ...ref, referenceImage: 'abc123.png' }, settings)).toMatchObject({
      referenceImage: 'abc123.png',
      width: undefined,
      height: undefined
    })
  })

  it('기준 이미지 이름에 경로가 들어 있으면 거부한다', () => {
    const ref = { workflowId: 'r', prompt: 'smile', negative: '' }
    expect(() => validateGenerateRequest({ ...ref, referenceImage: '../settings.json' }, settings)).toThrow()
    expect(() => validateGenerateRequest({ ...ref, referenceImage: 'a/b.png' }, settings)).toThrow()
  })

  it('텍스트 워크플로에 기준 이미지를 넣으면 거부한다', () => {
    expect(() => validateGenerateRequest({ ...base, referenceImage: 'abc.png' }, settings)).toThrow()
  })

  it('빈 프롬프트와 잘못된 크기를 거부한다', () => {
    expect(() => validateGenerateRequest({ ...base, prompt: '  ' }, settings)).toThrow()
    expect(() => validateGenerateRequest({ ...base, width: 1001 }, settings)).toThrow(/8의 배수/)
    expect(() => validateGenerateRequest({ ...base, height: 9999 }, settings)).toThrow()
  })
})

describe('normalizeSettings', () => {
  it('깨진 값은 기본값으로 바꾸고 잘못된 워크플로는 버린다', () => {
    const result = normalizeSettings({
      comfyUrl: 'ftp://x',
      timeoutSec: -1,
      workflows: [{ id: 1 }, settings.workflows[0]]
    })
    expect(result.comfyUrl).toBe('http://127.0.0.1:8188')
    expect(result.timeoutSec).toBe(600)
    expect(result.workflows).toHaveLength(1)
  })

  it('주소 끝의 경로와 슬래시를 정리한다', () => {
    expect(normalizeSettings({ comfyUrl: 'http://192.168.0.5:8188/' }).comfyUrl).toBe('http://192.168.0.5:8188')
  })
})
