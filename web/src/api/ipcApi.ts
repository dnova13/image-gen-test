import type { Api } from './Api'

declare global {
  interface Window {
    /** 앱판 preload가 노출하는 API */
    imagegen?: Api
  }
}

/** 앱판 구현. 실제 호출은 preload가 노출한 window.imagegen이 처리한다 */
export function createIpcApi(): Api {
  const api = window.imagegen
  if (!api) {
    throw new Error('Electron preload API를 찾을 수 없습니다.')
  }
  return api
}
