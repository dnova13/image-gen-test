# 개인용 이미지 생성기 설계

## 1. 목표

개인용 이미지 생성기를 **서버판**과 **앱판**으로 만든다. 둘은 서로 연결되지 않는 독립 제품이고 기능은 같다.
그림 생성은 ComfyUI가 맡고, 이 프로젝트는 ComfyUI를 편하게 쓰는 화면과 기록 관리를 만든다.

### 요구 사항

| | 요구 사항 | 입력 |
|---|---|---|
| ① | **캐릭터 기준 생성**: 캐릭터 이미지와 요구 사항을 넣으면, 그 캐릭터의 새 이미지를 생성한다 | 이미지 + 텍스트 |
| ② | **텍스트 생성**: 텍스트만으로 새 이미지를 생성한다 | 텍스트 |

생성 화면에 기준 이미지 칸을 두고, 이미지를 넣으면 ①, 비워 두면 ②로 동작한다.
이미지를 생성할 때마다 사용할 모델을 고른다 (3장).

### 진행 범위

- **앱판(데스크톱 앱)을 먼저 만든다.**
- **서버판은 보류한다.** 2060에서 각 모델의 성능 테스트가 먼저 필요하므로, 테스트 후 다시 계획한다. 서버판 관련 내용(7장 등)은 그때까지 참고용으로 둔다.

## 2. 사용 환경

| 기기 | 제품 | 사양 | 비고 |
|---|---|---|---|
| 윈도우 노트북 | 앱판 | RTX 5070 Laptop, VRAM 8GB, RAM 약 32GB | 주 개발·사용 기기. CUDA 12.8 이상 PyTorch 필요 |
| 맥 | 앱판 | M4 Pro, 통합 메모리 24GB | MPS 사용. fp8 대신 bf16/fp16 가중치 |
| 리눅스 서버 | 서버판 (보류) | RTX 2060, VRAM 6GB | fp8이나 lowvram 설정이 필요할 수 있음 |

## 3. 모델

ComfyUI에서 아래 네 가지 모델을 쓴다. **사용자가 이미지를 생성할 때 모델을 직접 고른다.**
기준 이미지가 있으면 ①용 모델만, 없으면 ②용 모델만 선택지에 보여 준다.
기기별 실제 성능은 테스트로 확인한다 (11장).

| 모델 | 용도 | 필요 VRAM (대략) | 특징 |
|---|---|---|---|
| **Anima** | ② 텍스트 생성 | 6GB 이하 | 최신 애니메이션 특화 모델 (Cosmos 기반 2B). 태그와 자연어를 모두 이해. LoRA 생태계는 작음 |
| **SDXL 애니 계열** (Illustrious, NoobAI 등) | ② 텍스트 생성 | 약 6~7GB | LoRA와 ControlNet 생태계가 매우 큼. 아는 캐릭터가 많음 |
| **SDXL + IP-Adapter** | ① 캐릭터 기준 생성 (가벼운 방식) | 약 7~8GB | 학습 없이 이미지 1장을 조건으로 사용. 전체 인상 위주로 닮음. 2060에서도 가능 |
| **Qwen-Image-Edit** | ① 캐릭터 기준 생성 (고품질 방식) | 약 12GB (GGUF Q4) | 학습 없이 이미지 1장으로 세부까지 유지. 8GB에서는 일부를 RAM으로 넘겨서 실행. Lightning LoRA로 steps 단축 |

### 기기별 사용 예상

| 기기 | ② 텍스트 생성 | ① 캐릭터 기준 생성 |
|---|---|---|
| 윈도우 노트북 (8GB) | Anima, SDXL | Qwen-Image-Edit, SDXL + IP-Adapter |
| 맥 (24GB) | Anima, SDXL | Qwen-Image-Edit, SDXL + IP-Adapter (테스트 필요) |
| 리눅스 서버 (6GB, 보류) | Anima, SDXL | SDXL + IP-Adapter |

### LoRA

- LoRA는 기본 모델 계열 전용이다. SDXL용 LoRA는 Anima나 Qwen에 쓸 수 없다.
- 그래서 LoRA 목록은 **모델 계열별로 나눠** 관리하고, 선택한 워크플로의 계열에 맞는 LoRA만 보여 준다.

## 4. 기술 구성

| | 백엔드 | 프론트엔드 | 화면 ↔ 백엔드 |
|---|---|---|---|
| 서버판 | FastAPI (Python) | React + TS (Vite) | HTTP |
| 앱판 | Electron 메인 프로세스 (TS) | React + TS (**서버판과 같은 코드**) | IPC |

