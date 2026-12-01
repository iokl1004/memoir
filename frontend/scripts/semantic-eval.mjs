// 의미 검색 정확도 시험. 예시 메모 30개와, 메모와 다른 말로 쓴 검색어 30개로
// 지금의 글자 검색, 뜻 검색, 둘을 섞은 검색이 정답 메모를 몇 위에 올리는지 비교해요.
// 화면(semantic.ts)과 같은 모델·머리말(query/passage)을 써요. 서버와 브라우저는 필요 없어요.
//   frontend 폴더에서: node scripts/semantic-eval.mjs
// 처음 한 번은 모델(약 120MB)을 받아요. 받은 모델은 node_modules/@huggingface/transformers/.cache에 남아요.
import { pipeline } from '@huggingface/transformers'

const memos = [
  '미팅 결정사항: 출시일은 3월 둘째 주로 확정, 디자인 리뷰는 금요일',
  '고양이 사료 주문하기, 모래도 같이 사기',
  '여행 준비물: 여권, 충전기, 환전한 엔화',
  '스프링 부트에서 트랜잭션이 롤백되지 않는 문제 정리',
  '엄마 생신 선물 아이디어: 스카프, 안마기',
  '운동 루틴: 월수금 하체, 화목 상체, 주말 유산소',
  '전세 계약 갱신할 때 확인할 것: 확정일자, 보증보험',
  '읽고 싶은 책 목록: 데미안, 코스모스, 사피엔스',
  '감기 기운 있을 때 먹을 것: 생강차, 꿀물',
  '분기 매출 보고서 초안, 지난 분기 대비 12% 증가',
  '김치찌개 레시피: 묵은지, 돼지 앞다리살, 두부',
  '자동차 정기 점검: 엔진오일 교체, 타이어 공기압',
  '토익 단어 외우기 하루 50개, 주말에 모의고사',
  '이사 체크리스트: 전입신고, 인터넷 이전, 도시가스',
  '면접 예상 질문: 자기소개, 가장 힘들었던 프로젝트',
  '월급날 할 일: 적금 넣기, 카드값 확인',
  '베란다 화분 물 주기: 몬스테라 일주일에 한 번',
  '서버 비용 줄이기: 안 쓰는 인스턴스 정리, 예약 요금제',
  '아이 어린이집 준비물: 낮잠 이불, 여벌 옷',
  '치과 예약 다음 주 화요일 오후 3시, 스케일링',
  '캠핑 장비 목록: 텐트, 침낭, 버너, 랜턴',
  '블로그 글감: 리액트 상태 관리 비교, 테스트 코드 습관',
  '결혼식 축의금 정리: 친구 10만원, 회사 동료 5만원',
  '다이어트 식단: 아침 그릭요거트, 점심 샐러드',
  '노트북 느려짐: 시작 프로그램 끄기, 디스크 정리',
  '부동산 청약 일정: 다음 달 1순위 접수',
  '강아지 산책 시간 아침 7시, 저녁 8시',
  '팀 회고: 잘한 점은 배포 자동화, 아쉬운 점은 문서화',
  '세탁기 고장: 탈수 안 됨, AS 신청 번호 메모',
  '영어 회화 표현: 미팅 일정 바꾸자고 말하는 법',
]
// [검색어, 정답 메모 번호]
const cases = [
  ['회의 때 정한 거', 0], ['반려묘 밥', 1], ['해외 나갈 때 챙길 것', 2], ['DB 커밋 안 되는 버그', 3],
  ['부모님 생일 선물', 4], ['헬스장 계획', 5], ['집 계약', 6], ['독서 리스트', 7], ['아플 때', 8], ['실적 정리', 9],
  ['찌개 끓이는 법', 10], ['차 정비', 11], ['영어 시험 공부', 12], ['새 집으로 옮길 때', 13], ['취업 준비', 14],
  ['돈 들어오면 할 일', 15], ['식물 키우기', 16], ['클라우드 요금 아끼기', 17], ['유치원 챙길 것', 18], ['이 닦으러 병원', 19],
  ['야외에서 잘 때 필요한 것', 20], ['글 쓸 주제', 21], ['경조사비', 22], ['살 빼기 메뉴', 23], ['컴퓨터가 버벅일 때', 24],
  ['아파트 분양', 25], ['개 데리고 나가기', 26], ['프로젝트 돌아보기', 27], ['가전제품 수리', 28], ['외국인과 약속 변경', 29],
]

/** 지금 앱의 글자 검색(offline.ts의 searchMemos)과 같은 규칙: 낱말이 모두 들어 있어야 해요. */
const keyword = q => {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
  return memos.map((m, i) => [m.toLowerCase(), i]).filter(([m]) => terms.every(t => m.includes(t))).map(([, i]) => i)
}

// 다른 모델과 비교할 때: node scripts/semantic-eval.mjs <모델 이름> (e5가 아니면 머리말 없이)
const MODEL = process.argv[2] ?? 'Xenova/multilingual-e5-small'
const prefix = MODEL.includes('e5') ? kind => `${kind}: ` : () => ''
const embed = await pipeline('feature-extraction', MODEL, { dtype: 'q8' })
const vec = async (kind, texts) => (await embed(texts.map(t => prefix(kind) + t), { pooling: 'mean', normalize: true })).tolist()
const docs = await vec('passage', memos)
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)

const score = { keyword: [0, 0], semantic: [0, 0], hybrid: [0, 0] }
const right = [], wrongTop = []
for (const [q, want] of cases) {
  const [qv] = await vec('query', [q])
  const ranked = docs.map((d, i) => [dot(d, qv), i]).sort((a, b) => b[0] - a[0])
  const sem = ranked.map(r => r[1])
  const kw = keyword(q)
  // 화면과 같은 섞기: 글자 검색 결과를 먼저, 그 뒤에 뜻이 비슷한 메모(겹치는 것 빼고)
  const hybrid = [...kw, ...sem.filter(i => !kw.includes(i))]
  for (const [name, list] of [['keyword', kw], ['semantic', sem], ['hybrid', hybrid]]) {
    if (list[0] === want) score[name][0]++
    if (list.slice(0, 3).includes(want)) score[name][1]++
  }
  right.push(ranked.find(r => r[1] === want)[0])
  wrongTop.push(ranked.find(r => r[1] !== want)[0])
}

const n = cases.length
const pct = x => `${Math.round((x / n) * 100)}%`
console.log(`${MODEL}
시험: 메모 ${memos.length}개, 검색어 ${n}개 (검색어는 메모와 다른 말로 썼어요)`)
for (const [name, label] of [['keyword', '글자 검색'], ['semantic', '뜻 검색'], ['hybrid', '섞은 검색']]) {
  console.log(`${label.padEnd(6)} 1위 정답 ${score[name][0]}/${n} (${pct(score[name][0])}), 3위 안 ${score[name][1]}/${n} (${pct(score[name][1])})`)
}
// 점수 기준(semantic.ts의 MIN_SCORE)을 정할 때 봐요: 정답 점수는 대부분 이 위, 엉뚱한 1등 점수는 이 아래면 좋아요.
const sorted = a => [...a].sort((x, y) => x - y)
const q = (a, p) => sorted(a)[Math.floor((a.length - 1) * p)].toFixed(3)
console.log(`정답 메모 점수: 최저 ${q(right, 0)}, 하위 10% ${q(right, 0.1)}, 가운데 ${q(right, 0.5)}`)
console.log(`정답 아닌 메모 중 1등 점수: 가운데 ${q(wrongTop, 0.5)}, 상위 10% ${q(wrongTop, 0.9)}, 최고 ${q(wrongTop, 1)}`)
