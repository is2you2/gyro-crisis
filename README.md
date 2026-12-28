# Gyro Rail Shooter

휴대폰을 가로로 들고 기울여 조준하는 3D 아케이드 레일 슈터입니다. 항만의 적을 처치하면 다음 교전 지점으로 자동 이동합니다. 현재 싱글플레이를 먼저 구현하고 있으며, Ember를 통한 1~4인 협동과 PC·모바일 연동을 목표로 합니다.

- 모바일에서는 왼쪽을 누르면 엄폐와 장전, 오른쪽을 탭하면 사격합니다. 센서 사용에는 HTTPS 또는 localhost가 필요합니다.
- PC에서는 마우스로 조준하고 왼쪽 클릭으로 사격합니다. 오른쪽 버튼이나 Space를 누르면 엄폐합니다.

`npm ci` 후 `npm run dev`로 실행합니다. `npm run build`로 생성한 `build/`를 정적 서버에 배포할 수 있습니다.

[항만 모델링 컨셉 시트](assets-src/concepts/harbor.png) · [Ember API](works/REMOTE_PLAY.md)

## 3D 모델

`npm run models`는 `works/models/`의 개별 Meshy 원본 6개를 읽어 `static/models/`의 GLB와 [감축 통계](assets-src/model-stats.json)를 다시 생성합니다. 일반 빌드에는 원본이 필요하지 않습니다. 일체형 Offshore 모델은 배치 참고용이며 배포하지 않습니다.

각 파일에 같은 재질을 공유하는 여러 거리별 메시가 있습니다. 외부 뷰어에서는 `_LOD0`만 켜서 근거리 모델을 확인하세요. [Blender 비교 렌더](assets-src/lod-comparison.png)는 캐릭터·방벽과 컨테이너·크레인·창고를 각각 근거리, 원거리 순으로 보여줍니다.

[항만 배치 및 거리 설정](src/lib/port.ts)에서 위치는 미터, 회전은 라디안입니다. WebGL 2에서는 시야 안의 소품을 종류와 거리별로 묶고 캐릭터는 독립 골격을 사용합니다. SVG 대체 화면은 간이 모델을 사용합니다.
