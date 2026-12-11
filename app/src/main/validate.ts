// 화면에서 온 요청 값 검증
import type { GenerateRequest, Settings } from '../../../web/src/api/types'

const MIN_SIZE = 256
const MAX_SIZE = 2048
const MAX_PROMPT = 5000

function optionalNumber(value: unknown, min: number, max: number, name: string): number | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} 값이 올바르지 않습니다 (${min}~${max}).`)
  }
  return value
}

function size(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < MIN_SIZE || value > MAX_SIZE || value % 8 !== 0) {
    throw new Error(`${name}는 ${MIN_SIZE}~${MAX_SIZE} 사이의 8의 배수여야 합니다.`)
  }
  return value
}

/** 기준 이미지 이름은 앱이 만든 이름만 받는다 (경로 문자 금지) */
export const REFERENCE_NAME = /^[A-Za-z0-9_-]+\.(png|jpe?g|webp)$/i

function referenceName(value: unknown): string {
  if (typeof value !== 'string' || !value) throw new Error('기준 이미지를 넣으세요.')
  if (!REFERENCE_NAME.test(value)) throw new Error('기준 이미지 이름이 올바르지 않습니다.')
  return value
}

export function validateGenerateRequest(input: unknown, settings: Settings): GenerateRequest {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>

  const workflow = settings.workflows.find((w) => w.id === raw.workflowId)
  if (!workflow) throw new Error('워크플로를 선택하세요.')

  const prompt = typeof raw.prompt === 'string' ? raw.prompt.trim() : ''
  if (!prompt) throw new Error('프롬프트를 입력하세요.')
  if (prompt.length > MAX_PROMPT) throw new Error('프롬프트가 너무 깁니다.')
  const negative = typeof raw.negative === 'string' ? raw.negative.trim() : ''
  if (negative.length > MAX_PROMPT) throw new Error('네거티브 프롬프트가 너무 깁니다.')

  const seed = optionalNumber(raw.seed, 0, Number.MAX_SAFE_INTEGER, 'seed')

  let referenceImage: string | undefined
  let width: number | undefined
  let height: number | undefined
  if (workflow.kind === 'reference') {
    referenceImage = referenceName(raw.referenceImage)
    // 크기를 비우면 워크플로(기준 이미지) 크기를 따른다
    if (raw.width != null || raw.height != null) {
      width = size(raw.width, '가로')
      height = size(raw.height, '세로')
    }
  } else {
    if (raw.referenceImage) {
      throw new Error('텍스트 생성 워크플로에는 기준 이미지를 넣을 수 없습니다.')
    }
    width = size(raw.width, '가로')
    height = size(raw.height, '세로')
  }

  return {
    workflowId: workflow.id,
    prompt,
    negative,
    width,
    height,
    referenceImage,
    seed: seed === undefined ? undefined : Math.floor(seed),
    steps: optionalNumber(raw.steps, 1, 200, 'steps'),
    cfg: optionalNumber(raw.cfg, 0, 30, 'CFG')
  }
}
