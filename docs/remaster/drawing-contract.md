# 그리기 데이터 계약 v1

엔진(`frontend/src/drawing/`), 저장, 과정 재생이 공유한다. 바꾸려면 이 문서와 테스트를 함께 바꾼다.

## 문서
```json
{"format":"drawlog-commands","version":1,"renderer":1,"side":1024,"base":false,"ops":[]}
```
- `base: true`는 기존 이미지 위에 덧그린 문서다. 이미지를 다시 만들 수 없으므로 서버에 선 기록을 저장하지 않고 이미지만 저장한다.
- 시작 상태는 id `1`인 투명 레이어 한 장과 흰 종이다. 레이어 id는 1 이상의 정수이고 다시 쓰지 않는다. 동시에 최대 3장.
- `ops`에는 커서 앞 명령만 넣는다. 되돌린 명령은 내보내지 않는다.

## 명령
| op | 필드 |
|---|---|
| `stroke` | `layer, tool, rgb, width, opacity, seed, points` |
| `fill` | `layer, rgb, runs` |
| `clear` | `layer` (`null`이면 모든 레이어) |
| `layer-add` | `layer, index` |
| `layer-remove` | `layer` |
| `layer-move` | `layer, index` |
| `layer-set` | `layer`, 그리고 `visible` 또는 `opacity`(0~255) |

- `tool`: `pen pencil marker watercolor highlighter eraser`
- `rgb`: `#rrggbb`, `width`: 1~128, `opacity`: 0~255 정수, `seed`: uint32
- `points`: `[x, y, pressure, t]` 정수. x/y는 1/16 단위(0~16384), pressure 0~1024, t는 획 시작부터 ms(0~65535)
- 점은 보정, 단순화(오차 0.25 단위 이내), 양자화가 끝난 꼭짓점이다. 붓 간격은 렌더러가 점 사이를 보간해 만든다. 처음 그릴 때도 이 점으로 그려 재생 결과와 같게 한다.
- `stroke`에 `join: true`가 있으면 바로 앞 획에서 이어진 것이다(캔버스 밖으로 나갔다 들어온 경우). 되돌리기와 다시 실행은 이어진 획을 한 번에 처리한다.
- `runs`: 채울 픽셀 구간 `[y, xStart, xEndExclusive]`. 재생 때 경계를 다시 탐색하지 않는다.

## 한도
직렬화한 UTF-8 JSON 4 MiB, 명령 5000개, 점 합계 150000개. 저장할 때 gzip 결과가 768 KiB를 넘어도 이미지만 저장한다. 넘으면 그리기는 막지 않고 `exportable: false`를 알린다.

## 엔진 API
`createDrawingEngine({ surface, onState })`는 아래를 제공한다. React 상태에 픽셀이나 점을 넣지 않는다.
- `setTool({tool, rgb, width, opacity, smoothing, usePressure})`, `undo()`, `redo()`, `clear(layer)`
- `setTool`의 `smoothing`은 0~1이다.
- `pickColor(clientX, clientY)`: 화면에 보이는 합성 색 `#rrggbb`. 사진은 제외한다.
- `setReference(image | null, {x, y, scale, opacity})`: 표시에만 쓰는 대고 그리기 사진. 문서, 히스토리, 내보내기에 들어가지 않는다.
- `createPlayer({canvas, document, maxDuration})`: `play() pause() seek(0~1) destroy()`와 `onProgress`. 시작 전에 전체를 검증한다.
- `addLayer()`, `removeLayer(id)`, `moveLayer(id, index)`, `setLayer(id, {visible, opacity})`, `selectLayer(id)`
- `loadImage(blobOrUrl)`, `loadDocument(doc)`, `resetView()`, `toDocument()`, `toBlob()`, `destroy()`
- `onState`: `{phase, canUndo, canRedo, layers, activeLayer, zoom, dirty, exportable}`
- `phase`: `loading | idle | drawing | gesture | saving | error`
- undo/redo는 동기다. 호출이 끝나면 확정 캔버스도 이미 바뀌어 있어야 한다.
