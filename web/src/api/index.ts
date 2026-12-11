import type { Api } from './Api'
import { createIpcApi } from './ipcApi'

export type { Api } from './Api'
export * from './types'

/** 실행 환경에 맞는 API 구현을 고른다. 서버판(httpApi)은 서버판 작업 때 추가한다 */
export function createApi(): Api {
  return createIpcApi()
}