```
[서버판]
브라우저 ──HTTP──▶ FastAPI (0.0.0.0:8000)
                    ├─ /       → React 빌드 결과 (정적 파일)
                    ├─ /api/*  → API
                    └─ ComfyUI 클라이언트 ──▶ ComfyUI (127.0.0.1:8188)

[앱판]
Electron 앱 (실행 파일 하나)
 ├─ 화면 (renderer): React + TS
 ├─ preload: 허용한 API만 화면에 노출
 └─ 메인 프로세스 (Node, TS) ──▶ 로컬 ComfyUI (기본 127.0.0.1:8188)
```

### 앱판 백엔드를 Electron 메인 프로세스로 정한 이유

- Electron에는 Node.js가 들어 있어 파일, 네트워크, SQLite를 모두 다룰 수 있다. 무거운 일(GPU 생성)은 ComfyUI가 하므로 백엔드는 가볍다.
- FastAPI를 앱에 넣으면 Python 번들링, 서버 프로세스 관리, 포트 관리가 추가로 필요하다.
- 대신 워크플로 주입과 LoRA 삽입 로직을 Python과 TS로 두 번 작성한다. 같은 fixtures로 두 구현을 함께 테스트해 어긋나지 않게 관리한다.

## 5. 폴더 구조

```
imagegen/
  web/        # 공용 화면 (Vite + React + TS)
    src/api/
      Api.ts       # 화면이 쓰는 API 인터페이스
      httpApi.ts   # 서버판 구현 (fetch)
      ipcApi.ts    # 앱판 구현 (Electron IPC)
  server/     # 서버판 백엔드 (FastAPI)
  app/        # 앱판 (Electron 메인 프로세스, preload)
  fixtures/   # 실제 ComfyUI에서 내보낸 워크플로 (Python·TS 테스트 공용)
```

## 6. 공통 설계

### 워크플로

- 워크플로는 ComfyUI에서 API 형식으로 내보낸 JSON 파일이다.
- 워크플로마다 **종류**와 **모델 계열**을 함께 등록한다.
  - 종류: `text`(② 텍스트 생성), `reference`(① 캐릭터 기준 생성)
  - 모델 계열: `anima`, `sdxl`, `qwen-edit` 등 (LoRA 목록을 거르는 기준)
- 기기마다 쓸 워크플로를 설정으로 지정한다.

### 워크플로 주입

- KSampler에서 연결을 따라가 값을 넣는다. 노드 ID는 고정하지 않는다.
  - `positive`/`negative` → 텍스트 인코딩 노드의 텍스트
  - `latent_image` → `width`/`height`
  - KSampler 자체 → `seed`, `steps`, `cfg`
- `reference` 워크플로는 기준 이미지를 `LoadImage` 노드에 연결한다.
- 모델마다 텍스트 인코딩 노드 종류가 다르다 (예: Qwen 편집 모델은 이미지도 함께 받는 인코더). 종류별 주입 규칙은 실제 워크플로를 확인한 뒤 정한다.
- 구조를 인식하지 못하면 추측하지 않고 오류를 낸다.

### 기준 이미지 업로드

- 사용자가 올린 이미지는 ComfyUI `/upload/image`로 올리고, 돌려받은 파일 이름을 `LoadImage` 노드에 넣는다.
- 원본은 자체 폴더에도 저장해, 생성 기록에서 어떤 이미지를 기준으로 썼는지 남긴다.

### LoRA

- 모델 출력과 KSampler 사이에 LoRA 노드를 동적으로 끼워 넣는다. 여러 개를 이어 붙일 수 있다.
- 트리거 단어는 사용자가 직접 입력해 DB에 저장하고, 생성할 때 프롬프트에 자동으로 넣는다.

### ComfyUI 통신

- REST: `/prompt`(요청), `/upload/image`(기준 이미지), `/view`(이미지 받기), `/interrupt`(취소), `/object_info`(노드와 LoRA 목록 확인)
- WebSocket: 진행률과 완료 감지. 1단계부터 사용한다.
- 시작할 때 연결해 두고, 끊기면 계속 다시 연결한다. 연결되지 않은 동안 생성 요청이 오면 "ComfyUI 연결 안 됨"으로 안내한다.

### 작업 처리

- 작업은 **한 번에 하나씩** 처리한다 (대기열과 작업자 하나).
- 작업 상태는 메모리에 두고, 완료된 결과만 DB에 저장한다. 재시작하면 진행 중이던 작업은 사라진다.
- seed를 랜덤으로 요청해도 실제로 쓴 값을 기록한다.

### 저장

