# Gyro Rail Shooter

휴대폰을 가로로 들고 기울여 조준하는 3D 아케이드 레일 슈터입니다. 항만의 적을 처치하면 다음 교전 지점으로 자동 이동합니다. 현재 싱글플레이를 먼저 구현하고 있으며, Ember를 통한 1~4인 협동과 PC·모바일 연동을 목표로 합니다.

- 모바일에서는 왼쪽을 누르면 엄폐와 장전, 오른쪽을 탭하면 사격합니다. 센서 사용에는 HTTPS 또는 localhost가 필요합니다.
- PC에서는 마우스로 조준하고 왼쪽 클릭으로 사격합니다. 오른쪽 버튼이나 Space를 누르면 엄폐합니다.

`npm ci` 후 `npm run dev`로 실행합니다. `npm run build`로 생성한 `build/`를 정적 서버에 배포할 수 있습니다.

[항만 모델링 컨셉 시트](assets-src/concepts/harbor.png) · [Ember API](works/REMOTE_PLAY.md)
