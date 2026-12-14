# 나의 영화 기록 (My Cinema Journal)

본 영화를 포스터, 별점, 한줄평으로 기록하고 인생 영화 TOP 3를 모아 보는 개인 영화 저널 웹앱입니다. 비즈니스 프로그래밍 수업의 개인 Term Project입니다.

- 웹앱: https://movie-log-rust.vercel.app/
- 작성자: 김건희 (20261336)

## 주요 기능

- 영화 기록 추가, 수정, 삭제 (제목, 감상일, 별점, 한줄평)
- 0.5점 단위 별점 (별의 왼쪽 절반은 0.5점)
- TMDB 포스터 검색과 후보 선택, 직접 입력
- 제목 검색, 정렬, 별점 필터, 더 보기, 리스트와 포스터 그리드 보기
- 카드 클릭 시 상세 팝업 (원제, 개봉일, 장르, 러닝타임, 감독, 출연진, 줄거리)
- 인생 영화 TOP 3 지정과 상단 컬렉션
- 통계 기반 취향 분석 (평균 별점, 최다 장르, 선호 감독)과 장르 기반 추천 (AI 키 불필요)
- 브라우저 localStorage 저장 (로그인과 서버 없음)

## 기술 스택

React, TypeScript, Vite, TMDB API, Vercel

## 실행 방법

```
npm install
npm run dev
```

프로젝트 최상위에 `.env.local` 파일을 만들고 본인의 TMDB API 키(v3)를 넣습니다.

```
VITE_TMDB_KEY=본인의_TMDB_키
```

`.env.local`은 GitHub에 올라가지 않습니다. 환경변수를 바꾼 뒤에는 개발 서버를 다시 시작합니다.

## 참고

- 기록은 각 브라우저의 localStorage에 저장되며 기기 간 동기화되지 않습니다.
- 학습용 무료 키를 사용하므로 키는 브라우저에서 확인될 수 있습니다.

## 출처

This product uses the TMDB API but is not endorsed or certified by TMDB.