- 결과 이미지는 ComfyUI `/view`로 받아서 자체 폴더에 복사한다.
- SQLite 테이블: `images`(프롬프트, 설정, seed, 워크플로, 기준 이미지, 파일 경로), `loras`(모델 계열, 트리거 단어), `presets`

### 일관성 테스트

- 같은 fixtures를 넣었을 때 `workflow.py`와 `workflow.ts`의 결과가 같은지 비교한다.

## 7. 서버판 상세

| 모듈 | 역할 |
|---|---|
| `config.py` | 설정 (`pydantic-settings`, `.env`): ComfyUI 주소, 워크플로 목록, 저장 경로, `auth_token` |
| `comfy/client.py` | ComfyUI REST(httpx)와 WebSocket 통신 |
| `comfy/workflow.py` | 워크플로 주입, LoRA 삽입. 순수 함수 |
| `jobs.py` | `asyncio.Queue`와 작업자 하나 |
| `db.py` | SQLite (표준 `sqlite3`) |
| `routes/` | API |

- **접속**: `0.0.0.0:8000`, 인증 없음. `auth_token` 설정 자리만 만들어 둔다. ComfyUI는 `127.0.0.1`에만 열어 외부에 노출하지 않는다.
- **진행률**: 화면이 `GET /api/jobs/{id}`를 0.5~1초마다 조회한다.
- **개발**: Vite 개발 서버가 `/api` 요청을 FastAPI로 넘긴다 (proxy).
- **배포**: `uv`로 Python 환경 관리. systemd 서비스 두 개 (ComfyUI, 이 앱). 부팅할 때 자동 실행, 죽으면 다시 시작.
- **테스트**: pytest

### API

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/workflows` | 사용 가능한 워크플로 (종류, 모델 계열) |
| POST | `/api/uploads` | 기준 이미지 업로드, 업로드 ID 반환 |
| POST | `/api/generate` | 생성 요청 (워크플로, 프롬프트, 설정, 기준 이미지 ID), 작업 ID 반환 |
| GET | `/api/jobs/{id}` | 상태와 진행률 |
| POST | `/api/jobs/{id}/cancel` | 생성 취소 |
| GET | `/api/images` | 기록 목록 |
| GET | `/api/images/{id}/file` | 이미지 파일 받기 |
| GET | `/api/loras?family=...` | 모델 계열별 LoRA 목록과 트리거 단어 |
| PUT | `/api/loras/{name}` | 트리거 단어 저장 |
| GET/POST/PUT/DELETE | `/api/presets` | 프리셋 관리 |
| GET | `/api/status` | ComfyUI 연결 상태 |

## 8. 앱판 상세

| 역할 | 구현 |
|---|---|
| 백엔드 | Electron 메인 프로세스 (TS). 서버판 모듈과 1:1로 대응 (`config`, `comfy/client`, `comfy/workflow`, `jobs`, `db`) |
| ComfyUI 통신 | `fetch` + WebSocket |
| DB | `better-sqlite3` (네이티브 모듈. 패키징할 때 Electron 버전에 맞춰 다시 빌드) |
| 저장 위치 | 앱 데이터 폴더 (`userData`) |
| 화면 ↔ 백엔드 | preload가 `contextBridge`로 API 노출, 화면은 `ipcApi.ts`로 호출 |
| 진행률 | 메인 프로세스가 화면에 이벤트를 직접 보낸다 (조회 불필요) |
| 이미지 표시 | 앱 전용 프로토콜 (`imagegen://image/{id}`) |
| 보안 | `contextIsolation` 켬, `nodeIntegration` 끔 |
| 설정 | 화면의 설정 메뉴에서 ComfyUI 주소, 워크플로 목록 지정 |
| ComfyUI | 앱에 포함하지 않는다. 따로 설치하고 켜 둔다. 연결되지 않으면 화면에 안내 |
| 빌드 | `electron-vite`로 개발과 빌드, `electron-builder`로 패키징 |
| 배포 파일 | 윈도우 x64 설치 파일 (NSIS), 맥 arm64 `.dmg` (맥에서 빌드, 서명 없음) |
| 테스트 | vitest |

## 9. 화면 (공용)

- **생성**: 기준 이미지(선택), 모델 선택 (기준 이미지 유무에 맞는 모델만 표시), 프롬프트, 네거티브, 크기, LoRA, steps, CFG, seed. 진행률, 결과, 다운로드, 취소
- **갤러리**: 기록 목록, 상세 설정과 기준 이미지 보기, 같은 설정으로 다시 생성, 결과를 기준 이미지로 다시 쓰기
- **프리셋**: 저장, 불러오기, 삭제
- **설정**: ComfyUI 연결 상태, 워크플로 목록 (앱판은 ComfyUI 주소 변경 포함)

