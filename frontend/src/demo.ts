// 가입 없이 써 보는 체험(/demo). 예시 메모를 이 탭의 메모리에만 두고 서버에는 아무것도 보내지 않아요.
// 새로고침하거나 탭을 닫으면 처음 예시로 돌아가요.
import type { User } from './api'
import type { Data, MemoRow, SectionRow } from './offline'

export const DEMO_USER: User = { id: 'demo', email: '체험 중' }
export const isDemo = (user: User) => user.id === DEMO_USER.id

/** 예시 메모의 그림. 임시 번호(음수)라 서버에서 받으려 하지 않고, 체험을 열 때 이 탭에 넣어 둬요(store.ts). */
export const DEMO_IMAGE = { id: -900, url: '/media/demo-chart.svg' }

const DAY = 86_400_000
/** 며칠 전, 같은 날 메모끼리는 한 시간씩 앞서게 */
const ago = (days: number, hours = 0) => new Date(Date.now() - days * DAY - hours * 3_600_000).toISOString()

const SECTIONS: [id: number, parentId: number | null, name: string][] = [
  [1, null, '미분류'],
  [2, null, '회사'],
  [3, 2, '회의록'],
  [4, null, '공부'],
  [5, 4, '영어'],
  [6, null, '생활'],
]

/**
 * [섹션, 제목, 줄들, 며칠 전, 고정, 휴지통]. 맨 앞 안내 메모가 가장 최근이라 처음에 열려요.
 * 줄: "[ ] 글"·"[x] 글"은 할 일, "!img"는 그림, 나머지는 문단이에요.
 */
const MEMOS: [sectionId: number, title: string, lines: string[], days: number, pinned?: boolean, trashed?: boolean][] = [
  [1, 'memoir 체험 안내', [
    '섹션을 고르고, 목록에서 메모를 열어 보세요.',
    '위 검색창에 "회의"를 적으면 제목과 본문에서 찾아요.',
    'PC에서는 메모를 끌어 다른 섹션에 놓으면 옮겨지고, 오른쪽 클릭으로 고정하거나 휴지통에 넣어요. 휴대폰은 메모를 길게 눌러 골라요.',
    '그림은 붙여 넣거나 끌어다 놓으면 들어가고, 위 "할 일 목록" 버튼으로 체크리스트를 만들어요. 단축키는 ? 키를 눌러 보세요.',
    '여기서 바꾼 내용은 이 탭에만 있고, 새로고침하면 처음으로 돌아가요.',
  ], 0, true],
  [2, '이번 주 할 일', ['[x] 배포 전 점검 목록 정리', '[ ] 디자인 리뷰 의견 반영', '[ ] 금요일 회고 준비'], 0, true],
  [3, '12월 배포 일정', ['수요일에 배포하고, 목요일과 금요일은 지켜봐요.', '!img', '배포 전날 오후 6시부터는 변경을 멈춰요.'], 1],
  [3, '주간 회의 11/24', ['검색 속도 개선 결과 공유: 평균 0.2초', '다음 스프린트: 오프라인 편집 다듬기', '담당: 프론트 2명, 백엔드 1명'], 6],
  [3, '킥오프 회의', ['목표: 섹션별 메모와 빠른 검색', '일정: 4주, 매주 금요일 데모'], 20],
  [2, '배포 순서', ['1) 테스트 통과 확인', '2) DB 변경 먼저 반영', '3) 화면 배포 후 접속 확인'], 3],
  [4, 'SQL 인덱스 정리', ['자주 찾는 열에 인덱스를 걸면 읽기가 빨라져요.', '대신 쓰기가 조금 느려지니 꼭 필요한 곳에만 걸어요.'], 2],
  [4, 'React 상태 관리 메모', ['화면에만 쓰는 값은 useState, 여러 화면이 함께 쓰면 위로 올리거나 store로 빼요.'], 9],
  [5, '자주 쓰는 영어 표현', ['Could you walk me through it? — 차근차근 설명해 주실래요?', "I'll get back to you. — 확인하고 다시 연락드릴게요."], 1, true],
  [5, '단어장 11월', ['postpone 미루다', 'deadline 마감', 'draft 초안'], 12],
  [6, '장보기', ['[ ] 우유', '[ ] 달걀', '[x] 사과', '[ ] 세제 리필'], 0],
  [6, '12월 여행 계획', ['숙소: 바다 가까운 곳', '기차표는 출발 2주 전에 예매', '챙길 것: 충전기, 우산'], 4],
  [6, '지난달 장보기', ['쌀, 김, 두부'], 25, false, true],
  [6, '읽고 싶은 책', ['『데이터 중심 애플리케이션 설계』', '『객체지향의 사실과 오해』'], 15],
]

const escape = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const TASK = /^\[( |x)\] (.*)$/

/** 줄들을 편집기 본문으로. 이어진 할 일은 한 목록으로 묶어요(TipTap TaskList 모양). */
function toHtml(lines: string[]): string {
  let html = ''
  let tasks = ''
  const flush = () => { if (tasks) html += `<ul data-type="taskList">${tasks}</ul>`; tasks = '' }
  for (const line of lines) {
    const task = TASK.exec(line)
    if (task) {
      const done = task[1] === 'x'
      tasks += `<li data-type="taskItem" data-checked="${done}"><label><input type="checkbox"${done ? ' checked' : ''}><span></span></label><div><p>${escape(task[2])}</p></div></li>`
      continue
    }
    flush()
    html += line === '!img' ? `<img src="/img/${DEMO_IMAGE.id}" width="520">` : `<p>${escape(line)}</p>`
  }
  flush()
  return html
}

/** 체험용 예시 메모와 섹션. 열 때마다 새로 만들어서 날짜가 늘 최근이에요. */
export function demoData(): Data {
  const sections = new Map<number, SectionRow>(SECTIONS.map(([id, parentId, name], i) =>
    [id, { id, parentId, name, isDefault: id === 1, position: (i + 1) * 1024, createdAt: ago(30) }]))
  const memos = new Map<number, MemoRow>(MEMOS.map(([sectionId, title, lines, days, pinned, trashed], i) => {
    const id = i + 1
    const at = ago(days, i)
    return [id, {
      id, sectionId, position: (i + 1) * 1024, title,
      content: lines.filter(l => l !== '!img').map(l => l.replace(TASK, '$2')).join('\n'),
      contentHtml: toHtml(lines),
      createdAt: at, updatedAt: at, pinned: !!pinned, deletedAt: trashed ? ago(2) : null,
    }]
  }))
  return { sections, memos }
}
