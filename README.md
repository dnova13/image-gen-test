# imagegen

ComfyUI를 백엔드로 쓰는 개인용 이미지 생성기입니다.
캐릭터 이미지를 기준으로 같은 캐릭터의 새 이미지를 만들거나, 텍스트만으로 새 이미지를 만듭니다.
LoRA와 생성 설정을 관리하고, 생성 기록을 갤러리로 모아 봅니다.

같은 기능을 두 가지 형태로 제공합니다.

- **서버판**: 리눅스 서버에서 실행하는 웹 서비스. 브라우저로 접속합니다.
- **앱판**: 윈도우와 맥에서 실행하는 데스크톱 앱 (Electron).

두 제품은 서로 연결되지 않고 각자 독립적으로 동작합니다.

## 주요 기능

- **캐릭터 기준 생성**: 캐릭터 이미지와 요구 사항을 넣어 그 캐릭터의 새 이미지 생성
- **텍스트 생성**: 프롬프트와 네거티브 프롬프트로 이미지 생성
- 워크플로(모델) 선택
- 이미지 크기, steps, CFG, seed 지정
- 모델 계열별 LoRA 선택과 강도 조절, 트리거 단어 자동 삽입
- 생성 진행률 표시와 취소
- 생성 기록 갤러리와 같은 설정으로 다시 생성, 결과를 기준 이미지로 다시 쓰기
- 자주 쓰는 설정을 프리셋으로 저장

## 동작 방식

그림 생성은 ComfyUI가 담당합니다.
이 프로젝트는 ComfyUI에서 내보낸 워크플로에 프롬프트, 설정값, 기준 이미지를 넣어 ComfyUI API로 보내고, 완성된 이미지와 생성 기록을 저장합니다.

| 용도 | 모델 |
|---|---|
| 텍스트 생성 | Anima, SDXL 애니 계열 |
| 캐릭터 기준 생성 | Qwen-Image-Edit, SDXL + IP-Adapter |

```
[서버판] 브라우저 → FastAPI → ComfyUI
[앱판]   Electron 화면 → Electron 메인 프로세스 → ComfyUI
```

## 구성

| | 백엔드 | 프론트엔드 |
|---|---|---|
| 서버판 | FastAPI (Python) | React + TypeScript (Vite) |
| 앱판 | Electron 메인 프로세스 (TypeScript) | React + TypeScript (서버판과 공용) |

```
imagegen/
  web/        # 공용 화면 (React + TypeScript)
  server/     # 서버판 백엔드 (FastAPI)
  app/        # 앱판 (Electron)
  fixtures/   # 테스트용 ComfyUI 워크플로
```

## 요구 사항

- **공통**: ComfyUI, API 형식으로 내보낸 워크플로 파일, 모델과 LoRA 파일
- **서버판**: Linux, NVIDIA GPU, Python 3.11 이상
- **앱판**: Windows 10/11 (x64) 또는 macOS (Apple Silicon)

## 앱판 실행

Node.js 22 이상이 필요하다.

```bash
npm install
npm run dev        # 개발 모드로 실행
npm test           # 단위 테스트
npm run build      # 빌드
```

처음 실행하면 설정 화면에서 ComfyUI 주소(기본 `http://127.0.0.1:8188`)를 확인하고, ComfyUI에서 **Export (API)** 로 내보낸 워크플로 파일을 등록한다.

## 문서

- [설계 문서](doc/DESIGN.md)
- [이미지 생성 이론](doc/THEORY.md)
