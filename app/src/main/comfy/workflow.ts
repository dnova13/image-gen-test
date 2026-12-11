// ComfyUI API 형식 워크플로에 값을 넣는 순수 함수 모음.
// 노드 ID는 고정하지 않고 KSampler에서 연결을 따라가 대상 노드를 찾는다.

export interface ApiNode {
  class_type: string
  inputs: Record<string, unknown>
  _meta?: { title?: string }
}

export type ApiWorkflow = Record<string, ApiNode>

/** 노드 연결: [노드 ID, 출력 번호] */
export type Link = [string, number]

export class WorkflowError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WorkflowError'
  }
}

export interface TextParams {
  prompt: string
  negative: string
  width: number
  height: number
  seed: number
  steps?: number
  cfg?: number
}

const SAMPLER_TYPES = new Set(['KSampler', 'KSamplerAdvanced'])
const TEXT_KEYS = ['text', 'prompt'] as const
const MAX_DEPTH = 6

export function isLink(value: unknown): value is Link {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'string' &&
    typeof value[1] === 'number'
  )
}

/** JSON 문자열을 읽어 API 형식 워크플로인지 확인한다 */
export function parseWorkflow(json: string): ApiWorkflow {
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    throw new WorkflowError('워크플로 파일이 올바른 JSON이 아닙니다.')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new WorkflowError('워크플로 형식이 올바르지 않습니다.')
  }
  const record = data as Record<string, unknown>
  // 화면 저장 형식(nodes/links 배열)은 API 형식이 아니다
  if (Array.isArray(record.nodes) && Array.isArray(record.links)) {
    throw new WorkflowError(
      'ComfyUI 화면 저장 형식입니다. ComfyUI에서 "Export (API)"로 내보낸 파일을 사용하세요.'
    )
  }
  for (const [id, node] of Object.entries(record)) {
    const n = node as Partial<ApiNode> | null
    if (!n || typeof n.class_type !== 'string' || typeof n.inputs !== 'object') {
      throw new WorkflowError(`노드 ${id}의 형식이 올바르지 않습니다.`)
    }
  }
  return record as ApiWorkflow
}

/** 워크플로에서 샘플러 노드를 하나 찾는다. 없거나 여러 개면 오류 */
export function findSampler(workflow: ApiWorkflow): [string, ApiNode] {
  const samplers = Object.entries(workflow).filter(([, node]) =>
    SAMPLER_TYPES.has(node.class_type)
  )
  if (samplers.length === 0) {
    throw new WorkflowError('KSampler 노드를 찾을 수 없습니다.')
  }
  if (samplers.length > 1) {
    throw new WorkflowError(
      `KSampler 노드가 ${samplers.length}개 있습니다. 샘플러가 하나인 워크플로만 지원합니다.`
    )
  }
  return samplers[0]
}

/**
 * 연결을 거슬러 올라가며 조건에 맞는 첫 노드를 찾는다.
 * 중간에 조건 노드(ConditioningZeroOut 등)가 끼어 있어도 따라간다.
 */
export function findUpstream(
  workflow: ApiWorkflow,
  start: unknown,
  match: (node: ApiNode) => boolean
): string | null {
  if (!isLink(start)) return null
  const visited = new Set<string>()
  let frontier: string[] = [start[0]]
  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth++) {
    const next: string[] = []
    for (const id of frontier) {
      if (visited.has(id)) continue
      visited.add(id)
      const node = workflow[id]
      if (!node) continue
      if (match(node)) return id
      for (const value of Object.values(node.inputs)) {
        if (isLink(value)) next.push(value[0])
      }
    }
    frontier = next
  }
  return null
}

function textKeyOf(node: ApiNode): string | null {
  for (const key of TEXT_KEYS) {
    if (typeof node.inputs[key] === 'string') return key
  }
  return null
}

const hasText = (node: ApiNode): boolean => textKeyOf(node) !== null
const hasSize = (node: ApiNode): boolean =>
  typeof node.inputs.width === 'number' && typeof node.inputs.height === 'number'

/** 텍스트 생성 워크플로의 주입 대상 노드 ID */
export interface TextTargets {
  sampler: string
  positive: string
  negative: string
  latent: string
}

/** 주입 대상을 찾는다. 구조를 인식하지 못하면 추측하지 않고 오류를 낸다 */
export function locateTextTargets(workflow: ApiWorkflow): TextTargets {
  const [samplerId, sampler] = findSampler(workflow)

  const positive = findUpstream(workflow, sampler.inputs.positive, hasText)
  if (!positive) {
    throw new WorkflowError('KSampler의 positive에 연결된 텍스트 입력 노드를 찾을 수 없습니다.')
  }
  const negative = findUpstream(workflow, sampler.inputs.negative, hasText)
  if (!negative) {
    throw new WorkflowError('KSampler의 negative에 연결된 텍스트 입력 노드를 찾을 수 없습니다.')
  }
  if (positive === negative) {
    throw new WorkflowError('positive와 negative가 같은 텍스트 노드를 가리킵니다.')
  }
  const latent = findUpstream(workflow, sampler.inputs.latent_image, hasSize)
  if (!latent) {
    throw new WorkflowError('KSampler의 latent_image에 연결된 크기 지정 노드를 찾을 수 없습니다.')
  }
  return { sampler: samplerId, positive, negative, latent }
}

/** 텍스트 생성 값을 넣은 새 워크플로를 돌려준다. 원본은 바꾸지 않는다 */
export function injectText(workflow: ApiWorkflow, params: TextParams): ApiWorkflow {
  const result = structuredClone(workflow)
  const targets = locateTextTargets(result)

  const positive = result[targets.positive]
  positive.inputs[textKeyOf(positive)!] = params.prompt
  const negative = result[targets.negative]
  negative.inputs[textKeyOf(negative)!] = params.negative

  const latent = result[targets.latent]
  latent.inputs.width = params.width
  latent.inputs.height = params.height

  const sampler = result[targets.sampler]
  // KSamplerAdvanced는 seed 대신 noise_seed를 쓴다
  const seedKey = 'noise_seed' in sampler.inputs ? 'noise_seed' : 'seed'
  sampler.inputs[seedKey] = params.seed
  if (params.steps !== undefined) sampler.inputs.steps = params.steps
  if (params.cfg !== undefined) sampler.inputs.cfg = params.cfg

  return result
}

/** ComfyUI seed 범위 안의 랜덤 값 */
export function randomSeed(): number {
  return Math.floor(Math.random() * Number.MAX_SAFE_INTEGER)
}
