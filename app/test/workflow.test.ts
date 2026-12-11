import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  injectReference,
  injectText,
  locateTargets,
  locateTextTargets,
  parseWorkflow,
  WorkflowError,
  type ApiWorkflow
} from '../src/main/comfy/workflow'

// fixtures/sdxl-text.json은 표준 SDXL 노드로 구성한 예시 워크플로다.
// 실제 ComfyUI에서 내보낸 워크플로를 fixtures/에 추가하면 같은 방식으로 검증한다.
const fixture = (name: string): ApiWorkflow =>
  parseWorkflow(readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8'))

const params = {
  prompt: 'silver hair, smile',
  negative: 'lowres',
  width: 832,
  height: 1216,
  seed: 42
}

describe('locateTextTargets', () => {
  it('KSampler에서 연결을 따라 대상 노드를 찾는다', () => {
    expect(locateTextTargets(fixture('sdxl-text.json'))).toEqual({
      sampler: '3',
      positive: '6',
      negative: '7',
      latent: '5',
      image: null
    })
  })

  it('중간에 조건 노드가 끼어 있어도 텍스트 노드까지 따라간다', () => {
    const wf = fixture('sdxl-text.json')
    wf['20'] = { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['7', 0] } }
    wf['3'].inputs.negative = ['20', 0]
    expect(locateTextTargets(wf).negative).toBe('7')
  })

  it('KSampler가 없으면 오류를 낸다', () => {
    const wf = fixture('sdxl-text.json')
    delete wf['3']
    expect(() => locateTextTargets(wf)).toThrow(WorkflowError)
  })

  it('KSampler가 여러 개면 오류를 낸다', () => {
    const wf = fixture('sdxl-text.json')
    wf['30'] = structuredClone(wf['3'])
    expect(() => locateTextTargets(wf)).toThrow(/2개/)
  })

  it('positive와 negative가 같은 노드면 오류를 낸다', () => {
    const wf = fixture('sdxl-text.json')
    wf['3'].inputs.negative = ['6', 0]
    expect(() => locateTextTargets(wf)).toThrow(/같은 텍스트 노드/)
  })

  it('크기 지정 노드를 찾지 못하면 오류를 낸다', () => {
    const wf = fixture('sdxl-text.json')
    delete wf['5']
    expect(() => locateTextTargets(wf)).toThrow(/latent_image/)
  })
})

describe('injectText', () => {
  it('프롬프트, 크기, seed를 넣고 원본은 바꾸지 않는다', () => {
    const original = fixture('sdxl-text.json')
    const before = JSON.stringify(original)
    const result = injectText(original, { ...params, steps: 30, cfg: 5 })

    expect(result['6'].inputs.text).toBe(params.prompt)
    expect(result['7'].inputs.text).toBe(params.negative)
    expect(result['5'].inputs).toMatchObject({ width: 832, height: 1216 })
    expect(result['3'].inputs).toMatchObject({ seed: 42, steps: 30, cfg: 5 })
    expect(JSON.stringify(original)).toBe(before)
  })

  it('steps와 cfg를 주지 않으면 워크플로 값을 유지한다', () => {
    const result = injectText(fixture('sdxl-text.json'), params)
    expect(result['3'].inputs).toMatchObject({ steps: 28, cfg: 6 })
  })

  it('KSamplerAdvanced는 noise_seed에 넣는다', () => {
    const wf = fixture('sdxl-text.json')
    wf['3'].class_type = 'KSamplerAdvanced'
    delete wf['3'].inputs.seed
    wf['3'].inputs.noise_seed = 0
    const result = injectText(wf, params)
    expect(result['3'].inputs.noise_seed).toBe(42)
    expect(result['3'].inputs.seed).toBeUndefined()
  })
})

describe('parseWorkflow', () => {
  it('화면 저장 형식은 안내 문구와 함께 거부한다', () => {
    expect(() => parseWorkflow(JSON.stringify({ nodes: [], links: [] }))).toThrow(/Export \(API\)/)
  })

  it('JSON이 아니면 거부한다', () => {
    expect(() => parseWorkflow('{')).toThrow(WorkflowError)
  })
})

describe('injectReference', () => {
  const withImage = (): ApiWorkflow => {
    const wf = fixture('sdxl-text.json')
    wf['10'] = { class_type: 'LoadImage', inputs: { image: 'example.png' } }
    return wf
  }

  it('LoadImage에 기준 이미지를 넣고 크기를 주면 크기도 넣는다', () => {
    const result = injectReference(withImage(), { ...params, image: 'imagegen/ref.png' })
    expect(result['10'].inputs.image).toBe('imagegen/ref.png')
    expect(result['6'].inputs.text).toBe(params.prompt)
    expect(result['5'].inputs).toMatchObject({ width: 832, height: 1216 })
  })

  it('크기 지정 노드가 없어도 된다 (기준 이미지 크기를 따르는 워크플로)', () => {
    const wf = withImage()
    wf['11'] = { class_type: 'VAEEncode', inputs: { pixels: ['10', 0], vae: ['4', 2] } }
    wf['3'].inputs.latent_image = ['11', 0]
    delete wf['5']
    expect(locateTargets(wf, 'reference')).toMatchObject({ latent: null, image: '10' })
    const result = injectReference(wf, { ...params, image: 'ref.png' })
    expect(result['10'].inputs.image).toBe('ref.png')
  })

  it('LoadImage가 없거나 여러 개면 오류를 낸다', () => {
    expect(() => locateTargets(fixture('sdxl-text.json'), 'reference')).toThrow(/LoadImage/)
    const wf = withImage()
    wf['12'] = { class_type: 'LoadImage', inputs: { image: 'b.png' } }
    expect(() => locateTargets(wf, 'reference')).toThrow(/2개/)
  })
})