## 10. 단계

### 1단계: 텍스트 생성 (②)

- ComfyUI 연동 기반: 워크플로 주입, WebSocket 완료 감지
- 프롬프트와 네거티브 입력, 크기 선택, 생성
- 결과 표시와 다운로드
- ComfyUI 연결 실패와 시간 초과 안내
- Anima와 SDXL 워크플로 모두 동작 확인

### 2단계: 캐릭터 기준 생성 (①)

- 기준 이미지 업로드
- `reference` 워크플로 주입 (Qwen-Image-Edit, SDXL + IP-Adapter)
- 생성 화면의 모델 선택 (기준 이미지 유무에 따라 선택지 전환)

### 3단계: 세부 설정

- 모델 계열별 LoRA 선택, 강도 조절, 트리거 단어 저장과 자동 삽입
- steps, CFG, seed 지정
- 진행률 표시, 생성 취소

### 4단계: 기록과 재사용

- 생성 기록 갤러리
- 같은 설정으로 다시 생성
- 결과를 기준 이미지로 다시 쓰기
- 프리셋 저장

## 11. 모델 성능 테스트

구현과 별개로, 각 기기에서 3장에 적은 모델을 실제로 돌려 보고 기본 모델을 정한다.

**조건**
- 해상도 1024×1024 (모델 권장 해상도가 다르면 그것도 함께)
- ②는 같은 프롬프트, ①은 같은 캐릭터 이미지와 같은 지시문
- 같은 seed로 여러 장

**측정 항목**
- 한 장 생성 시간 (첫 실행의 모델 로딩 시간은 따로 기록)
- 최대 VRAM, RAM 사용량
- 오류나 메모리 부족 여부
- 품질: ②는 프롬프트 반영과 그림 품질, ①은 캐릭터가 얼마나 같게 유지되는지

**순서**
1. 윈도우 노트북: Anima, SDXL, SDXL + IP-Adapter, Qwen-Image-Edit (GGUF + Lightning)
2. 맥: 같은 구성
3. 리눅스 서버: Anima, SDXL, SDXL + IP-Adapter (서버판 계획을 다시 세울 때)

**첫 측정: 윈도우 노트북** (RTX 5070 Laptop 8GB, RAM 31GB, ComfyUI 0.48.0, 앱에서 생성 버튼부터 결과 표시까지)

| 모델 | 워크플로 | 설정 | 시간 | 결과 |
|---|---|---|---|---|
| SDXL 애니 (Animagine XL 4.0) | `fixtures/sdxl-text.json` | 1024×1024, 28 steps | 28초 (모델 로딩 포함) | 프롬프트 반영 좋음 |
| SDXL + IP-Adapter (PLUS, ViT-H) | `fixtures/sdxl-ipadapter-reference.json` | 1024×1024, 28 steps, weight 0.8 | 31초 | 머리색·눈·옷 색감과 그림체 유지. 배경 지시는 약하게 반영 (기준 이미지 배경을 따라감) |
| Qwen-Image-Edit 2509 (fp8 + Lightning 4 steps) | `fixtures/qwen-edit-reference.json` | 기준 이미지 크기 (약 1MP), 4 steps | 45초 (모델 로딩 포함) | 얼굴·머리·옷을 거의 그대로 유지하면서 배경과 자세 지시를 잘 반영 |

메모리 부족 오류는 없었다. 최대 VRAM·RAM 사용량과 Anima는 아직 측정하지 않았다.

## 12. 작업 방식

- 단계별로 구현하고, 각 단계가 실제 ComfyUI에서 동작하는지 확인한 뒤 다음 단계로 간다.
- ComfyUI 포트와 노드 구성은 가정하지 않고 직접 확인한다.
- **개발 순서**: 윈도우 앱판 → 맥 앱판 확인. 서버판은 2060 성능 테스트 후 다시 계획한다.
- **코드 작성은 사용자가 시작하라고 할 때 시작한다.**

## 13. 첫 작업

1. 윈도우 노트북에서 ComfyUI 설치 형태, 포트, 버전 확인
2. 네 가지 모델 설치와 성능 테스트 (11장)
3. 각 모델의 워크플로를 API 형식으로 내보내 `fixtures/`에 저장하고 노드 구성 확인
4. `imagegen/` 뼈대 생성 (`web/`, `app/`, `fixtures/`)
5. 앱판 1단계 구현과 실제 생성 확인
