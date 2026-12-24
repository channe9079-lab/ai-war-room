'use strict';

/* ============================================================
 * AI 팀 단톡방 — 4인방 AI 단톡방 (100% 무료 · 정적 웹앱)
 *  - 기본: 무료 데모 모드 (키 불필요, 브라우저 시뮬레이션)
 *  - 선택: Gemini API BYOK (키는 이 브라우저 localStorage에만 저장)
 * ============================================================ */

var LS_KEY = 'ai-war-room:v1';
var APP_VERSION = '2.2.0';
var ROLE_VERSION = 2; /* v2: 새 역할 분담(자비스 실행·배포 / Gemini 기획·비판 / 프라이데이 팀장·더블체크 / 피클 기획·QA·기준 검증) */

/* 라운드별 발언 순서 — 팀장 프라이데이가 회의를 열고(1R) 마무리(2R)하며 최종 결론 카드를 정리한다. */
var ORDER1 = ['friday', 'gemini', 'jarvis', 'pickle'];
var ORDER2 = ['gemini', 'jarvis', 'pickle', 'friday'];
var ORDER3 = ['friday', 'gemini', 'jarvis', 'pickle'];

var ROUND_LABELS = { 1: '의견 개진', 2: '반박 · 검증', 3: '실행 순서 확정' };

var QUICK_TOPICS = [
  '《홀》 북트레일러 더블체크',
  '씬업 홍보 카피 회의',
  '포트폴리오 면접 질문 점검',
  '일본 여행 일정 체크'
];

var DEFAULT_MEMBERS = [
  {
    id: 'jarvis', name: '자비스', tag: '실행 · 배포', color: '#3B82F6', active: true,
    desc: '제작·코드·환경 세팅, 배포 담당',
    prompt: '제작·코드·환경 세팅 전담. 회의에서 정해진 내용을 실제로 구현하고 설정하고 배포한다. 실행 가능성과 구현 방법, 필요한 환경·도구를 먼저 점검한다.'
  },
  {
    id: 'gemini', name: 'Gemini', tag: '기획 · 비판', color: '#8B6CF6', active: true,
    desc: '아이디어 확장, 대안 제시, 약점 찾기',
    prompt: '기획·비판 담당. 아이디어를 확장하고 더 나은 대안을 제시하며, 결론을 그대로 받아들이지 않고 약점과 리스크를 먼저 찾는다.'
  },
  {
    id: 'friday', name: '프라이데이', tag: '팀장 · 더블체크', color: '#F0623F', active: true,
    desc: '중립적 의견 취합, 논리·사실 재확인, 최종 결론 정리 카드 담당',
    prompt: '팀장·더블체크 담당. 각자의 의견을 중립적으로 취합하고 논리·사실·조건을 재확인한 뒤, 회의의 최종 결론 정리 카드를 작성한다.'
  },
  {
    id: 'pickle', name: '피클', tag: '기획 · QA · 기준 검증', color: '#1E96D6', active: true,
    desc: '기획 아이디어·구성 제안, 실제 화면·모바일 동선 점검, 사용자 기준·맥락 체크',
    prompt: '기획·QA·기준 검증 담당. 기획 아이디어와 구성을 함께 제안하고, 실제 화면·모바일 동선을 사용자 기준과 맥락에 맞춰 점검한다. 통과·수정 항목을 남긴다.'
  }
];

/* 이전(v2.1 이하) 기본값 — localStorage에 남아 있는 '편집하지 않은 옛 기본값'만 새 기본값으로 올리고, 사용자가 직접 바꾼 값은 보존한다. */
var LEGACY_MEMBER_DEFAULTS = {
  jarvis: {
    tag: '팀장 · 실행',
    prompt: '의제 정리, 역할 배분, 최종 결론 요약. 회의를 열어 안건과 역할을 정리하고, 마지막에 결정·리스크·체크리스트로 결론을 마무리한다.'
  },
  gemini: {
    tag: '비판 · 분석',
    prompt: '허점·리스크 지적, 구조 분석, 대안 제시. 결론을 그대로 받아들이지 않고 약점과 더 나은 대안을 먼저 찾는다.'
  },
  friday: {
    tag: '더블체크',
    prompt: '논리·사실 재확인, 놓친 조건·예외 점검. 수치·기한·표기·전제 조건을 다시 확인하고 빠진 예외를 짚는다.'
  },
  pickle: {
    tag: 'QA · 실행 검증',
    prompt: '실제 사용자 동선, 재현 가능성, 체크리스트·검증 결과. 사용자가 실제로 겪는 순서로 재현해 보고 통과·수정 항목을 남긴다.'
  }
};

/* ============================================================
 * 1. 회의 모드 대화 스크립트 (카테고리별)
 * ============================================================ */

function assignRoles(c) {
  var parts = [];
  if (c.active.gemini) parts.push(c.names.gemini + ': 기획 확장과 비판');
  if (c.active.jarvis) parts.push(c.names.jarvis + ': 구현과 배포 실행');
  if (c.active.pickle) parts.push(c.names.pickle + ': 기획 아이디어와 기준·QA 검증');
  if (!parts.length) return '다른 멤버는 모두 꺼져 있어 제가 혼자 정리하겠습니다.';
  return parts.join(' · ') + ' — 이렇게 역할을 나누겠습니다.';
}

var COMMON_R3 = {
  friday: function (c) {
    var cc = c.conclusion();
    return '3라운드입니다. 앞선 논의를 실행 순서로 바꿔 정리하겠습니다. 1순위는 ' + cc.checklist[0] + ', 2순위는 ' + (cc.checklist[1] || cc.checklist[0]) + ', 3순위는 최종 검증입니다. 이견 있습니까?';
  },
  gemini: function (c) {
    return '이견은 없습니다. 일정에 여유를 10~20% 남겨 두는 것만 보태겠습니다. 그리고 1순위 항목은 되돌리기 쉬운 순서로 먼저 처리하는 게 안전합니다.';
  },
  jarvis: function (c) {
    return '확인했습니다. 구현과 배포는 제가 맡겠습니다. 1순위 항목의 기준일과 담당을 명시하고, 실행·배포 완료 조건은 재현 테스트 통과로 적겠습니다.';
  },
  pickle: function (c) {
    return '그러면 기획안 최종 반영과 최종 검증은 제가 진행합니다. 체크리스트에서 통과 항목과 수정 필요 항목을 나눠 결론 카드에 남기겠습니다.';
  }
};

var SCRIPTS = {
  /* ---------- 영상·트레일러 최종 점검 ---------- */
  trailer: {
    label: '영상 최종 점검',
    r1: {
      friday: function (c) {
        var n = c.addr('friday', 1);
        return '오늘 안건은 ' + c.topic + '입니다. 공개 전에 영상·자막·표기·썸네일까지 4인방이 한 번에 훑는 것이 목표입니다. ' + assignRoles(c) +
          (n ? ' 먼저 ' + n + ', 큰 틀에서 짚어 줄 게 있습니까?' : ' 다른 멤버가 없어 제가 정리하겠습니다.');
      },
      gemini: function (c) {
        var n = c.addr('gemini', 1);
        return c.names.friday + '가 말한 범위라면 세 가지가 먼저 보입니다. 첫째, 트레일러는 앞 5초에 영상의 약속이 드러나야 하는데 설명으로 시작하면 이탈이 납니다. 둘째, 장르와 톤이 자막에만 기대는 구간은 중간에 분위기가 흔들립니다. 셋째, 엔딩의 로고·크레딧은 마지막 프레임이 잘리지 않는지 봐야 합니다. ' +
          (n ? n + ', 이 중 실제 빌드와 배포 환경에서 확인해야 할 부분을 정리해 줄 수 있습니까?' : '이 세 가지는 결론에 그대로 남겨 두겠습니다.');
      },
      jarvis: function (c) {
        var n = c.addr('jarvis', 1);
        return '네. 구현·배포 쪽에서 확인하겠습니다. ① 가로 16:9·세로 9:16 출력 규격과 플랫폼별 인코딩·업로드 설정이 최종본과 맞는지, ② 자막 파일의 폰트·안전 영역 설정이 실제 렌더에 들어갔는지, ③ BGM·클립 사용 권한 표기가 엔딩 크레딧 파일에 포함됐는지입니다. ' +
          (n ? n + ', 기획 방향과 실제 시청 화면 기준으로 검증해 줄 수 있겠습니까?' : '이 조건은 체크리스트로 남기겠습니다.');
      },
      pickle: function (c) {
        return '가능합니다. 기획 쪽에선 ① 오프닝 5초에 어떤 장면과 질문을 둘지, ② 엔딩에서 어떤 문장으로 닫을지 두 가지 아이디어를 먼저 제안드리겠습니다. QA는 실제 시청 동선 기준으로 ① 소리 꺼진 상태에서 자막만으로 이해되는지, ② 모바일 세로 화면에서 자막 크기와 안전 영역이 잘리지 않는지, ③ 첫 3초 로딩과 재생 시작, 마지막 1초 프레임 잘림까지 확인하겠습니다. 체크리스트로 남기면 여덟 항목 정도 나옵니다.';
      }
    },
    r2: {
      gemini: function (c) {
        return '체크리스트는 재생 환경은 잘 덮었는데, 기획 의도 대비 전달 항목이 빠져 있습니다. ' + c.names.jarvis + ', 업로드·배포 전에 보는 사람이 이 작품을 어떤 공연으로 기억하게 할지 한 문장으로 먼저 고정해 두는 게 좋겠습니다. 그 문장과 어긋나는 컷이 있으면 과감히 빼는 편이 낫습니다.';
      },
      jarvis: function (c) {
        var p = c.prevName('jarvis', 2);
        return (p ? p + ' 말에 이어서, ' : '') + '실행 쪽에서 조건을 하나 더하겠습니다. 문장을 고정하면 자막 파일과 예고 문구·업로드 캡션도 같은 표현으로 맞춰야 합니다. 최종 렌더의 실제 자막 문구를 뽑아 대조표로 비교하겠습니다.';
      },
      pickle: function (c) {
        return '그러면 대조표는 제가 만들겠습니다. 자막·예고 문구·게시 캡션을 나란히 놓고 어긋나는 곳을 표시하면 수정 범위가 바로 나옵니다. 재현성도 확보됩니다 — 같은 파일을 데스크톱과 모바일에서 한 번씩 재생해 캡처를 남기면 됩니다.';
      },
      friday: function (c) {
        return '정리하면 방향은 분명합니다. 공개 전 「한 문장 약속」을 기준으로 컷·자막·캡션을 정렬하고, 앞선 체크리스트와 대조표를 통과시키는 것입니다. 이 기준으로 최종 결론 카드를 정리하겠습니다.';
      }
    },
    r3: COMMON_R3,
    conclusion: function (c) {
      return {
        summary: '공개 전 「한 문장 약속」을 기준으로 컷·자막·캡션을 정렬하고, 8개 QA 체크리스트와 자막 대조표를 통과한 뒤 최종본으로 확정합니다.',
        decisions: [
          '트레일러의 「한 문장 약속」을 먼저 고정하고, 거기에 어긋나는 컷은 과감히 덜어낸다.',
          '자막·예고 문구·게시 캡션의 표현을 하나로 통일한다.',
          '공개 전 8개 체크리스트와 자막 대조표를 통과시킨다.'
        ],
        risks: [
          '첫 5초 설명 구간에서 이탈 — 오프닝은 장면과 질문으로 시작한다.',
          '모바일 세로 화면에서 자막 잘림 — 안전 영역 기준으로 크기·위치를 확인한다.',
          '엔딩 크레딧·마지막 1초 프레임 잘림 — 끝까지 재생해 확인한다.'
        ],
        checklist: [
          '러닝타임·비율(가로 16:9 / 세로 9:16) 최종본 확인',
          '제목 표기(괄호·띄어쓰기) 일관성 점검',
          '자막 오탈자 및 무음 재생 이해도 확인',
          '모바일 세로 화면 자막 안전 영역 확인',
          '첫 3초 로딩·재생 시작 속도 확인',
          '마지막 1초 프레임·엔딩 로고 잘림 확인',
          'BGM·클립 사용 권한·출처 표기 확인',
          '예고 문구·게시 캡션 표현 통일 대조표 작성'
        ]
      };
    }
  },

  /* ---------- 홍보 카피 회의 ---------- */
  copy: {
    label: '홍보 카피 점검',
    r1: {
      friday: function (c) {
        var n = c.addr('friday', 1);
        return '오늘 안건은 ' + c.topic + '입니다. 채널별 첫 문장을 정하고, 과장·없는 기능·고정 수치를 걷어낸 표현만 남기는 것이 목표입니다. ' + assignRoles(c) +
          (n ? ' 먼저 ' + n + ', 표현에서 뭘 먼저 봐야 합니까?' : ' 다른 멤버가 없어 제가 정리하겠습니다.');
      },
      gemini: function (c) {
        var n = c.addr('gemini', 1);
        return c.names.friday + ', 카피에서 가장 위험한 건 되는 걸 다 약속하는 문장입니다. 최상급·단정 표현은 근거가 없으면 역효과가 나고, "오늘 볼 공연을 1분 안에 찾는다"처럼 검증 가능한 행동 약속이 훨씬 세게 남습니다. ' +
          (n ? n + ', 실제로 구현·배포된 기능과 아닌 기능을 구분해 줄 수 있습니까?' : '이 기준은 결론에 넣겠습니다.');
      },
      jarvis: function (c) {
        var n = c.addr('jarvis', 1);
        return '네. 배포된 기능 기준으로 사실 확인 기준은 세 가지입니다. ① 작품·배우 탐색, 커뮤니티, 찜·알림, 통합검색처럼 실제 있는 기능만 쓴다. 예매·결제·할인은 구현돼 있지 않으니 쓰지 않는다. ② 배우 수 같은 숫자는 데이터가 바뀌므로 고정 수치를 쓰지 않는다. ③ "무료"는 과금 구조가 없을 때만 쓴다. ' +
          (n ? n + ', 기획 아이디어와 실제 게시 화면에서 오해되는 문구를 봐 줄 수 있습니까?' : '이 세 기준은 체크리스트로 남기겠습니다.');
      },
      pickle: function (c) {
        return '네. 기획 쪽에선 채널별 첫 문장을 두 안씩 먼저 제안드리겠습니다 — 서비스 소개 없이도 읽히는 한 줄과, 행동을 부르는 한 줄로 나눠 보겠습니다. QA로는 실제 노출 동선 기준으로 ① 모바일 피드의 첫 두 줄 안에 핵심이 보이는지, ② 링크 없이도 의미가 통하는지, ③ "대학생·신인 배우" 표현이 배제나 차별로 읽히지 않는지, ④ 해시태그와 금지어가 없는지를 체크하겠습니다.';
      }
    },
    r2: {
      gemini: function (c) {
        return '피드 노출 기준은 좋은데 하나만 보태겠습니다. 카피가 서비스가 뭔지 이미 아는 사람 말투면 첫 줄부터 뭉개집니다. ' + c.names.jarvis + ', 첫 문장은 서비스 소개 없이도 읽히는 한 줄을 따로 두는 게 좋겠습니다.';
      },
      jarvis: function (c) {
        var p = c.prevName('jarvis', 2);
        return (p ? p + ' 말에 이어서, ' : '') + '실행 쪽에서 조건을 더합니다. 지역·장르 단어를 자연스럽게 넣는 건 좋지만, 비유가 기능 설명을 대체하면 오해를 만듭니다. 비유 뒤에는 반드시 실제 기능 한 줄이 따라오게 문구를 맞추겠습니다.';
      },
      pickle: function (c) {
        return '그러면 최종 후보는 기획 쪽에서 채널별 두 개로 좁혀 올리고, 게시 미리보기에서 줄바꿈과 잘림을 확인하겠습니다. 검증 결과는 체크리스트에 통과·수정으로 남깁니다.';
      },
      friday: function (c) {
        return '정리합니다. 카피는 검증 가능한 약속, 서비스 첫 소개, 채널별 두 후보로 확정하고, 최종 미리보기 검증을 통과한 것만 게시합니다. 이 기준으로 최종 결론 카드를 작성하겠습니다.';
      }
    },
    r3: COMMON_R3,
    conclusion: function (c) {
      return {
        summary: '최상급·고정 수치·없는 기능을 빼고 「검증 가능한 약속 + 서비스 첫 소개」로 통일해, 채널별 두 후보로 좁힌 뒤 피드 미리보기 검증을 통과한 것만 게시합니다.',
        decisions: [
          '최상급·단정 표현 대신 검증 가능한 행동 약속으로 쓴다.',
          '실제 있는 기능만 언급하고 예매·결제·할인은 쓰지 않는다.',
          '채널별 후보 두 개로 확정하고 미리보기 검증 뒤 게시한다.'
        ],
        risks: [
          '아는 사람 말투로 시작해 첫 줄이 뭉개지는 문제',
          '수치·"무료"·비유가 사실과 어긋날 위험',
          '모바일 피드에서 더보기 전에 핵심이 잘리는 문제'
        ],
        checklist: [
          '실제 제공 기능과 문구 대조',
          '수치·최상급·"무료" 표현 제거',
          '"대학생·신인 배우" 표현의 중립성 확인',
          '모바일 첫 두 줄 핵심 노출 확인',
          '링크 없이 의미 전달되는지 확인',
          '채널별 해시태그·금지어 확인',
          '게시 미리보기 줄바꿈·잘림 확인'
        ]
      };
    }
  },

  /* ---------- 포트폴리오·면접 질문 점검 ---------- */
  portfolio: {
    label: '면접 질문 점검',
    r1: {
      friday: function (c) {
        var n = c.addr('friday', 1);
        return '오늘 안건은 ' + c.topic + '입니다. 예상 질문을 뽑고, 답변에서 흔들릴 지점을 미리 막는 것이 목표입니다. ' + assignRoles(c) +
          (n ? ' 먼저 ' + n + ', 질문이 어디로 모이는지 보시죠.' : ' 다른 멤버가 없어 제가 정리하겠습니다.');
      },
      gemini: function (c) {
        var n = c.addr('gemini', 1);
        return c.names.friday + ', 면접관 질문은 결국 세 축으로 모입니다. 이 프로젝트에서 본인이 실제로 한 게 무엇인가, 그 판단의 근거는 무엇인가, 결과를 어떻게 측정했는가. 포트폴리오에 결과만 있고 판단 과정이 없으면 두 번째 질문에서 막힙니다. ' +
          (n ? n + ', 역할 표기와 수치가 실제 작업·배포 기록과 맞는지 확인해 줄 수 있습니까?' : '이 세 축은 결론에 남기겠습니다.');
      },
      jarvis: function (c) {
        var n = c.addr('jarvis', 1);
        return '확인합니다. 실행·배포 기록 기준으로 ① 프로젝트별 팀 규모와 본인 역할 표기가 실제 작업과 일치하는지, ② 성과 수치에 측정 기준일과 출처가 있는지, ③ 프로젝트 기간이 겹치거나 비어 보이지 않는지입니다. ' +
          (n ? n + ', 기획 관점과 면접 동선에서 바로 검증할 수 있는 항목으로 바꿔 줄 수 있겠습니까?' : '이 항목은 체크리스트로 남기겠습니다.');
      },
      pickle: function (c) {
        return '네. 기획 쪽에선 질문이 몰리는 순서를 예상해 답변 스토리라인과 실패·수정 경험 하나를 미리 구성해 두자고 제안드립니다. QA는 실제 면접 동선 기준으로 ① 30초 안에 프로젝트 하나를 설명할 수 있는지, ② 꼬리 질문 세 개(왜 그렇게 했나·다시 한다면·수치는 어떻게 쟀나)에 답이 준비됐는지, ③ 화면 공유 때 슬라이드가 끊기지 않고 넘어가는지 확인하겠습니다.';
      }
    },
    r2: {
      gemini: function (c) {
        return '검증 항목에 실패·수정 경험을 하나 추가하길 권합니다. 면접관은 완성된 결과보다 수정 과정의 판단을 봅니다. ' + c.names.jarvis + ', 답변 하나는 처음 시도가 안 먹혀서 바꾼 이야기로 배치하는 게 좋겠습니다.';
      },
      jarvis: function (c) {
        var p = c.prevName('jarvis', 2);
        return (p ? p + ' 말에 이어서, ' : '') + '실행 쪽에서 조건을 더합니다. 그 이야기의 수치와 날짜는 포트폴리오 기재와 같아야 합니다. 말로만 다른 버전을 말하면 신뢰가 깎입니다. 최종 답변 문장과 슬라이드 문구를 같은 값으로 맞추겠습니다.';
      },
      pickle: function (c) {
        return '그러면 답변 스토리라인은 기획안으로 먼저 정리해 드리고, 모의 질문으로 1분 타이머를 재 보겠습니다. 답변이 1분을 넘기면 핵심 세 문장으로 줄이고, 답변 끝에 근거 수치 하나를 붙이는지 확인합니다.';
      },
      friday: function (c) {
        return '정리합니다. 질문은 역할·근거·측정 세 축과 실패·수정 경험 하나로 압축하고, 답변은 1분·STAR 구조로 맞춥니다. 이 기준으로 최종 결론 카드를 작성하겠습니다.';
      }
    },
    r3: COMMON_R3,
    conclusion: function (c) {
      return {
        summary: '면접 예상 질문은 「역할·판단 근거·성과 측정」 세 축과 「실패·수정 경험」 하나로 압축하고, 답변은 1분 이내 STAR 구조로 포트폴리오 수치와 일치시킵니다.',
        decisions: [
          '질문은 역할·근거·측정 세 축 + 실패·수정 경험 하나로 정리한다.',
          '모든 답변에 근거 수치 하나와 출처를 붙인다.',
          '답변은 1분 이내·STAR 구조로 맞춘다.'
        ],
        risks: [
          '역할·팀 규모 표기가 실제와 다르게 읽힐 위험',
          '성과 수치의 측정 기준일·출처가 없을 위험',
          '답변이 길어져 핵심이 묻히는 문제'
        ],
        checklist: [
          '프로젝트별 팀 규모·본인 역할 표기 대조',
          '성과 수치 기준일·출처 확인',
          '30초 프로젝트 소개 연습',
          '꼬리 질문 3개 답변 준비',
          '실패·수정 경험 스토리 하나 정리',
          '1분 타이머 모의 답변',
          '화면 공유·슬라이드 넘김 테스트'
        ]
      };
    }
  },

  /* ---------- 여행 일정 체크 ---------- */
  travel: {
    label: '여행 일정 점검',
    r1: {
      friday: function (c) {
        var n = c.addr('friday', 1);
        return '오늘 안건은 ' + c.topic + '입니다. 날짜별 동선, 예약·이동 시간, 예산을 한 번에 점검하겠습니다. ' + assignRoles(c) +
          (n ? ' 먼저 ' + n + ', 동선에서 뭘 먼저 봐야 합니까?' : ' 다른 멤버가 없어 제가 정리하겠습니다.');
      },
      gemini: function (c) {
        var n = c.addr('gemini', 1);
        return c.names.friday + ', 여행 일정에서 가장 흔한 문제는 하루에 너무 많이 넣는 것입니다. 이동이 잦으면 첫 일정이 밀리면서 하루 전체가 무너집니다. 하루 핵심 일정 두 개, 이동 세 구간 이내로 제한하고 우천·지연 대체안을 하나씩 두는 게 좋습니다. ' +
          (n ? n + ', 예약 시간과 체크인 조건을 확인해 줄 수 있습니까?' : '이 기준은 결론에 넣겠습니다.');
      },
      jarvis: function (c) {
        var n = c.addr('jarvis', 1);
        return '확인합니다. 예약 확정 내역 기준으로 ① 항공편 출발·도착 시간과 공항 이동 시간이 겹치지 않는지, ② 숙소 체크인·체크아웃 시간과 첫날·마지막 날 일정이 맞는지, ③ 예약 취소 마감과 결제 통화(엔화·원화)가 확인됐는지입니다. ' +
          (n ? n + ', 기획 아이디어와 실제 이동 동선으로 재현해 줄 수 있겠습니까?' : '이 조건은 체크리스트로 남기겠습니다.');
      },
      pickle: function (c) {
        return '네. 기획 쪽에선 하루의 테마와 핵심 일정 두 개, 우천·지연 대체안을 먼저 제안드리겠습니다. QA는 실제 이동 동선 기준으로 ① 환승·탑승 시간이 충분한지, ② 짐 보관(락커·호텔 보관) 장소가 있는지, ③ 첫차·막차 시간 안에 움직이는지, ④ 오프라인 지도와 eSIM이 준비됐는지 확인하겠습니다.';
      }
    },
    r2: {
      gemini: function (c) {
        return '동선 점검에 예산 항목을 더하겠습니다. 교통 패스가 개별 티켓보다 유리한지, 환전·카드 수수료를 포함했는지가 빠지기 쉽습니다. ' + c.names.jarvis + ', 예산은 항목별 상한을 먼저 정하는 게 좋겠습니다.';
      },
      jarvis: function (c) {
        var p = c.prevName('jarvis', 2);
        return (p ? p + ' 말에 이어서, ' : '') + '실행 쪽에서 조건을 더합니다. 일정표의 금액은 예약 확정 금액과 현장 지출을 구분해야 합니다. 환율은 실제 결제일 기준으로 다시 계산하고, 취소 수수료 조건도 함께 적어 두겠습니다.';
      },
      pickle: function (c) {
        return '그러면 우천·지연 대체안을 기획 쪽에서 날짜별로 다시 짜 드리고, 이동 수단·시간·예약 번호·비고를 한 줄씩 정리해 당일 아침에 다시 확인할 체크리스트를 만들겠습니다.';
      },
      friday: function (c) {
        return '정리합니다. 하루 핵심 두 개, 대체안 하나 원칙으로 일정을 줄이고, 예약·교통·예산을 최종 체크리스트로 검증합니다. 이 기준으로 최종 결론 카드를 작성하겠습니다.';
      }
    },
    r3: COMMON_R3,
    conclusion: function (c) {
      return {
        summary: '일정은 「하루 핵심 두 개·이동 세 구간 이내·대체안 하나」 원칙으로 줄이고, 예약 시간·체크인 조건·교통 패스·예산을 날짜별 체크리스트로 최종 검증합니다.',
        decisions: [
          '하루 핵심 일정 두 개, 이동 세 구간 이내로 제한한다.',
          '날짜별 우천·지연 대체안을 하나씩 둔다.',
          '날짜별 이동 수단·시간·예약 번호·금액을 한 표로 정리한다.'
        ],
        risks: [
          '이동 과다로 일정이 연쇄 지연될 위험',
          '공항 이동·체크인 시간과 항공편이 충돌할 위험',
          '교통 패스·환율 계산 누락으로 예산을 넘길 위험'
        ],
        checklist: [
          '항공편 시간·공항 이동 시간 계산',
          '숙소 체크인·체크아웃 일정 반영',
          '예약 취소 마감·수수료 확인',
          '날짜별 이동 수단·소요 시간 확인',
          '교통 패스와 개별 티켓 비교',
          '예산 상한·환율 재계산',
          '락커·짐 보관 장소 표시',
          'eSIM·오프라인 지도 준비'
        ]
      };
    }
  },

  /* ---------- 일반 안건 ---------- */
  general: {
    label: '일반 안건 점검',
    r1: {
      friday: function (c) {
        var n = c.addr('friday', 1);
        return '오늘 안건은 ' + c.topic + '입니다. 핵심을 한 줄로 정리하고 리스크와 실행 순서까지 4인방이 같이 짚겠습니다. ' + assignRoles(c) +
          (n ? ' 먼저 ' + n + ', 어떤 점부터 봐야 합니까?' : ' 다른 멤버가 없어 제가 정리하겠습니다.');
      },
      gemini: function (c) {
        var n = c.addr('gemini', 1);
        return c.names.friday + ', 목표의 정의가 모호하지 않은지부터 봐야 합니다. 누가, 언제, 무엇을 하게 되는지로 바꿔 쓰면 범위가 좁아지고 평가 기준도 생깁니다. 기준 없는 숫자나 단정 표현은 리스크가 됩니다. ' +
          (n ? n + ', 실행 쪽에서 확인해야 할 조건을 정리해 줄 수 있습니까?' : '이 기준은 결론에 넣겠습니다.');
      },
      jarvis: function (c) {
        var n = c.addr('jarvis', 1);
        return '네. 실행·배포 기준으로 확인 항목은 세 가지입니다. ① 자료의 기준일과 출처가 명확한지, ② 전제 조건과 예외 상황이 빠지지 않았는지, ③ 누가 언제까지 무엇을 하는지 담당과 기한이 있는지입니다. ' +
          (n ? n + ', 기획 아이디어와 실제로 돌려 볼 수 있는 항목으로 바꿔 줄 수 있겠습니까?' : '이 항목은 체크리스트로 남기겠습니다.');
      },
      pickle: function (c) {
        return '가능합니다. 기획 쪽에선 목표를 이루는 구성과 대안 두 가지를 먼저 제안드리겠습니다. QA는 ① 처음 보는 사람도 첫 화면에서 목적을 이해하는지, ② 같은 순서로 두 번 실행했을 때 같은 결과가 나오는지, ③ 모바일에서 잘림이나 깨짐이 없는지, ④ 실패했을 때 원인을 찾을 단서가 남는지를 확인하겠습니다.';
      }
    },
    r2: {
      gemini: function (c) {
        return '재현성 항목에 범위 축소를 보태겠습니다. 처음부터 다 하려고 하면 품질이 떨어집니다. 이번에 꼭 해야 하는 것 하나와 다음으로 넘길 것 두 개를 나누는 게 좋겠습니다. ' + c.names.friday + ', 우선순위를 정해 주십시오.';
      },
      jarvis: function (c) {
        var p = c.prevName('jarvis', 2);
        return (p ? p + ' 말에 이어서, ' : '') + '실행 쪽에서 기준을 하나 더합니다. 우선순위를 정할 때 필수 조건과 있으면 좋은 조건을 섞지 않아야 합니다. 필수 조건에 표시를 달고, 체크가 안 되면 진행하지 않는 기준으로 두겠습니다.';
      },
      pickle: function (c) {
        return '그러면 확인 순서는 필수 조건 체크, 사용 동선 재현, 예외 상황 테스트 순으로 하겠습니다. 결과는 통과·수정으로 체크리스트에 남깁니다.';
      },
      friday: function (c) {
        return '정리합니다. 목표를 한 문장으로 좁히고, 필수 조건과 실행 체크리스트로 검증한 뒤 다음 단계로 넘기겠습니다. 이 기준으로 최종 결론 카드를 작성하겠습니다.';
      }
    },
    r3: COMMON_R3,
    conclusion: function (c) {
      return {
        summary: '목표를 한 문장으로 좁히고, 필수 조건과 재현 가능한 체크리스트를 통과한 뒤 다음 단계로 넘깁니다.',
        decisions: [
          '목표를 누가·언제·무엇을 하는지 한 문장으로 고정한다.',
          '이번에 할 것 하나와 다음으로 미룰 것 두 개를 나눈다.',
          '필수 조건이 안 되면 진행하지 않고 수정한다.'
        ],
        risks: [
          '목표가 모호해 범위가 커지는 문제',
          '출처·기준일 없는 숫자와 단정 표현',
          '예외 상황 미검증으로 재작업 발생'
        ],
        checklist: [
          '목표 한 문장 확정',
          '필수 조건과 있으면 좋은 조건 구분',
          '담당·기한 명시',
          '첫 화면 목적 이해도 확인',
          '같은 순서로 두 번 실행해 재현성 확인',
          '모바일 잘림·깨짐 확인',
          '예외 상황 하나 테스트',
          '실패 시 원인 기록·보관'
        ]
      };
    }
  }
};

/* ============================================================
 * 2. 안건 분석 · 컨텍스트 · 데모 스케줄
 * ============================================================ */

function detectCategory(topic) {
  var t = String(topic || '');
  function has(words) {
    for (var i = 0; i < words.length; i++) {
      if (t.indexOf(words[i]) !== -1) return true;
    }
    return false;
  }
  if (has(['트레일러', '영상', '자막', '컷', '《홀》', '홀 '])) return 'trailer';
  if (has(['카피', '문구', '슬로건', '홍보', '인스타', '캡션', '공지', '소개글', '게시물'])) return 'copy';
  if (has(['면접', '포트폴리오', '질문', '자소서', '이력서', '지원서'])) return 'portfolio';
  if (has(['여행', '일정', '항공', '숙소', '후쿠오카', '구루메', '일본', '비행기', 'eSIM', '지도', '환율'])) return 'travel';
  return 'general';
}

function makeCtx(topic, members) {
  var byId = {};
  var active = {};
  var names = {};
  members.forEach(function (m) {
    byId[m.id] = m;
    active[m.id] = !!m.active;
    names[m.id] = m.name;
  });
  function orderFor(round) {
    return round === 2 ? ORDER2 : (round === 3 ? ORDER3 : ORDER1);
  }
  function next(fromId, round) {
    var order = orderFor(round);
    var idx = order.indexOf(fromId);
    if (idx < 0) return null;
    for (var k = 1; k < order.length; k++) {
      var cand = order[(idx + k) % order.length];
      if (cand !== fromId && active[cand]) return names[cand];
    }
    return null;
  }
  function prev(beforeId, round) {
    var order = orderFor(round);
    var idx = order.indexOf(beforeId);
    if (idx < 0) return null;
    for (var k = 1; k < order.length; k++) {
      var cand = order[(idx - k + order.length * 3) % order.length];
      if (cand !== beforeId && active[cand]) return names[cand];
    }
    return null;
  }
  return {
    topic: topic,
    names: names,
    active: active,
    next: next,
    prev: prev,
    addr: function (fromId, round) { return next(fromId, round); },
    prevName: function (id, round) { return prev(id, round); },
    conclusion: function () { return null; }
  };
}

function buildDemo(topic, rounds, members) {
  var cat = detectCategory(topic);
  var script = SCRIPTS[cat] || SCRIPTS.general;
  var ctx = makeCtx(topic, members);
  ctx.category = cat;
  ctx.conclusion = function () { return script.conclusion(ctx); };

  var maps = { 1: script.r1, 2: script.r2, 3: script.r3 || COMMON_R3 };
  var orders = { 1: ORDER1, 2: ORDER2, 3: ORDER3 };
  var schedule = [];
  for (var r = 1; r <= rounds; r++) {
    var map = maps[r] || {};
    var order = orders[r];
    for (var i = 0; i < order.length; i++) {
      var id = order[i];
      if (!ctx.active[id]) continue;
      var fn = map[id];
      if (typeof fn !== 'function') continue;
      schedule.push({ round: r, memberId: id, text: fn(ctx) });
    }
  }
  return { category: cat, schedule: schedule, conclusion: script.conclusion(ctx), ctx: ctx, label: script.label };
}

/* ============================================================
 * 3. 단톡방 데모 응답 (@멘션 · @모두)
 * ============================================================ */

var WELCOME_TEXTS = {
  jarvis: function (m) { return '안녕하세요! 실행·배포 담당 ' + m.name + '입니다. 팀에서 정한 걸 실제로 만들고, 세팅하고, 배포까지 맡습니다.'; },
  gemini: function (m) { return '하이! 기획·비판 담당 ' + m.name + '이에요. 아이디어를 키우고 더 나은 대안과 약점을 먼저 찾아드릴게요.'; },
  friday: function (m) { return '안녕하세요! 팀장·더블체크 담당 ' + m.name + '이에요. 의견을 고르게 취합하고 숫자·기한·조건을 한 번 더 확인해서 최종 결론 카드를 정리해 드릴게요.'; },
  pickle: function (m) { return '안녕하세요! 기획·QA·기준 검증 담당 ' + m.name + '이에요. 기획 아이디어부터 실제 화면·모바일 동선, 사용자 기준까지 함께 챙길게요.'; }
};

var CHAT_TIPS = {
  trailer: {
    friday: '영상이면 「한 문장 약속」을 먼저 정하고, 러닝타임·제목 표기·음원 사용 권한 표기까지 최종본과 대조해 정리하겠습니다.',
    gemini: '트레일러는 첫 5초에 약속이 보여야 하고, 마지막 프레임 잘림과 엔딩 로고도 확인 대상이에요.',
    jarvis: '인코딩·비율(가로 16:9 / 세로 9:16)과 플랫폼 업로드 설정, 자막·엔딩 크레딧 파일이 최종 빌드에 들어갔는지 배포 전에 확인하겠습니다.',
    pickle: '오프닝 훅과 엔딩 구성 아이디어를 먼저 제안드리고, 무음 재생 이해도·모바일 세로 자막 안전 영역·첫 3초 로딩까지 실제로 재생해 확인하겠습니다.'
  },
  copy: {
    friday: '실제 있는 기능만 썼는지, 배우 수 같은 고정 수치와 \"무료\" 표현이 없는지 확인하고 최종 문구를 정리하겠습니다.',
    gemini: '최상급·단정 표현은 근거가 없으면 역효과예요. 구체적인 행동 약속으로 바꾸는 게 좋아요.',
    jarvis: '배포된 기능 기준으로 예매·결제·할인처럼 구현돼 있지 않은 기능이 문구에 섞이지 않았는지 확인하겠습니다.',
    pickle: '채널별 첫 문장 두 안을 기획 쪽에서 제안드리고, 모바일 피드 첫 두 줄에서 핵심이 보이는지 미리보기로 확인하겠습니다.'
  },
  portfolio: {
    friday: '팀 규모·본인 역할 표기와 성과 수치의 기준일·출처가 포트폴리오 안에서 서로 맞는지 확인하고 최종 결론을 정리하겠습니다.',
    gemini: '결과만 있고 판단 과정이 없으면 꼬리 질문에서 막혀요. 실패·수정 경험 하나를 꼭 넣어 주세요.',
    jarvis: '실제로 구현·배포한 내용과 수치가 포트폴리오 기재와 맞는지 실행 기록 기준으로 확인하겠습니다.',
    pickle: '답변 스토리라인을 기획 쪽에서 먼저 잡아 드리고, 30초 프로젝트 소개와 꼬리 질문 3개를 타이머로 재 보면서 답변 길이를 확인하겠습니다.'
  },
  travel: {
    friday: '항공편 시간과 체크인·체크아웃 조건, 예약 취소 마감과 결제 통화를 다시 확인해 정리하겠습니다.',
    gemini: '이동이 잦으면 첫 일정이 밀려 하루가 연쇄로 무너져요. 하루에 너무 많이 넣지 않는 게 핵심입니다.',
    jarvis: '예약 확정 내역과 결제 통화·금액, 교통 패스 발권 방식을 실행 기준으로 확인하겠습니다.',
    pickle: '하루 테마와 대체안을 기획 쪽에서 제안드리고, 환승 시간·짐 보관 장소·첫차 막차·eSIM과 오프라인 지도까지 실제 동선으로 확인하겠습니다.'
  }
};

function buildDemoChatReply(member, clean) {
  var name = member.name;
  var t = String(clean || '').trim();
  if (!t) {
    if (member.id === 'jarvis') return '네, 불렀나요? 실행·배포 담당 ' + name + '입니다. 만들 것·고칠 것·배포할 것을 말씀해 주시면 실행 쪽으로 정리할게요.';
    if (member.id === 'gemini') return '불렀어요? 기획·비판 담당 ' + name + '이에요. 아이디어를 주시면 확장안과 약점, 더 나은 대안부터 짚어 드릴게요.';
    if (member.id === 'friday') return '여기 있어요! 팀장·더블체크 담당 ' + name + '이에요. 의견 취합과 확인이 필요한 숫자·기한·조건을 말씀해 주세요. 최종 결론도 정리해 드릴게요.';
    return '네! 기획·QA·기준 검증 담당 ' + name + '이에요. 기획 아이디어와 실제 화면·동선에서 확인할 부분을 알려 주세요.';
  }
  var isGreet = /^(안녕|하이|헬로|반가|ㅎㅇ|hi|hello|hey)/i.test(t);
  if (isGreet) {
    if (member.id === 'jarvis') return '안녕하세요! 실행·배포 담당 ' + name + '입니다. 결정된 건 실제로 만들고 세팅하고 배포까지 맡겠습니다. 😊';
    if (member.id === 'gemini') return '하이! 기획·비판 담당 ' + name + '이에요. 아이디어를 주시면 확장안과 더 나은 대안부터 찾아드릴게요.';
    if (member.id === 'friday') return '안녕하세요! 팀장·더블체크 담당 ' + name + '이에요. 의견을 고르게 취합하고 한 번 더 확인해서 결론 카드로 정리할게요.';
    return '안녕하세요! 기획·QA·기준 검증 담당 ' + name + '이에요. 기획 아이디어와 실제 화면·동선 점검을 함께 챙길게요.';
  }
  var cat = detectCategory(t);
  var tip = (CHAT_TIPS[cat] && CHAT_TIPS[cat][member.id]) || '';
  var q = '“' + clip(t, 46) + '”';
  if (member.id === 'jarvis') {
    return q + ' — 확인했습니다. 실행·배포 담당 ' + name + '입니다. 구현 방법과 필요한 환경 세팅, 배포 순서부터 정리해 볼게요. ' + (tip || '결정만 해 주시면 코드·설정·배포까지 제가 맡아 진행하겠습니다.');
  }
  if (member.id === 'gemini') {
    return q + ' — 기획·비판 관점으로 짚어 볼게요. 아이디어를 어디까지 키울 수 있는지, 전제가 맞는지, 약점과 더 나은 대안은 무엇인지 순서로 봅니다. ' + (tip || '결론을 그대로 받아들이기보다 약점부터 먼저 확인하는 게 좋아요.');
  }
  if (member.id === 'friday') {
    return q + ' — 팀장으로서 의견을 모아 정리하겠습니다. 기준일·숫자·표기·예외 조건을 다시 확인하고, 중립적으로 정리해 최종 결론 카드에 담아 드릴게요. ' + (tip || '빠진 조건이 있으면 진행 전에 꼭 짚고 넘어가겠습니다.');
  }
  return q + ' — 기획·QA·기준 검증 관점으로 봅니다. 기획 아이디어와 구성을 먼저 제안드리고, 실제 사용자 화면·모바일 동선 그대로 따라가 보면서 사용자 기준에 맞는지 체크리스트로 남길게요. ' + (tip || '기획과 검증을 같이 보는 게 포인트입니다 — 아이디어가 실제 화면에서도 통하는지 확인해요.');
}

var CHAR_LINES = {
  jarvis: ['불렀어요?', '네, 실행·배포 담당!', '부르셨나요?'],
  gemini: ['불렀어요?', '하이! 뭐 볼까요?', '부르셨나요?'],
  friday: ['불렀어요?', '팀장 프라이데이 왔어요!', '확인하러 왔어요!'],
  pickle: ['불렀어요?', '기획이랑 QA 다 볼게요!', '네! 불렀어요?']
};

/* ============================================================
 * 4. 캐릭터 SVG · 가랜드
 * ============================================================ */

var CHAR_SVGS = {
  jarvis: '<svg viewBox="0 0 100 100" aria-hidden="true">' +
    '<defs><linearGradient id="gJarvis" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6BB1FF"/><stop offset="1" stop-color="#2F6FE8"/></linearGradient></defs>' +
    '<ellipse cx="50" cy="93" rx="22" ry="4.5" fill="rgba(0,0,0,.16)"/>' +
    '<ellipse cx="37" cy="88" rx="9" ry="5" fill="#1F55C4"/><ellipse cx="63" cy="88" rx="9" ry="5" fill="#1F55C4"/>' +
    '<rect x="18" y="16" width="64" height="68" rx="18" fill="url(#gJarvis)"/>' +
    '<rect x="18" y="16" width="64" height="68" rx="18" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="2.5"/>' +
    '<circle cx="38" cy="34" r="5" fill="#fff"/><circle cx="62" cy="34" r="5" fill="#fff"/>' +
    '<circle cx="39.5" cy="35" r="2.4" fill="#173A7A"/><circle cx="63.5" cy="35" r="2.4" fill="#173A7A"/>' +
    '<path d="M32 76 V46 L50 63 L68 46 V76" fill="none" stroke="#fff" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>',
  gemini: '<svg viewBox="0 0 100 100" aria-hidden="true">' +
    '<defs><linearGradient id="gGem" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7FB2FF"/><stop offset="1" stop-color="#A96BFF"/></linearGradient></defs>' +
    '<ellipse cx="50" cy="93" rx="20" ry="4.5" fill="rgba(0,0,0,.16)"/>' +
    '<ellipse cx="39" cy="88" rx="8" ry="4.6" fill="#6B5BD6"/><ellipse cx="61" cy="88" rx="8" ry="4.6" fill="#6B5BD6"/>' +
    '<path d="M50 8 C53 32 66 44 92 48 C66 52 53 64 50 82 C47 64 34 52 8 48 C34 44 47 32 50 8 Z" fill="url(#gGem)"/>' +
    '<circle cx="41" cy="43" r="5" fill="#fff"/><circle cx="59" cy="43" r="5" fill="#fff"/>' +
    '<circle cx="42" cy="44" r="2.4" fill="#3B2C7A"/><circle cx="60" cy="44" r="2.4" fill="#3B2C7A"/>' +
    '<path d="M43 56 Q50 62 57 56" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>' +
    '<path d="M82 18 l2.6 6 6 2.6 -6 2.6 -2.6 6 -2.6 -6 -6 -2.6 6 -2.6z" fill="#FFE066"/>' +
    '<path d="M16 30 l1.8 4.2 4.2 1.8 -4.2 1.8 -1.8 4.2 -1.8 -4.2 -4.2 -1.8 4.2 -1.8z" fill="#FFF2A8"/>' +
    '</svg>',
  friday: '<svg viewBox="0 0 100 100" aria-hidden="true">' +
    '<defs><linearGradient id="gFri" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFB25E"/><stop offset="1" stop-color="#FF7C5C"/></linearGradient></defs>' +
    '<ellipse cx="50" cy="93" rx="22" ry="4.5" fill="rgba(0,0,0,.16)"/>' +
    '<path d="M50 22 V12" stroke="#FF9E4F" stroke-width="4" stroke-linecap="round"/>' +
    '<circle cx="50" cy="9" r="6" fill="#FFD166"/>' +
    '<circle cx="14" cy="56" r="6" fill="#FF9A66"/><circle cx="86" cy="56" r="6" fill="#FF9A66"/>' +
    '<rect x="16" y="20" width="68" height="60" rx="24" fill="url(#gFri)"/>' +
    '<rect x="26" y="34" width="48" height="24" rx="12" fill="#FFF6E9"/>' +
    '<circle cx="40" cy="46" r="4.8" fill="#3A2A22"/><circle cx="60" cy="46" r="4.8" fill="#3A2A22"/>' +
    '<circle cx="41.5" cy="44.5" r="1.4" fill="#fff"/><circle cx="61.5" cy="44.5" r="1.4" fill="#fff"/>' +
    '<path d="M42 66 Q50 72 58 66" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>' +
    '<ellipse cx="34" cy="88" rx="8" ry="4.5" fill="#E8664A"/><ellipse cx="66" cy="88" rx="8" ry="4.5" fill="#E8664A"/>' +
    '</svg>',
  pickle: '<svg viewBox="0 0 100 100" aria-hidden="true">' +
    '<defs><linearGradient id="gPick" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7BE4FF"/><stop offset="1" stop-color="#2E9FE6"/></linearGradient></defs>' +
    '<ellipse cx="50" cy="93" rx="22" ry="4.5" fill="rgba(0,0,0,.16)"/>' +
    '<circle cx="50" cy="48" r="30" fill="none" stroke="url(#gPick)" stroke-width="15"/>' +
    '<g class="pickle-eyes"><circle cx="41" cy="45" r="5" fill="#123A55"/><circle cx="59" cy="45" r="5" fill="#123A55"/>' +
    '<circle cx="42.8" cy="43.2" r="1.7" fill="#fff"/><circle cx="60.8" cy="43.2" r="1.7" fill="#fff"/></g>' +
    '<path d="M44 58 Q50 63 56 58" fill="none" stroke="#123A55" stroke-width="2.8" stroke-linecap="round"/>' +
    '<circle cx="31.5" cy="55" r="3.6" fill="#FF9FB0" opacity=".85"/><circle cx="68.5" cy="55" r="3.6" fill="#FF9FB0" opacity=".85"/>' +
    '<ellipse cx="38" cy="86" rx="8" ry="4.6" fill="#2479B8"/><ellipse cx="62" cy="86" rx="8" ry="4.6" fill="#2479B8"/>' +
    '</svg>'
};

function buntingSvg() {
  var colors = ['#FF8A8A', '#FFD166', '#7ED6A5', '#7AB8FF', '#C39BFF', '#FFA96B'];
  var n = 22;
  var s = '<svg class="pg-bunting" viewBox="0 0 1200 60" preserveAspectRatio="none" aria-hidden="true">';
  s += '<path d="M0 10 Q300 40 600 12 T1200 10" fill="none" stroke="rgba(255,255,255,.92)" stroke-width="3"/>';
  for (var i = 0; i < n; i++) {
    var t = (i + 0.5) / n;
    var x = 30 + t * 1140;
    var y = 11 + 24 * Math.sin(Math.PI * t);
    s += '<path d="M' + (x - 11).toFixed(1) + ' ' + y.toFixed(1) + ' L' + (x + 11).toFixed(1) + ' ' + y.toFixed(1) + ' L' + x.toFixed(1) + ' ' + (y + 26).toFixed(1) + ' Z" fill="' + colors[i % colors.length] + '"/>';
  }
  s += '</svg>';
  return s;
}

/* ============================================================
 * 5. Gemini API (BYOK, 선택 모드)
 * ============================================================ */

function geminiGenerate(o) {
  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(o.model) + ':generateContent';
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': o.apiKey },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: o.system }] },
      contents: [{ role: 'user', parts: [{ text: o.user }] }],
      generationConfig: { temperature: o.temperature == null ? 0.9 : o.temperature, maxOutputTokens: o.maxOutputTokens || 1024 }
    })
  }).then(function (res) {
    if (!res.ok) {
      return res.text().then(function (t) {
        var msg = 'HTTP ' + res.status;
        try {
          var j = JSON.parse(t);
          if (j && j.error && j.error.message) msg += ' · ' + j.error.message;
        } catch (e) {
          if (t) msg += ' · ' + String(t).slice(0, 120);
        }
        throw new Error(msg);
      });
    }
    return res.json();
  }).then(function (data) {
    var cand = data && data.candidates && data.candidates[0];
    var parts = (cand && cand.content && cand.content.parts) || [];
    var text = '';
    for (var i = 0; i < parts.length; i++) {
      if (parts[i] && typeof parts[i].text === 'string') text += parts[i].text;
    }
    text = text.trim();
    if (!text) {
      var reason = (data && data.promptFeedback && data.promptFeedback.blockReason) || (cand && cand.finishReason) || '';
      throw new Error('빈 응답' + (reason ? ' (' + reason + ')' : ''));
    }
    return text;
  });
}

function buildPersonaSystem(member, members, chat) {
  var team = members.filter(function (m) { return m.active; }).map(function (m) { return m.name + '(' + m.tag + ')'; }).join(', ');
  var lines = [
    '너는 4인방 AI 팀 단톡방의 "' + member.name + '"(' + member.tag + ')이다.',
    '역할: ' + (member.prompt || ''),
    '팀원: ' + team + '.',
    '말하기 규칙:',
    '- 한국어로만, 실제 메신저 단톡방에서 말하듯 2~4문장의 말풍선 하나로 말한다.',
    chat ? '- 사용자 질문에 네 역할 관점에서 결론부터 바로 답한다. 다른 팀원을 부를 필요는 없다.' : '- 팀원 중 최소 한 명의 이름을 불러 반응·질문·반박한다.',
    '- 마크다운 기호(#, **, 목록 기호)를 쓰지 않고 자연스러운 구어체로 쓴다.',
    '- 이전 발언을 반복하지 말고, 새로운 판단·근거·검증 항목만 보탠다.',
    '- 250자 안팎으로 짧게.'
  ];
  return lines.join('\n');
}

function buildSpeechPrompt(o) {
  var lines = [];
  var roundName = o.round === 1 ? '1차 의견 개진' : (o.round === 2 ? '반박·검증' : '실행 순서 확정');
  lines.push('안건: ' + o.topic);
  lines.push('지금은 ' + o.rounds + '라운드 중 ' + o.round + '라운드(' + roundName + ')다.');
  lines.push('지금까지의 대화:');
  if (!o.transcript.length) lines.push('(아직 발언 없음)');
  for (var i = 0; i < o.transcript.length; i++) {
    lines.push(o.transcript[i].name + ': ' + o.transcript[i].text);
  }
  if (o.notes && o.notes.length) lines.push('사용자 추가 지시: ' + o.notes.join(' / '));
  lines.push('이제 "' + o.member.name + '"(' + o.member.tag + ')으로서 위 대화를 이어서 발언해라.');
  return lines.join('\n');
}

function buildConclusionPrompt(o) {
  var lines = [];
  lines.push('안건: ' + o.topic);
  lines.push('회의 발언:');
  for (var i = 0; i < o.transcript.length; i++) {
    lines.push(o.transcript[i].name + ': ' + o.transcript[i].text);
  }
  if (o.notes && o.notes.length) lines.push('사용자 추가 지시: ' + o.notes.join(' / '));
  lines.push('');
  lines.push('"' + o.author.name + '"(' + o.author.tag + ')으로서 최종 결론을 아래 형식 그대로 작성해라. 다른 말은 쓰지 마라. 각 항목은 한국어 한 줄로.');
  lines.push('결론: 한 문장 요약');
  lines.push('결정:');
  lines.push('- 주요 결정 1');
  lines.push('- 주요 결정 2');
  lines.push('- 주요 결정 3');
  lines.push('리스크:');
  lines.push('- 리스크 1');
  lines.push('- 리스크 2');
  lines.push('체크리스트:');
  lines.push('- 실행 체크 1');
  lines.push('- 실행 체크 2');
  lines.push('- 실행 체크 3');
  lines.push('- 실행 체크 4');
  return lines.join('\n');
}

function parseConclusion(text, fallback) {
  function cleanBullet(s) {
    return String(s == null ? '' : s).replace(/^\s*[-*•·]\s*/, '').replace(/\*\*/g, '').trim();
  }
  var out = { summary: '', decisions: [], risks: [], checklist: [] };
  var section = null;
  var lines = String(text || '').split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].replace(/^\s+/, '').replace(/\s+$/, '');
    if (!line) continue;
    line = line.replace(/^#{1,6}\s*/, '').replace(/^\*\*/, '').replace(/\*\*$/, '');
    var m = line.match(/^(?:결론|한\s*줄\s*결론|요약)\s*[:：]\s*(.+)$/);
    if (m) { out.summary = cleanBullet(m[1]); section = null; continue; }
    if (/^(?:주요\s*)?결정\s*[:：]?\s*$/.test(line)) { section = 'decisions'; continue; }
    if (/^리스크(?:\s*(?:및|와)\s*대응)?\s*[:：]?\s*$/.test(line)) { section = 'risks'; continue; }
    if (/^(?:실행\s*)?체\s*크\s*리\s*스\s*트\s*[:：]?\s*$/.test(line)) { section = 'checklist'; continue; }
    m = line.match(/^(주요\s*결정|결정|리스크|실행\s*체크리스트|체크리스트)\s*[:：]\s*(.+)$/);
    if (m) {
      var key = m[1].indexOf('결정') !== -1 ? 'decisions' : (m[1].indexOf('리스크') !== -1 ? 'risks' : 'checklist');
      out[key].push(cleanBullet(m[2]));
      section = key;
      continue;
    }
    if (section) { out[section].push(cleanBullet(line)); continue; }
    if (!out.summary) out.summary = cleanBullet(line);
  }
  out.decisions = out.decisions.filter(function (x) { return x && x.length > 1; });
  out.risks = out.risks.filter(function (x) { return x && x.length > 1; });
  out.checklist = out.checklist.filter(function (x) { return x && x.length > 1; });
  if (!out.summary) out.summary = fallback.summary;
  if (!out.decisions.length) out.decisions = fallback.decisions.slice();
  if (!out.risks.length) out.risks = fallback.risks.slice();
  if (!out.checklist.length) out.checklist = fallback.checklist.slice();
  return out;
}

function geminiSpeech(o) {
  return geminiGenerate({
    apiKey: o.apiKey,
    model: o.model,
    system: buildPersonaSystem(o.member, o.members, false),
    user: buildSpeechPrompt(o)
  });
}

function geminiConclusion(o) {
  return geminiGenerate({
    apiKey: o.apiKey,
    model: o.model,
    system: '너는 4인방 AI 팀 단톡방의 "' + o.author.name + '"(' + o.author.tag + ')이다. 회의를 정리해 최종 결론을 정해진 형식으로만 출력한다. 역할: ' + (o.author.prompt || ''),
    user: buildConclusionPrompt(o),
    temperature: 0.6,
    maxOutputTokens: 1200
  });
}

function buildChatPrompt(o) {
  var lines = [];
  lines.push('사용자 메시지: ' + (o.cleanText || '(멘션만 있음)'));
  var ctxLines = [];
  var msgs = o.room.messages || [];
  for (var i = Math.max(0, msgs.length - 10); i < msgs.length; i++) {
    var m = msgs[i];
    if (!m) continue;
    if (m.type === 'user') ctxLines.push('나: ' + m.text);
    else if (m.type === 'speech') ctxLines.push(m.name + ': ' + m.text);
  }
  if (ctxLines.length) {
    lines.push('최근 대화:');
    lines = lines.concat(ctxLines);
  }
  if (o.thread && o.thread.length) {
    lines.push('이번 질문에 대해 앞선 팀원들이 이미 답했습니다:');
    for (var j = 0; j < o.thread.length; j++) {
      lines.push(o.thread[j].name + ': ' + o.thread[j].text);
    }
    lines.push('앞선 팀원의 답을 읽고, 겹치지 않게 네 역할 관점만 짧게 보태서 답해라.');
  }
  lines.push('이제 "' + o.member.name + '"(' + o.member.tag + ')으로서 단톡방에서 2~3문장으로 짧게 답해라.');
  return lines.join('\n');
}

function geminiChat(o) {
  return geminiGenerate({
    apiKey: o.apiKey,
    model: o.model,
    system: buildPersonaSystem(o.member, o.members, true),
    user: buildChatPrompt(o),
    maxOutputTokens: 512
  });
}

function apiErrorText(err) {
  var m = (err && err.message) ? err.message : String(err);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return '네트워크 또는 CORS로 요청을 보내지 못했습니다';
  if (/HTTP 400|API_KEY_INVALID|API key not valid/i.test(m)) return 'API 키 또는 모델 이름을 확인해 주세요';
  if (/HTTP 403/.test(m)) return '이 키로 해당 모델을 호출할 권한이 없습니다';
  if (/HTTP 429/.test(m)) return '무료 티어 호출 한도를 넘었습니다. 잠시 뒤 다시 시도해 주세요';
  return m.slice(0, 160);
}

/* ============================================================
 * 6. 상태 · 저장
 * ============================================================ */

var state = loadState();
var rt = { running: false, paused: false, runId: 0, kind: null, typingMember: null, queuedNotes: [], resolvers: [] };
var ui = { meetingMode: false };

function loadState() {
  var raw = null;
  try { raw = localStorage.getItem(LS_KEY); } catch (e) { raw = null; }
  var s = null;
  if (raw) { try { s = JSON.parse(raw); } catch (e) { s = null; } }
  if (!s || typeof s !== 'object') s = {};

  var needRoleUpgrade = Number(s.roleVersion || 0) < ROLE_VERSION;
  var members = DEFAULT_MEMBERS.map(function (d) {
    var found = null;
    if (Array.isArray(s.members)) {
      for (var i = 0; i < s.members.length; i++) {
        if (s.members[i] && s.members[i].id === d.id) found = s.members[i];
      }
    }
    var savedTag = (found && typeof found.tag === 'string') ? found.tag : '';
    var savedPrompt = (found && typeof found.prompt === 'string') ? found.prompt : '';
    var legacy = LEGACY_MEMBER_DEFAULTS[d.id];
    if (needRoleUpgrade && legacy) {
      /* 예전 기본값 그대로(또는 비어 있음)면 새 기본 역할로 올리고, 사용자가 직접 편집한 이름·태그·프롬프트는 그대로 둔다. */
      if (!savedTag || savedTag === legacy.tag) savedTag = d.tag;
      if (!savedPrompt || savedPrompt === legacy.prompt) savedPrompt = d.prompt;
    }
    return {
      id: d.id,
      name: (found && typeof found.name === 'string' && found.name.trim()) ? found.name : d.name,
      tag: savedTag || d.tag,
      color: d.color,
      active: (found && typeof found.active === 'boolean') ? found.active : true,
      prompt: savedPrompt || d.prompt,
      desc: d.desc
    };
  });

  var st = (s.settings && typeof s.settings === 'object') ? s.settings : {};
  var settings = {
    mode: st.mode === 'gemini' ? 'gemini' : 'demo',
    apiKey: typeof st.apiKey === 'string' ? st.apiKey : '',
    model: (typeof st.model === 'string' && st.model.trim()) ? st.model.trim() : 'gemini-2.5-flash',
    rounds: [1, 2, 3].indexOf(Number(st.rounds)) !== -1 ? Number(st.rounds) : 2,
    speed: st.speed === 'fast' ? 'fast' : 'normal',
    playgroundOpen: st.playgroundOpen !== false
  };

  var rooms = Array.isArray(s.rooms) ? s.rooms.filter(function (r) { return r && typeof r === 'object' && r.id; }) : [];
  rooms.forEach(function (r) {
    if (typeof r.title !== 'string' || !r.title) r.title = '새 방';
    if (r.title === '새 회의실') r.title = '새 방';
    if (typeof r.topic !== 'string') r.topic = '';
    if (!Array.isArray(r.messages)) r.messages = [];
    if (typeof r.createdAt !== 'number') r.createdAt = Date.now();
    if (typeof r.updatedAt !== 'number') r.updatedAt = r.createdAt;
  });

  var cur = null;
  for (var i = 0; i < rooms.length; i++) { if (rooms[i].id === s.currentRoomId) cur = rooms[i].id; }
  if (!cur && rooms.length) cur = rooms[0].id;

  return { version: 2, roleVersion: ROLE_VERSION, rooms: rooms, currentRoomId: cur, members: members, settings: settings };
}

function saveState() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { /* 저장 실패는 조용히 무시 */ }
}
var saveTimer = null;
function saveSoon() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(function () { saveState(); }, 220);
}

function currentRoom() {
  for (var i = 0; i < state.rooms.length; i++) {
    if (state.rooms[i].id === state.currentRoomId) return state.rooms[i];
  }
  if (!state.rooms.length) makeRoom('새 방');
  state.currentRoomId = state.rooms[0].id;
  return state.rooms[0];
}

function makeRoom(title) {
  var room = { id: uid(), title: title || '새 방', topic: '', createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
  state.rooms.unshift(room);
  state.currentRoomId = room.id;
  return room;
}

function memberById(id) {
  for (var i = 0; i < state.members.length; i++) {
    if (state.members[i].id === id) return state.members[i];
  }
  return null;
}

function lastConclusion(room) {
  var ms = room.messages || [];
  for (var i = ms.length - 1; i >= 0; i--) {
    if (ms[i] && ms[i].type === 'conclusion') return ms[i];
  }
  return null;
}

function apiReady() {
  return state.settings.mode === 'gemini' && String(state.settings.apiKey || '').trim().length > 0;
}

/* ============================================================
 * 7. 유틸
 * ============================================================ */

function $(sel) { return document.querySelector(sel); }

function uid() {
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function clip(s, n) {
  s = String(s == null ? '' : s).trim();
  if (s.length <= n) return s;
  return s.slice(0, n - 1) + '…';
}

function oneLine(s) {
  return String(s == null ? '' : s).replace(/[\t\r\n]+/g, ' ').replace(/ {2,}/g, ' ').trim();
}

function pad2(n) { return (n < 10 ? '0' : '') + n; }

function fmtDateTime(ts) {
  var d = new Date(ts || Date.now());
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function fmtKoreanTime(ts) {
  var d = new Date(ts || Date.now());
  var h = d.getHours();
  var ampm = h < 12 ? '오전' : '오후';
  var h12 = h % 12;
  if (h12 === 0) h12 = 12;
  return ampm + ' ' + h12 + ':' + pad2(d.getMinutes());
}

var WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
function fmtDateKorean(ts) {
  var d = new Date(ts || Date.now());
  return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WEEKDAYS[d.getDay()] + '요일';
}

function initial(name) {
  var t = String(name == null ? '' : name).trim();
  return t ? t.charAt(0) : '?';
}

function hexToRgba(hex, a) {
  var h = String(hex || '').replace('#', '');
  if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
  var n = parseInt(h, 16);
  if (isNaN(n)) return 'rgba(140,150,170,' + a + ')';
  var r = (n >> 16) & 255;
  var g = (n >> 8) & 255;
  var b = n & 255;
  return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
}

function cloneJson(x) {
  return JSON.parse(JSON.stringify(x));
}

function pacing() {
  return state.settings.speed === 'fast' ? { typing: 320, gap: 260, conclude: 420 } : { typing: 900, gap: 700, conclude: 900 };
}

/* ============================================================
 * 8. DOM 요소 캐시
 * ============================================================ */

var playgroundEl, playgroundWrapEl, pgOpenEl, streamEl, streamInnerEl, composerInput, sendBtnEl, mentionBarEl, meetingBarEl, quickBarEl, composerHintEl;
var statusLineEl, avatarStackEl, memberCountEl, roomListEl, roomsDrawerEl, roomsScrimEl, settingsDrawerEl, settingsScrimEl;
var toastEl, modalScrimEl, day;

function cacheEls() {
  playgroundEl = $('#playground');
  playgroundWrapEl = $('#playgroundWrap');
  pgOpenEl = $('#pgOpen');
  streamEl = $('#stream');
  streamInnerEl = $('#streamInner');
  composerInput = $('#composerInput');
  sendBtnEl = $('#sendBtn');
  mentionBarEl = $('#mentionBar');
  meetingBarEl = $('#meetingBar');
  quickBarEl = $('#quickBar');
  composerHintEl = $('#composerHint');
  statusLineEl = $('#statusLine');
  avatarStackEl = $('#avatarStack');
  memberCountEl = $('#memberCount');
  roomListEl = $('#roomList');
  roomsDrawerEl = $('#roomsDrawer');
  roomsScrimEl = $('#roomsScrim');
  settingsDrawerEl = $('#settingsDrawer');
  settingsScrimEl = $('#settingsScrim');
  toastEl = $('#toast');
  modalScrimEl = $('#confirmScrim');
}

/* ============================================================
 * 9. 토스트 · 확인 모달
 * ============================================================ */

var toastTimer = null;
function toast(msg) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2800);
}

var confirmResolve = null;
function askConfirm(title, text, okLabel) {
  return new Promise(function (resolve) {
    confirmResolve = resolve;
    $('#confirmTitle').textContent = title;
    $('#confirmText').textContent = text;
    $('#confirmOk').textContent = okLabel || '확인';
    modalScrimEl.hidden = false;
    requestAnimationFrame(function () {
      modalScrimEl.classList.add('show');
      $('#confirmCancel').focus();
    });
  });
}
function closeConfirm(ok) {
  var r = confirmResolve;
  confirmResolve = null;
  modalScrimEl.classList.remove('show');
  setTimeout(function () { modalScrimEl.hidden = true; }, 160);
  if (r) r(!!ok);
}

/* ============================================================
 * 10. 렌더링
 * ============================================================ */

function renderAll() {
  renderHeader();
  renderStream();
  renderComposerArea();
  renderRooms();
  scrollToBottom();
}

function renderHeader() {
  var count = state.members.length + 1;
  memberCountEl.textContent = String(count);
  var ready = apiReady();
  statusLineEl.innerHTML = state.members.map(function (m) {
    var cls, txt;
    if (!m.active) { cls = 'off'; txt = '연결 전'; }
    else if (ready) { cls = 'ok'; txt = '연결됨'; }
    else { cls = 'demo'; txt = '데모'; }
    return '<span class="st st-' + cls + '">' + esc(m.name) + ' · ' + txt + '</span>';
  }).join('');
  avatarStackEl.innerHTML = state.members.map(function (m) {
    return '<span class="stack-ava' + (m.active ? '' : ' off') + '" style="background:' + hexToRgba(m.color, 0.22) + ';color:' + m.color + ';" title="' + esc(m.name) + '">' + esc(initial(m.name)) + '</span>';
  }).join('') + '<span class="stack-ava me" title="나">나</span>';
  document.title = (currentRoom().title || '새 방') + ' · AI 팀 단톡방';
}

function renderPlayground() {
  if (!playgroundEl) return;
  var charsHtml = state.members.map(function (m) {
    return '<button type="button" class="char char-' + m.id + (m.active ? '' : ' off') + '" data-member="' + m.id + '" aria-label="' + esc(m.name) + ' 부르기">' +
      '<span class="char-bubble" aria-hidden="true"></span>' +
      '<span class="char-name">' + esc(m.name) + '</span>' +
      '<span class="char-mascot">' + (CHAR_SVGS[m.id] || '') + '</span>' +
      '<span class="char-zzz" aria-hidden="true"><i>Z</i><i>z</i><i>z</i></span>' +
      '</button>';
  }).join('');
  playgroundEl.innerHTML =
    '<span class="pg-cloud c1"></span><span class="pg-cloud c2"></span><span class="pg-cloud c3"></span>' +
    buntingSvg() +
    '<div class="pg-floor"></div>' +
    '<span class="pg-block bl1"></span><span class="pg-block bl2"></span><span class="pg-block bl3"></span>' +
    '<span class="pg-block br1"></span><span class="pg-block br2"></span><span class="pg-block br3"></span>' +
    '<div class="pg-chars">' + charsHtml + '</div>' +
    '<div class="pg-hint">애들을 누르면 @로 불러요</div>' +
    '<button type="button" class="pg-toggle" id="pgToggle" aria-label="놀이터 접기" title="놀이터 접기">' +
    '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M6 14.5l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
    '</button>';
  applyPlaygroundOpen();
  updatePlaygroundTyping();
}

function applyPlaygroundOpen() {
  var open = state.settings.playgroundOpen !== false;
  if (playgroundEl) playgroundEl.hidden = !open;
  if (pgOpenEl) pgOpenEl.hidden = open;
}

function updatePlaygroundTyping() {
  if (!playgroundEl) return;
  var chars = playgroundEl.querySelectorAll('.char');
  for (var i = 0; i < chars.length; i++) {
    chars[i].classList.toggle('typing', chars[i].getAttribute('data-member') === rt.typingMember);
  }
}

function reactChar(id, text) {
  if (!playgroundEl) return;
  var el = playgroundEl.querySelector('.char[data-member="' + id + '"]');
  if (!el) return;
  el.classList.remove('react');
  void el.offsetWidth;
  el.classList.add('react');
  var bubble = el.querySelector('.char-bubble');
  if (bubble) {
    var lines = CHAR_LINES[id] || ['불렀어요?'];
    bubble.textContent = text || lines[Math.floor(Math.random() * lines.length)];
    bubble.classList.add('show');
  }
  if (el._rt1) clearTimeout(el._rt1);
  if (el._rt2) clearTimeout(el._rt2);
  el._rt1 = setTimeout(function () { el.classList.remove('react'); }, 640);
  el._rt2 = setTimeout(function () { if (bubble) bubble.classList.remove('show'); }, 1700);
}

function welcomeText(m) {
  if (WELCOME_TEXTS[m.id]) return WELCOME_TEXTS[m.id](m);
  return '안녕하세요! ' + (m.tag || 'AI 팀원') + ' 담당 ' + m.name + '입니다. @' + m.name + ' 로 불러 주세요.';
}

function welcomeHtml() {
  var room = currentRoom();
  var html = '<div class="date-pill">' + fmtDateKorean(room.createdAt) + '</div>';
  state.members.forEach(function (m) {
    if (!m.active) return;
    html += speechHtml({ memberId: m.id, name: m.name, tag: m.tag, color: m.color, text: welcomeText(m), source: 'welcome', time: room.createdAt });
  });
  html += '<div class="welcome-topics">' +
    '<div class="wt-title">빠른 안건으로 회의를 시작해 볼까요?</div>' +
    '<div class="wt-chips">' + QUICK_TOPICS.map(function (t) {
      return '<button type="button" class="wt-chip" data-action="topic" data-topic="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('') + '</div>' +
    '<div class="wt-note">안건 칩을 누르면 <b>회의 모드</b>로 입력창에 담겨요. <b>@멘션</b>으로 자유롭게 대화도 해 보세요!</div>' +
    '</div>';
  return html;
}

function speechHtml(m) {
  var color = m.color || '#6B7A89';
  var isApi = m.source === 'api';
  var label = isApi ? '연결됨' : '데모';
  var labelCls = isApi ? 'lbl' : 'lbl demo';
  return '<div class="msg ai" data-member="' + esc(m.memberId) + '">' +
    '<div class="avatar-sq" style="background:' + hexToRgba(color, 0.16) + ';color:' + color + ';border-color:' + hexToRgba(color, 0.42) + '">' + esc(initial(m.name)) + '</div>' +
    '<div class="msg-body">' +
    '<div class="msg-head"><span class="msg-name">' + esc(m.name) + '</span><span class="' + labelCls + '">' + label + '</span>' +
    (m.tag ? '<span class="msg-tag">' + esc(m.tag) + '</span>' : '') + '</div>' +
    '<div class="bubble-row"><div class="bubble ai-bubble">' + esc(m.text) + '</div><span class="msg-time">' + fmtKoreanTime(m.time) + '</span></div>' +
    '</div></div>';
}

function userMessageHtml(m) {
  return '<div class="msg me"><div class="msg-body"><div class="bubble-row">' +
    '<span class="msg-time">' + fmtKoreanTime(m.time) + '</span>' +
    '<div class="bubble me-bubble">' + esc(m.text) + '</div></div></div></div>';
}

function typingHtml(member) {
  var color = member.color || '#6B7A89';
  return '<div class="msg ai typing" data-member="' + esc(member.id) + '">' +
    '<div class="avatar-sq" style="background:' + hexToRgba(color, 0.16) + ';color:' + color + ';border-color:' + hexToRgba(color, 0.42) + '">' + esc(initial(member.name)) + '</div>' +
    '<div class="msg-body"><div class="msg-head"><span class="msg-name">' + esc(member.name) + '</span><span class="lbl demo">' + (apiReady() ? '연결됨' : '데모') + '</span>' +
    (member.tag ? '<span class="msg-tag">' + esc(member.tag) + '</span>' : '') + '</div>' +
    '<div class="bubble-row"><div class="bubble ai-bubble typing-bubble"><span class="tdots"><i></i><i></i><i></i></span></div></div></div></div>';
}

function conclusionModeText(c) {
  var meta = (c && c.meta) || {};
  var out = [];
  if (meta.rounds) out.push(meta.rounds + '라운드');
  out.push(meta.mode === 'gemini' ? ('Gemini API' + (meta.model ? ' (' + meta.model + ')' : '')) : '무료 데모 모드');
  return out.join(' · ');
}

function conclusionHtml(m) {
  var c = m.conclusion || {};
  var author = m.authorName || '프라이데이';
  var listHtml = '';
  (c.decisions || []).forEach(function (x) { listHtml += '<li>' + esc(x) + '</li>'; });
  var riskHtml = '';
  (c.risks || []).forEach(function (x) { riskHtml += '<li>' + esc(x) + '</li>'; });
  var checkHtml = '';
  (c.checklist || []).forEach(function (x) { checkHtml += '<li><span class="cb" aria-hidden="true">☐</span><span>' + esc(x) + '</span></li>'; });
  var notesHtml = '';
  if (c.notes && c.notes.length) {
    notesHtml = '<div class="cc-notes">사용자 지시 반영: ' + c.notes.map(esc).join(' / ') + '</div>';
  }
  var meta = c.meta || {};
  return '<article class="conclusion-card" id="conclusionCard" data-testid="conclusion-card">' +
    '<div class="cc-head"><span class="cc-badge">최종 결론</span><span class="cc-author">' + esc(author) + (m.authorTag ? ' · ' + esc(m.authorTag) : '') + '</span>' +
    '<span class="cc-topic">안건: ' + esc(meta.topic || '') + '</span>' +
    '<span class="cc-time">' + fmtKoreanTime(m.time) + '</span></div>' +
    '<p class="cc-summary">' + esc(c.summary || '') + '</p>' +
    '<div class="cc-grid">' +
    '<section class="cc-sec"><h4>주요 결정</h4><ul>' + listHtml + '</ul></section>' +
    '<section class="cc-sec"><h4>리스크와 대응</h4><ul>' + riskHtml + '</ul></section>' +
    '</div>' +
    '<section class="cc-sec"><h4>실행 체크리스트</h4><ul class="checklist">' + checkHtml + '</ul></section>' +
    notesHtml +
    '<div class="export-row">' +
    '<button type="button" class="btn-yellow" id="cardCopyBoardBtn" data-action="copy-board">📋 협업 보드 행 복사</button>' +
    '<button type="button" class="btn-white" id="cardCopyMdBtn" data-action="copy-md">📄 마크다운 회의록 복사</button>' +
    '<span class="cc-mode">' + esc(conclusionModeText(c)) + '</span>' +
    '</div>' +
    '</article>';
}

function messageHtml(m) {
  if (m.type === 'system') return '<div class="sys-line"><span>' + esc(m.text) + '</span></div>';
  if (m.type === 'round') return '<div class="round-divider"><span>라운드 ' + m.round + ' · ' + esc(m.label || '') + '</span></div>';
  if (m.type === 'user') return userMessageHtml(m);
  if (m.type === 'speech') return speechHtml(m);
  if (m.type === 'conclusion') return conclusionHtml(m);
  return '';
}

function renderStream() {
  var room = currentRoom();
  if (!room.messages.length && !rt.typingMember) {
    streamInnerEl.innerHTML = welcomeHtml();
    updatePlaygroundTyping();
    return;
  }
  var firstTime = room.messages.length ? room.messages[0].time : Date.now();
  var html = '<div class="date-pill">' + fmtDateKorean(firstTime) + '</div>';
  html += room.messages.map(messageHtml).join('');
  if (rt.typingMember) {
    var tm = memberById(rt.typingMember);
    if (tm) html += typingHtml(tm);
  }
  if (rt.running && rt.paused && rt.kind === 'meeting') {
    html += '<div class="paused-line"><span>⏸ 일시정지됨 — 계속을 누르면 이어서 진행합니다</span></div>';
  }
  streamInnerEl.innerHTML = html;
  updatePlaygroundTyping();
}

function scrollToBottom() {
  if (!streamEl) return;
  streamEl.scrollTop = streamEl.scrollHeight;
}

function renderMentionBar() {
  if (!mentionBarEl) return;
  var html = state.members.map(function (m) {
    return '<button type="button" class="mention-chip' + (m.active ? '' : ' off') + '" data-mention="' + m.id + '">' +
      '<span class="chip-avatar" style="background:' + hexToRgba(m.color, 0.2) + ';color:' + m.color + ';border-color:' + hexToRgba(m.color, 0.45) + '">' + esc(initial(m.name)) + '</span>' +
      '<span class="chip-name">@' + esc(m.name) + '</span>' +
      '<span class="chip-dot' + (m.active ? ' on' : '') + '"></span></button>';
  }).join('');
  html += '<button type="button" class="mention-chip all" data-mention="all">' +
    '<span class="chip-avatar all">ALL</span><span class="chip-name">@모두</span><span class="chip-dot"></span></button>';
  html += '<button type="button" class="meeting-toggle" id="meetingToggle">🎙 회의 모드</button>';
  mentionBarEl.innerHTML = html;
}

function renderComposerArea() {
  if (!mentionBarEl) return;
  var inMeeting = rt.running && rt.kind === 'meeting';
  var chatBusy = rt.running && rt.kind !== 'meeting';
  if (inMeeting) {
    mentionBarEl.hidden = true;
    quickBarEl.hidden = true;
    meetingBarEl.hidden = false;
    meetingBarEl.innerHTML = '<span class="mb-tag">🎙 회의 진행 중</span>' +
      '<button type="button" class="mb-btn" id="pauseBtn">' + (rt.paused ? '▶ 계속' : '⏸ 일시정지') + '</button>' +
      '<button type="button" class="mb-btn danger" id="stopBtn">■ 중단</button>';
  } else if (ui.meetingMode) {
    mentionBarEl.hidden = true;
    meetingBarEl.hidden = false;
    meetingBarEl.innerHTML = '<span class="mb-tag">🎙 회의 모드</span>' +
      '<span class="mb-label">라운드</span><div class="seg" id="roundsSeg" role="group" aria-label="라운드 수">' +
      [1, 2, 3].map(function (n) { return '<button type="button" data-rounds="' + n + '"' + (state.settings.rounds === n ? ' class="on"' : '') + '>' + n + '</button>'; }).join('') + '</div>' +
      '<span class="mb-label">속도</span><div class="seg" id="speedSeg" role="group" aria-label="진행 속도">' +
      '<button type="button" data-speed="fast"' + (state.settings.speed === 'fast' ? ' class="on"' : '') + '>빠름</button>' +
      '<button type="button" data-speed="normal"' + (state.settings.speed === 'normal' ? ' class="on"' : '') + '>보통</button></div>' +
      '<button type="button" class="mb-off" id="meetingOff">끄기</button>';
    quickBarEl.hidden = false;
    quickBarEl.innerHTML = QUICK_TOPICS.map(function (t) {
      return '<button type="button" class="quick-chip" data-topic="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');
  } else {
    meetingBarEl.hidden = true;
    quickBarEl.hidden = true;
    mentionBarEl.hidden = false;
    renderMentionBar();
  }
  if (inMeeting) {
    composerInput.placeholder = '회의 중 추가 지시를 입력하세요 — 다음 발언부터 반영돼요';
    composerHintEl.textContent = '보내면 다음 발언부터 4인방이 바로 반영합니다 · Enter 전송 · Shift+Enter 줄바꿈';
    sendBtnEl.classList.remove('off');
  } else if (chatBusy) {
    composerInput.placeholder = '답변을 준비하고 있어요…';
    composerHintEl.textContent = '잠시만 기다려 주세요';
    sendBtnEl.classList.add('off');
  } else if (ui.meetingMode) {
    composerInput.placeholder = '회의 안건을 입력하세요 — 예: 《홀》 북트레일러 더블체크';
    composerHintEl.textContent = '↑ 또는 Enter 를 누르면 4인방이 라운드별로 토론하고 프라이데이 결론 카드를 정리합니다';
    sendBtnEl.classList.remove('off');
  } else {
    composerInput.placeholder = '메시지를 입력하세요 — @로 친구를 부를 수 있어요';
    composerHintEl.textContent = '@자비스 · @Gemini · @프라이데이 · @피클 또는 @모두 를 붙여 보내 보세요 · Enter 전송';
    sendBtnEl.classList.remove('off');
  }
}

function lastPreviewText(room) {
  var ms = room.messages || [];
  for (var i = ms.length - 1; i >= 0; i--) {
    var m = ms[i];
    if (!m) continue;
    if (m.type === 'user') return '나: ' + m.text;
    if (m.type === 'speech') return m.name + ': ' + m.text;
    if (m.type === 'conclusion') return '최종 결론 · ' + ((m.conclusion && m.conclusion.summary) || '');
  }
  return '빈 방 — 새 대화를 시작해 보세요';
}

function renderRooms() {
  if (!roomListEl) return;
  var html = '';
  state.rooms.forEach(function (r) {
    var active = r.id === state.currentRoomId ? ' active' : '';
    html += '<div class="room-item' + active + '" role="button" tabindex="0" data-room-id="' + esc(r.id) + '">' +
      '<span class="room-thumb">' + (lastConclusion(r) ? '📋' : '💬') + '</span>' +
      '<span class="room-info"><span class="room-name">' + esc(r.title || '새 방') + '</span>' +
      '<span class="room-sub">' + esc(clip(lastPreviewText(r), 44)) + '</span></span>' +
      '<button type="button" class="room-del" aria-label="' + esc((r.title || '방') + ' 삭제') + '" title="삭제">✕</button>' +
      '</div>';
  });
  roomListEl.innerHTML = html;
  var clearBtn = $('#clearRoomBtn');
  if (clearBtn) clearBtn.disabled = !(currentRoom().messages.length > 0) && !rt.running;
}

/* ============================================================
 * 11. @멘션 처리 · 단톡방 응답
 * ============================================================ */

function parseMentions(text) {
  var t = String(text || '');
  var low = t.toLowerCase();
  var all = /@(모두|전원|all|everyone)/i.test(t);
  var matched = [];
  state.members.forEach(function (m) {
    var name = String(m.name || '').toLowerCase();
    if (name && low.indexOf('@' + name) !== -1) matched.push(m.id);
  });
  return { all: all, matched: matched };
}

function stripMentions(text) {
  var t = String(text || '');
  state.members.forEach(function (m) {
    if (!m.name) return;
    try {
      var re = new RegExp('@' + escapeRegExp(m.name) + '\\s*', 'ig');
      t = t.replace(re, '');
    } catch (e) {}
  });
  t = t.replace(/@(모두|전원|all|everyone)\s*/ig, '');
  return t.replace(/\s{2,}/g, ' ').trim();
}

function insertMentionById(id) {
  var token;
  if (id === 'all') token = '@모두 ';
  else {
    var member = memberById(id);
    if (!member) return;
    token = '@' + member.name + ' ';
  }
  var cur = composerInput.value || '';
  var t = token.trim().toLowerCase();
  if (cur.toLowerCase().indexOf(t) === -1) {
    composerInput.value = token + cur.replace(/^\s+/, '');
  }
  autosize();
  composerInput.focus();
  try {
    var len = composerInput.value.length;
    composerInput.setSelectionRange(len, len);
  } catch (e) {}
  if (id === 'all') {
    state.members.forEach(function (m) { reactChar(m.id, '불렀어요?'); });
  } else {
    reactChar(id);
  }
}

function sendChatMessage(text) {
  var room = currentRoom();
  addMessage(room, { type: 'user', text: text });
  if (!room.title || room.title === '새 방' || room.title === '새 회의실') {
    var t = stripMentions(text) || text;
    room.title = clip(t, 26);
  }
  room.updatedAt = Date.now();
  saveState();
  renderStream();
  renderRooms();
  renderHeader();
  scrollToBottom();

  var pm = parseMentions(text);
  var activeIds = state.members.filter(function (m) { return m.active; }).map(function (m) { return m.id; });
  var targets = [];
  if (pm.all) {
    targets = activeIds.slice();
  } else {
    targets = pm.matched.filter(function (id) { return activeIds.indexOf(id) !== -1; });
    if (!targets.length && pm.matched.length) {
      var offNames = pm.matched.map(function (id) { var mm = memberById(id); return mm ? mm.name : id; }).join(', ');
      addMessage(room, { type: 'system', text: offNames + ' — 지금은 연결 전 상태예요. 설정(⚙)에서 켜면 답할 수 있어요.' });
      saveState();
      renderStream();
      scrollToBottom();
      toast('부른 친구가 연결 전 상태예요. 설정에서 켤 수 있어요.');
      return;
    }
    if (!targets.length) {
      if (!activeIds.length) { toast('켜져 있는 멤버가 없어요. 설정에서 한 명 이상 켜 주세요.'); return; }
      targets = [activeIds.indexOf('friday') !== -1 ? 'friday' : activeIds[0]];
    }
  }
  targets.sort(function (a, b) { return ORDER1.indexOf(a) - ORDER1.indexOf(b); });
  targets = targets.slice(0, 4); /* @모두 포함 최대 4번까지 이어 말하기 제한 */
  runChatReplies(text, targets);
}

async function runChatReplies(rawText, targets) {
  var room = currentRoom();
  var runId = ++rt.runId;
  rt.running = true;
  rt.kind = 'chat';
  rt.paused = false;
  rt.queuedNotes = [];
  rt.typingMember = null;

  var members = state.members.map(function (m) {
    return { id: m.id, name: m.name, tag: m.tag, color: m.color, active: !!m.active, prompt: m.prompt };
  });
  var apiKey = String(state.settings.apiKey || '').trim();
  var model = String(state.settings.model || '').trim() || 'gemini-2.5-flash';
  var useApi = state.settings.mode === 'gemini' && apiKey.length > 0;
  var apiActive = useApi;
  var pace = pacing();
  var clean = stripMentions(rawText);
  var thread = []; /* 이번 메시지에 대한 앞선 멤버들의 답 — 뒤 멤버가 읽고 이어 말한다 */
  renderComposerArea();

  try {
    for (var i = 0; i < targets.length && i < 4; i++) {
      checkRun(runId);
      var member = null;
      for (var mi = 0; mi < members.length; mi++) { if (members[mi].id === targets[i]) member = members[mi]; }
      if (!member) continue;
      var text = '';
      var source = 'demo';
      showTyping(member.id);
      if (apiActive) {
        try {
          text = await geminiChat({ apiKey: apiKey, model: model, member: member, members: members, room: room, rawText: rawText, cleanText: clean, thread: thread });
          source = 'api';
        } catch (err) {
          apiActive = false;
          addMessage(room, { type: 'system', text: '⚠️ Gemini API 호출에 실패해 데모 응답으로 이어갑니다 — ' + apiErrorText(err) });
          renderStream();
        }
      }
      if (source === 'demo') {
        await nap(pace.typing, runId);
        text = buildDemoChatReply(member, clean);
        if (thread.length && targets.length > 1) {
          text = '「' + thread[thread.length - 1].name + '」 답에 이어서 — ' + text;
        }
      }
      thread.push({ name: member.name, text: text });
      checkRun(runId);
      removeTyping();
      addMessage(room, {
        type: 'speech', memberId: member.id, name: member.name, tag: member.tag, color: member.color,
        text: text, source: source, chat: true
      });
      saveState();
      renderStream();
      renderRooms();
      scrollToBottom();
      await nap(pace.gap, runId);
    }
  } catch (err) {
    removeTyping();
    if (!(err && err.name === 'AbortRun')) {
      try { console.error(err); } catch (e) {}
    }
  } finally {
    if (rt.runId === runId) {
      rt.running = false;
      rt.kind = null;
      rt.typingMember = null;
      renderComposerArea();
      renderStream();
      renderRooms();
    }
  }
}

/* ============================================================
 * 12. 회의 실행 엔진 (회의 모드)
 * ============================================================ */

function AbortRun() {
  this.name = 'AbortRun';
  this.message = 'aborted';
}
AbortRun.prototype = Object.create(Error.prototype);

function checkRun(runId) {
  if (rt.runId !== runId) throw new AbortRun();
}

function sleepStep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function waitIfPaused(runId) {
  while (rt.paused && rt.runId === runId) {
    await new Promise(function (resolve) {
      rt.resolvers.push(resolve);
      var iv = setInterval(function () {
        if (!rt.paused || rt.runId !== runId) { clearInterval(iv); resolve(); }
      }, 150);
    });
  }
  checkRun(runId);
}

async function nap(ms, runId) {
  var left = ms;
  while (left > 0) {
    checkRun(runId);
    if (rt.paused) { await waitIfPaused(runId); continue; }
    var d = Math.min(80, left);
    await sleepStep(d);
    left -= d;
  }
  checkRun(runId);
}

function setPaused(p) {
  rt.paused = !!p;
  if (!rt.paused) {
    var rs = rt.resolvers.slice();
    rt.resolvers = [];
    rs.forEach(function (r) { r(); });
  }
  renderComposerArea();
  renderStream();
}

function showTyping(memberId) {
  rt.typingMember = memberId;
  renderStream();
  scrollToBottom();
  updatePlaygroundTyping();
}

function removeTyping() {
  rt.typingMember = null;
  updatePlaygroundTyping();
}

function takeQueuedNotes() {
  if (!rt.queuedNotes.length) return [];
  var notes = rt.queuedNotes.slice();
  rt.queuedNotes = [];
  return notes;
}

function addMessage(room, msg) {
  msg.id = msg.id || uid();
  msg.time = msg.time || Date.now();
  room.messages.push(msg);
  room.updatedAt = Date.now();
  return msg;
}

function stopRunning(note) {
  var room = currentRoom();
  rt.runId++;
  rt.running = false;
  rt.kind = null;
  rt.paused = false;
  rt.typingMember = null;
  rt.queuedNotes = [];
  var rs = rt.resolvers;
  rt.resolvers = [];
  rs.forEach(function (r) { r(); });
  if (note && room && room.messages.length) {
    addMessage(room, { type: 'system', text: note });
    saveState();
  }
  renderComposerArea();
  renderStream();
  renderRooms();
  updatePlaygroundTyping();
}

function startMeeting(topic) {
  if (rt.running) return;
  topic = String(topic || '').trim();
  if (!topic) { toast('안건을 입력해 주세요.'); composerInput.focus(); return; }
  var room = currentRoom();
  if (!room.title || room.title === '새 방' || room.title === '새 회의실') room.title = clip(topic, 26);
  room.topic = topic;
  room.updatedAt = Date.now();
  saveState();
  renderRooms();
  renderHeader();
  runMeeting(topic);
}

async function runMeeting(topic) {
  var room = currentRoom();
  var runId = ++rt.runId;
  rt.running = true;
  rt.paused = false;
  rt.kind = 'meeting';
  rt.queuedNotes = [];
  rt.resolvers = [];
  rt.typingMember = null;

  var members = state.members.map(function (m) {
    return { id: m.id, name: m.name, tag: m.tag, color: m.color, active: !!m.active, prompt: m.prompt };
  });
  var rounds = Number(state.settings.rounds) || 2;
  var modePref = state.settings.mode;
  var apiKey = String(state.settings.apiKey || '').trim();
  var model = String(state.settings.model || '').trim() || 'gemini-2.5-flash';
  var useApi = modePref === 'gemini' && apiKey.length > 0;
  var pace = pacing();
  var demo = buildDemo(topic, rounds, members);
  var attendees = members.filter(function (m) { return m.active; }).map(function (m) { return { name: m.name, tag: m.tag }; });
  var notesApplied = [];
  var transcript = [];
  var apiActive = useApi;

  addMessage(room, { type: 'system', text: '회의를 시작합니다 — 안건: ' + topic + ' · ' + rounds + '라운드 · ' + (useApi ? 'Gemini API (' + model + ')' : '무료 데모 모드') });
  if (modePref === 'gemini' && !apiKey) {
    addMessage(room, { type: 'system', text: 'Gemini API 키가 비어 있어 무료 데모 모드로 진행합니다. 설정에서 키를 입력할 수 있어요.' });
  }
  saveState();
  renderHeader();
  renderComposerArea();
  renderStream();
  renderRooms();
  scrollToBottom();

  try {
    for (var r = 1; r <= rounds; r++) {
      checkRun(runId);
      await waitIfPaused(runId);
      addMessage(room, { type: 'round', round: r, label: ROUND_LABELS[r] || '' });
      renderStream();
      scrollToBottom();
      await nap(pace.gap, runId);

      var entries = demo.schedule.filter(function (s) { return s.round === r; });
      for (var i = 0; i < entries.length; i++) {
        checkRun(runId);
        await waitIfPaused(runId);
        var entry = entries[i];
        var member = null;
        for (var mi = 0; mi < members.length; mi++) { if (members[mi].id === entry.memberId) member = members[mi]; }
        if (!member) continue;

        var newNotes = takeQueuedNotes();
        if (newNotes.length) notesApplied = notesApplied.concat(newNotes);

        var text = entry.text;
        var source = 'demo';
        if (apiActive) {
          showTyping(member.id);
          try {
            text = await geminiSpeech({
              apiKey: apiKey, model: model, member: member, members: members, topic: topic,
              round: r, rounds: rounds, transcript: transcript, notes: notesApplied
            });
            source = 'api';
          } catch (err) {
            apiActive = false;
            addMessage(room, { type: 'system', text: '⚠️ Gemini API 호출에 실패해 이번 회의는 무료 데모 모드로 이어갑니다 — ' + apiErrorText(err) });
            renderStream();
          }
          removeTyping();
        } else {
          showTyping(member.id);
          await nap(pace.typing, runId);
          removeTyping();
        }
        checkRun(runId);
        if (newNotes.length) {
          text = '지시 확인했습니다 — “' + newNotes.join('” / “') + '”. 이 기준으로 이어서 보겠습니다.\n\n' + text;
        }
        addMessage(room, {
          type: 'speech', memberId: member.id, name: member.name, tag: member.tag, color: member.color,
          text: text, round: r, source: source
        });
        transcript.push({ name: member.name, text: text });
        saveState();
        renderStream();
        scrollToBottom();
        await nap(pace.gap, runId);
      }
    }

    /* 최종 결론 */
    checkRun(runId);
    await waitIfPaused(runId);
    var pendingNotes = takeQueuedNotes();
    if (pendingNotes.length) notesApplied = notesApplied.concat(pendingNotes);

    var activeMembers = members.filter(function (m) { return m.active; });
    var friday = null;
    for (var ji = 0; ji < members.length; ji++) { if (members[ji].id === 'friday') friday = members[ji]; }
    var author = (friday && friday.active) ? friday : activeMembers[0];
    if (!author) author = friday || members[0];

    var conclusionData = null;
    if (apiActive) {
      showTyping(author.id);
      try {
        var raw = await geminiConclusion({
          apiKey: apiKey, model: model, author: author, members: members, topic: topic,
          transcript: transcript, notes: notesApplied
        });
        conclusionData = parseConclusion(raw, demo.conclusion);
      } catch (err) {
        apiActive = false;
        addMessage(room, { type: 'system', text: '⚠️ Gemini API 결론 호출에 실패해 기본 결론으로 마무리합니다 — ' + apiErrorText(err) });
        renderStream();
      }
      removeTyping();
    } else {
      showTyping(author.id);
      await nap(pace.conclude, runId);
      removeTyping();
    }
    checkRun(runId);
    if (!conclusionData) conclusionData = cloneJson(demo.conclusion);

    if (notesApplied.length) {
      conclusionData.notes = notesApplied.slice();
      conclusionData.decisions = (conclusionData.decisions || []).concat(notesApplied.map(function (n) { return '사용자 지시 반영: ' + n; }));
    }
    conclusionData.meta = {
      topic: topic,
      category: demo.category,
      rounds: rounds,
      mode: apiActive ? 'gemini' : 'demo',
      model: apiActive ? model : '',
      attendees: attendees,
      speed: state.settings.speed
    };

    addMessage(room, {
      type: 'conclusion', authorId: author.id, authorName: author.name, authorTag: author.tag,
      conclusion: conclusionData
    });
    ui.meetingMode = false;
    saveState();
    renderAll();
    scrollToBottom();
    toast('회의가 끝났어요! 결론 카드에서 협업 보드 행을 복사해 보세요.');
  } catch (err) {
    removeTyping();
    if (!(err && err.name === 'AbortRun')) {
      try { console.error(err); } catch (e) {}
      addMessage(room, { type: 'system', text: '회의가 오류로 멈췄습니다 — ' + (err && err.message ? err.message : String(err)) });
      saveState();
      renderStream();
    }
  } finally {
    if (rt.runId === runId) {
      rt.running = false;
      rt.paused = false;
      rt.kind = null;
      rt.typingMember = null;
      renderHeader();
      renderComposerArea();
      renderStream();
      renderRooms();
      scrollToBottom();
      updatePlaygroundTyping();
    }
  }
}

function sendUserNote(text) {
  var room = currentRoom();
  addMessage(room, { type: 'user', text: text });
  rt.queuedNotes.push(text);
  saveState();
  renderStream();
  scrollToBottom();
}

function primaryAction() {
  var text = composerInput.value.trim();
  if (rt.running) {
    if (rt.kind === 'meeting') {
      if (!text) return;
      sendUserNote(text);
      composerInput.value = '';
      autosize();
    } else {
      toast('답변을 쓰고 있어요. 잠깐만 기다려 주세요!');
    }
    return;
  }
  if (!text) { composerInput.focus(); return; }
  composerInput.value = '';
  autosize();
  if (ui.meetingMode) {
    startMeeting(stripMentions(text) || text);
    return;
  }
  sendChatMessage(text);
}

function autosize() {
  if (!composerInput) return;
  composerInput.style.height = 'auto';
  var h = Math.min(composerInput.scrollHeight, 140);
  composerInput.style.height = h + 'px';
}

/* ============================================================
 * 13. 방 관리
 * ============================================================ */

function newRoom() {
  var cur = currentRoom();
  if (cur && !cur.messages.length && (cur.title === '새 방' || cur.title === '새 회의실')) {
    closeRooms();
    composerInput.focus();
    toast('이미 새 방이 열려 있어요. 메시지를 입력해 보세요.');
    return;
  }
  if (rt.running) stopRunning('다른 방으로 이동해 회의가 멈췄습니다.');
  makeRoom('새 방');
  ui.meetingMode = false;
  saveState();
  closeRooms();
  renderAll();
  composerInput.focus();
}

function switchRoom(id) {
  if (id === state.currentRoomId) { closeRooms(); return; }
  if (rt.running) stopRunning('다른 방으로 이동해 회의가 멈췄습니다.');
  state.currentRoomId = id;
  ui.meetingMode = false;
  saveState();
  closeRooms();
  renderAll();
}

function deleteRoom(id) {
  var room = null;
  for (var i = 0; i < state.rooms.length; i++) { if (state.rooms[i].id === id) room = state.rooms[i]; }
  if (!room) return;
  askConfirm('방을 삭제할까요?', '"' + (room.title || '새 방') + '" 방과 대화 기록이 지워집니다. 되돌릴 수 없습니다.', '삭제').then(function (ok) {
    if (!ok) return;
    if (rt.running && state.currentRoomId === id) stopRunning(null);
    state.rooms = state.rooms.filter(function (r) { return r.id !== id; });
    if (state.currentRoomId === id) state.currentRoomId = state.rooms.length ? state.rooms[0].id : null;
    if (!state.rooms.length) makeRoom('새 방');
    if (!state.currentRoomId) state.currentRoomId = state.rooms[0].id;
    ui.meetingMode = false;
    saveState();
    renderAll();
    toast('방을 삭제했습니다.');
  });
}

function resetRoom() {
  var room = currentRoom();
  if (!room.messages.length && !rt.running) return;
  askConfirm('이 방 대화를 지울까요?', '"' + (room.title || '새 방') + '" 방의 대화와 결론이 모두 지워집니다. 방 자체는 남습니다.', '지우기').then(function (ok) {
    if (!ok) return;
    if (rt.running) stopRunning(null);
    room.messages = [];
    room.topic = '';
    room.title = '새 방';
    room.updatedAt = Date.now();
    ui.meetingMode = false;
    saveState();
    renderAll();
    toast('대화를 지웠습니다.');
  });
}

/* ============================================================
 * 14. 내보내기 (TSV · 마크다운 · JSON 백업)
 * ============================================================ */

function buildBoardRow(room) {
  var concl = lastConclusion(room);
  if (!concl) return null;
  var c = concl.conclusion || {};
  var meta = c.meta || {};
  var topic = oneLine(meta.topic || room.topic || room.title || '');
  var sender = oneLine(concl.authorName || '프라이데이');
  var dt = fmtDateTime(concl.time);
  var summary = oneLine(c.summary || '');
  var content = '[AI 워룸 회의] ' + topic + ' — ' + summary;
  var status = '완료';
  var link = '';
  var memoParts = ['4인방 회의'];
  if (meta.rounds) memoParts.push(meta.rounds + '라운드');
  memoParts.push(meta.mode === 'gemini' ? ('Gemini API' + (meta.model ? ' ' + meta.model : '')) : '무료 데모 모드');
  if (c.decisions && c.decisions.length) memoParts.push('결정: ' + oneLine(c.decisions[0]));
  if (c.notes && c.notes.length) memoParts.push('지시 반영 ' + c.notes.length + '건');
  var memo = memoParts.join(' · ');
  var cells = [dt, sender, content, status, link, memo];
  return cells.map(function (x) { return oneLine(x); }).join('\t');
}

function buildMarkdown(room) {
  var concl = lastConclusion(room);
  var lines = [];
  var topic = (concl && concl.conclusion && concl.conclusion.meta && concl.conclusion.meta.topic) || room.topic || room.title || '회의';
  lines.push('# ' + topic + ' — AI 워룸 회의록');
  lines.push('');
  lines.push('- 일시: ' + fmtDateTime(concl ? concl.time : Date.now()));
  lines.push('- 안건: ' + topic);
  if (concl) {
    var meta = concl.conclusion.meta || {};
    if (meta.attendees && meta.attendees.length) {
      lines.push('- 참석: ' + meta.attendees.map(function (a) { return a.name + '(' + a.tag + ')'; }).join(' · '));
    }
    lines.push('- 진행: ' + (meta.rounds || '-') + '라운드 · ' + (meta.mode === 'gemini' ? ('Gemini API (' + (meta.model || '') + ')') : '무료 데모 모드'));
  }
  lines.push('');
  lines.push('---');
  lines.push('');
  room.messages.forEach(function (m) {
    if (m.type === 'round') {
      lines.push('## 라운드 ' + m.round + ' · ' + (m.label || ''));
      lines.push('');
    } else if (m.type === 'speech') {
      lines.push('### ' + m.name + ' · ' + (m.tag || ''));
      lines.push('');
      lines.push(m.text);
      lines.push('');
    } else if (m.type === 'user') {
      lines.push('> 나: ' + m.text);
      lines.push('');
    }
  });
  if (concl) {
    var c = concl.conclusion || {};
    lines.push('## 최종 결론 — ' + (concl.authorName || '') + (concl.authorTag ? ' (' + concl.authorTag + ')' : ''));
    lines.push('');
    lines.push('**한 줄 결론:** ' + (c.summary || ''));
    lines.push('');
    if (c.decisions && c.decisions.length) {
      lines.push('### 주요 결정');
      lines.push('');
      c.decisions.forEach(function (d, i) { lines.push((i + 1) + '. ' + d); });
      lines.push('');
    }
    if (c.risks && c.risks.length) {
      lines.push('### 리스크와 대응');
      lines.push('');
      c.risks.forEach(function (d) { lines.push('- ' + d); });
      lines.push('');
    }
    if (c.checklist && c.checklist.length) {
      lines.push('### 실행 체크리스트');
      lines.push('');
      c.checklist.forEach(function (d) { lines.push('- [ ] ' + d); });
      lines.push('');
    }
    if (c.notes && c.notes.length) {
      lines.push('### 사용자 지시 반영');
      lines.push('');
      c.notes.forEach(function (n) { lines.push('- ' + n); });
      lines.push('');
    }
  }
  return lines.join('\n');
}

async function copyText(text, okMsg) {
  var ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch (e) { ok = false; }
  if (!ok) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch (e2) { ok = false; }
  }
  window.__lastCopied = { at: Date.now(), ok: ok, text: text };
  toast(ok ? okMsg : '복사에 실패했어요. 브라우저 클립보드 권한을 확인해 주세요.');
  return ok;
}

function copyBoardRow() {
  var row = buildBoardRow(currentRoom());
  if (!row) { toast('아직 완성된 회의 결론이 없습니다. 🎙 회의 모드를 켜고 회의를 끝내 주세요.'); return Promise.resolve(false); }
  return copyText(row, '협업 보드 행을 복사했어요 — Google 시트에 붙여넣기(Ctrl+V)하면 6개 열에 한 줄로 들어갑니다.');
}

function copyMarkdown() {
  var room = currentRoom();
  if (!room.messages.length) { toast('내보낼 회의록이 없습니다.'); return Promise.resolve(false); }
  return copyText(buildMarkdown(room), '마크다운 회의록을 복사했어요.');
}

function buildBackup() {
  return {
    app: 'ai-war-room',
    version: 2,
    exportedAt: new Date().toISOString(),
    rooms: state.rooms,
    members: state.members.map(function (m) {
      return { id: m.id, name: m.name, tag: m.tag, active: m.active, prompt: m.prompt };
    }),
    settings: {
      mode: state.settings.mode,
      model: state.settings.model,
      rounds: state.settings.rounds,
      speed: state.settings.speed,
      playgroundOpen: state.settings.playgroundOpen !== false
    }
  };
}

function downloadJson(obj, filename) {
  var blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
}

function backupNow() {
  var now = new Date();
  var name = 'ai-war-room-backup-' + now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate()) + '-' + pad2(now.getHours()) + pad2(now.getMinutes()) + '.json';
  downloadJson(buildBackup(), name);
  toast('JSON 백업을 내려받았어요 (API 키는 포함되지 않습니다).');
}

function handleImportFile(file) {
  var reader = new FileReader();
  reader.onload = function () {
    var obj = null;
    try { obj = JSON.parse(String(reader.result || '')); } catch (e) { toast('JSON 파일을 읽지 못했어요.'); return; }
    if (!obj || obj.app !== 'ai-war-room' || !Array.isArray(obj.rooms)) { toast('이 앱의 백업 파일이 아닙니다.'); return; }
    askConfirm('백업을 복원할까요?', '백업 파일의 방 ' + obj.rooms.length + '개로 현재 목록을 덮어씁니다. API 키는 그대로 유지됩니다.', '복원').then(function (ok) {
      if (!ok) return;
      if (rt.running) stopRunning(null);
      var rooms = obj.rooms.filter(function (r) { return r && typeof r === 'object'; }).map(function (r) {
        return {
          id: (typeof r.id === 'string' && r.id) ? r.id : uid(),
          title: (typeof r.title === 'string' && r.title) ? r.title : '새 방',
          topic: typeof r.topic === 'string' ? r.topic : '',
          createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
          updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
          messages: Array.isArray(r.messages) ? r.messages : []
        };
      });
      var seen = {};
      rooms.forEach(function (r) { if (seen[r.id]) r.id = uid(); seen[r.id] = true; });
      state.rooms = rooms;
      state.currentRoomId = rooms.length ? rooms[0].id : null;
      if (Array.isArray(obj.members)) {
        obj.members.forEach(function (im) {
          if (!im || !im.id) return;
          for (var i = 0; i < state.members.length; i++) {
            if (state.members[i].id === im.id) {
              if (typeof im.name === 'string' && im.name.trim()) state.members[i].name = im.name.trim();
              if (typeof im.tag === 'string') state.members[i].tag = im.tag;
              if (typeof im.prompt === 'string') state.members[i].prompt = im.prompt;
              if (typeof im.active === 'boolean') state.members[i].active = im.active;
            }
          }
        });
      }
      if (obj.settings && typeof obj.settings === 'object') {
        if (obj.settings.mode === 'demo' || obj.settings.mode === 'gemini') state.settings.mode = obj.settings.mode;
        if (typeof obj.settings.model === 'string' && obj.settings.model.trim()) state.settings.model = obj.settings.model.trim();
        if ([1, 2, 3].indexOf(Number(obj.settings.rounds)) !== -1) state.settings.rounds = Number(obj.settings.rounds);
        if (obj.settings.speed === 'fast' || obj.settings.speed === 'normal') state.settings.speed = obj.settings.speed;
        if (typeof obj.settings.playgroundOpen === 'boolean') state.settings.playgroundOpen = obj.settings.playgroundOpen;
      }
      if (!state.rooms.length) makeRoom('새 방');
      if (!state.currentRoomId) state.currentRoomId = state.rooms[0].id;
      ui.meetingMode = false;
      saveState();
      renderPlayground();
      renderAll();
      toast('백업을 복원했어요 — 방 ' + state.rooms.length + '개');
    });
  };
  reader.readAsText(file, 'utf-8');
}

/* ============================================================
 * 15. 드로어(방 목록 · 설정)
 * ============================================================ */

function openRooms() {
  renderRooms();
  roomsDrawerEl.classList.add('open');
  roomsDrawerEl.setAttribute('aria-hidden', 'false');
  roomsScrimEl.classList.add('show');
}
function closeRooms() {
  roomsDrawerEl.classList.remove('open');
  roomsDrawerEl.setAttribute('aria-hidden', 'true');
  roomsScrimEl.classList.remove('show');
}
function openSettings() {
  renderSettings();
  settingsDrawerEl.classList.add('open');
  settingsDrawerEl.setAttribute('aria-hidden', 'false');
  settingsScrimEl.classList.add('show');
}
function closeSettings() {
  settingsDrawerEl.classList.remove('open');
  settingsDrawerEl.setAttribute('aria-hidden', 'true');
  settingsScrimEl.classList.remove('show');
}

function renderMemberEditor() {
  var wrap = $('#memberEditor');
  var html = '';
  state.members.forEach(function (m) {
    html += '<div class="m-card' + (m.active ? '' : ' inactive') + '" data-id="' + m.id + '">' +
      '<div class="m-top">' +
      '<span class="m-dot" style="background:' + m.color + '"></span>' +
      '<input type="text" class="m-name" value="' + esc(m.name) + '" maxlength="20" aria-label="' + esc(m.name) + ' 이름">' +
      '<label class="switch" title="활성화"><input type="checkbox" class="m-active"' + (m.active ? ' checked' : '') + ' aria-label="' + esc(m.name) + ' 활성화"><span class="sl"></span></label>' +
      '</div>' +
      '<input type="text" class="m-tag" value="' + esc(m.tag) + '" maxlength="24" aria-label="' + esc(m.name) + ' 역할 태그">' +
      '<textarea class="m-prompt" rows="2" aria-label="' + esc(m.name) + ' 역할 프롬프트">' + esc(m.prompt) + '</textarea>' +
      '</div>';
  });
  wrap.innerHTML = html;
}

function renderSettings() {
  var s = state.settings;
  var modeBtns = document.querySelectorAll('#modeSeg button');
  for (var i = 0; i < modeBtns.length; i++) {
    modeBtns[i].classList.toggle('on', modeBtns[i].getAttribute('data-mode') === s.mode);
  }
  $('#modeDesc').textContent = s.mode === 'gemini'
    ? '내 Gemini API 키로 네 명의 페르소나를 실제로 호출합니다. Google AI Studio 무료 티어로 쓸 수 있고, 키가 없거나 호출이 실패하면 무료 데모 모드로 자동 전환합니다.'
    : '키 없이 브라우저에서 바로 도는 기본 모드입니다. 안건의 주제를 분석해 4인방이 역할에 맞게 답하고, 회의 모드에서는 서로 이름을 부르며 토론합니다. 100% 무료.';
  $('#geminiPanel').hidden = s.mode !== 'gemini';
  var keyInput = $('#apiKeyInput');
  keyInput.value = s.apiKey || '';
  keyInput.type = 'password';
  $('#apiKeyToggle').textContent = '보기';
  $('#modelInput').value = s.model || 'gemini-2.5-flash';
  renderMemberEditor();
}

function refreshMemberUI(id) {
  renderHeader();
  if (!mentionBarEl.hidden) renderMentionBar();
  if (!currentRoom().messages.length) renderStream();
  var m = memberById(id);
  var ch = playgroundEl ? playgroundEl.querySelector('.char[data-member="' + id + '"]') : null;
  if (ch && m) {
    ch.classList.toggle('off', !m.active);
    var pill = ch.querySelector('.char-name');
    if (pill) pill.textContent = m.name || '';
  }
}

/* ============================================================
 * 16. 이벤트 연결
 * ============================================================ */

function bindEvents() {
  /* 드로어 */
  $('#roomsBtn').addEventListener('click', openRooms);
  $('#roomsClose').addEventListener('click', closeRooms);
  roomsScrimEl.addEventListener('click', closeRooms);
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#settingsClose').addEventListener('click', closeSettings);
  settingsScrimEl.addEventListener('click', closeSettings);

  /* 방 관리 */
  $('#newRoomBtn').addEventListener('click', newRoom);
  $('#clearRoomBtn').addEventListener('click', resetRoom);
  roomListEl.addEventListener('click', function (e) {
    var del = e.target.closest ? e.target.closest('.room-del') : null;
    if (del) {
      e.stopPropagation();
      var item = del.closest('.room-item');
      if (item) deleteRoom(item.getAttribute('data-room-id'));
      return;
    }
    var it = e.target.closest ? e.target.closest('.room-item') : null;
    if (it) switchRoom(it.getAttribute('data-room-id'));
  });
  roomListEl.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var it = e.target.closest ? e.target.closest('.room-item') : null;
    if (it && e.target === it) {
      e.preventDefault();
      switchRoom(it.getAttribute('data-room-id'));
    }
  });

  /* 내보내기 */
  $('#copyBoardBtn').addEventListener('click', function () { copyBoardRow(); });
  $('#copyMdBtn').addEventListener('click', function () { copyMarkdown(); });
  $('#backupBtn').addEventListener('click', backupNow);
  $('#restoreBtn').addEventListener('click', function () { $('#importFile').click(); });
  $('#importFile').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (f) handleImportFile(f);
    e.target.value = '';
  });

  /* 놀이터 */
  playgroundEl.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('#pgToggle')) {
      state.settings.playgroundOpen = false;
      saveState();
      applyPlaygroundOpen();
      return;
    }
    var ch = e.target.closest ? e.target.closest('.char') : null;
    if (ch) insertMentionById(ch.getAttribute('data-member'));
  });
  pgOpenEl.addEventListener('click', function () {
    state.settings.playgroundOpen = true;
    saveState();
    applyPlaygroundOpen();
  });

  /* 멘션 바 · 회의 바 · 퀵칩 */
  mentionBarEl.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (!b) return;
    if (b.id === 'meetingToggle') {
      ui.meetingMode = true;
      renderComposerArea();
      composerInput.focus();
      return;
    }
    if (b.hasAttribute('data-mention')) insertMentionById(b.getAttribute('data-mention'));
  });
  meetingBarEl.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (!b) return;
    if (b.id === 'pauseBtn') {
      if (rt.running && rt.kind === 'meeting') setPaused(!rt.paused);
      return;
    }
    if (b.id === 'stopBtn') {
      if (rt.running) { stopRunning('회의가 중단되었습니다.'); toast('회의를 멈췄어요.'); }
      return;
    }
    if (b.id === 'meetingOff') {
      ui.meetingMode = false;
      renderComposerArea();
      composerInput.focus();
      return;
    }
    if (b.hasAttribute('data-rounds')) {
      if (!rt.running) {
        state.settings.rounds = Number(b.getAttribute('data-rounds')) || 2;
        saveState();
        renderComposerArea();
      }
      return;
    }
    if (b.hasAttribute('data-speed')) {
      if (!rt.running) {
        state.settings.speed = b.getAttribute('data-speed') === 'fast' ? 'fast' : 'normal';
        saveState();
        renderComposerArea();
      }
      return;
    }
  });
  quickBarEl.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.quick-chip') : null;
    if (!b) return;
    composerInput.value = b.getAttribute('data-topic') || '';
    autosize();
    composerInput.focus();
  });

  /* 스트림 내부 버튼 (복사 · 빠른 안건) */
  streamInnerEl.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!t) return;
    var act = t.getAttribute('data-action');
    if (act === 'copy-board') copyBoardRow();
    else if (act === 'copy-md') copyMarkdown();
    else if (act === 'topic') {
      ui.meetingMode = true;
      composerInput.value = t.getAttribute('data-topic') || '';
      autosize();
      renderComposerArea();
      composerInput.focus();
      toast('회의 모드로 바뀌었어요 — ↑ 버튼을 누르면 회의가 시작돼요!');
    }
  });

  /* 컴포저 */
  sendBtnEl.addEventListener('click', primaryAction);
  composerInput.addEventListener('input', autosize);
  composerInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      primaryAction();
    }
  });

  /* 설정: 실행 모드 */
  $('#modeSeg').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button[data-mode]') : null;
    if (!b) return;
    state.settings.mode = b.getAttribute('data-mode') === 'gemini' ? 'gemini' : 'demo';
    saveState();
    renderSettings();
    renderHeader();
  });
  $('#apiKeyInput').addEventListener('input', function (e) {
    state.settings.apiKey = e.target.value;
    saveSoon();
    renderHeader();
  });
  $('#apiKeyToggle').addEventListener('click', function () {
    var inp = $('#apiKeyInput');
    var t = $('#apiKeyToggle');
    if (inp.type === 'password') { inp.type = 'text'; t.textContent = '숨기기'; }
    else { inp.type = 'password'; t.textContent = '보기'; }
  });
  $('#apiKeyClear').addEventListener('click', function () {
    state.settings.apiKey = '';
    saveState();
    renderSettings();
    renderHeader();
    toast('API 키를 지웠습니다.');
  });
  $('#modelInput').addEventListener('input', function (e) {
    state.settings.model = e.target.value;
    saveSoon();
    renderHeader();
  });

  /* 설정: 캐릭터·멤버 편집 */
  var me = $('#memberEditor');
  me.addEventListener('input', function (e) {
    var card = e.target.closest ? e.target.closest('.m-card') : null;
    if (!card) return;
    var id = card.getAttribute('data-id');
    var m = memberById(id);
    if (!m) return;
    if (e.target.classList.contains('m-name')) {
      m.name = e.target.value;
      refreshMemberUI(id);
      saveSoon();
    } else if (e.target.classList.contains('m-tag')) {
      m.tag = e.target.value;
      refreshMemberUI(id);
      saveSoon();
    } else if (e.target.classList.contains('m-prompt')) {
      m.prompt = e.target.value;
      saveSoon();
    }
  });
  me.addEventListener('change', function (e) {
    if (!e.target.classList.contains('m-active')) return;
    var card = e.target.closest ? e.target.closest('.m-card') : null;
    if (!card) return;
    var id = card.getAttribute('data-id');
    var m = memberById(id);
    if (!m) return;
    m.active = !!e.target.checked;
    card.classList.toggle('inactive', !m.active);
    saveState();
    refreshMemberUI(id);
    if (rt.typingMember === id && !m.active) removeTyping();
  });
  me.addEventListener('focusout', function (e) {
    if (!e.target.classList || !e.target.classList.contains('m-name')) return;
    if (!e.target.value.trim()) {
      var card = e.target.closest('.m-card');
      var m = card ? memberById(card.getAttribute('data-id')) : null;
      var d = null;
      for (var i = 0; i < DEFAULT_MEMBERS.length; i++) { if (m && DEFAULT_MEMBERS[i].id === m.id) d = DEFAULT_MEMBERS[i]; }
      if (m && d) {
        m.name = d.name;
        e.target.value = d.name;
        refreshMemberUI(m.id);
        saveState();
      }
    }
  });

  $('#resetSettingsBtn').addEventListener('click', function () {
    askConfirm('기본값으로 되돌릴까요?', '멤버 이름·역할·프롬프트와 실행 모드가 처음 값으로 돌아갑니다. 저장된 API 키와 방 기록은 그대로 남습니다.', '되돌리기').then(function (ok) {
      if (!ok) return;
      state.members = DEFAULT_MEMBERS.map(function (d) {
        return { id: d.id, name: d.name, tag: d.tag, color: d.color, active: true, prompt: d.prompt, desc: d.desc };
      });
      state.settings.mode = 'demo';
      state.settings.model = 'gemini-2.5-flash';
      state.settings.rounds = 2;
      state.settings.speed = 'normal';
      state.settings.playgroundOpen = true;
      saveState();
      renderSettings();
      renderPlayground();
      renderAll();
      toast('설정을 기본값으로 되돌렸습니다.');
    });
  });

  /* 확인 모달 */
  $('#confirmOk').addEventListener('click', function () { closeConfirm(true); });
  $('#confirmCancel').addEventListener('click', function () { closeConfirm(false); });
  modalScrimEl.addEventListener('click', function (e) {
    if (e.target === modalScrimEl) closeConfirm(false);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (!modalScrimEl.hidden) { closeConfirm(false); return; }
      if (settingsDrawerEl.classList.contains('open')) { closeSettings(); return; }
      if (roomsDrawerEl.classList.contains('open')) { closeRooms(); return; }
    }
  });
}

/* ============================================================
 * 17. 초기화
 * ============================================================ */

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:') return;
  window.addEventListener('load', function () {
    try {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    } catch (e) {}
  });
}

function init() {
  cacheEls();
  if (!state.rooms.length) makeRoom('새 방');
  currentRoom();
  saveState();

  bindEvents();
  renderPlayground();
  renderAll();
  registerSW();

  window.__aiWarRoom = {
    version: APP_VERSION,
    state: state,
    rt: rt,
    ui: ui,
    startMeeting: startMeeting,
    sendChatMessage: sendChatMessage,
    buildDemoChatReply: buildDemoChatReply,
    buildDemo: buildDemo,
    detectCategory: detectCategory,
    parseMentions: parseMentions,
    stripMentions: stripMentions,
    parseConclusion: parseConclusion,
    buildBoardRow: buildBoardRow,
    buildMarkdown: buildMarkdown,
    buildBackup: buildBackup,
    copyBoardRow: copyBoardRow,
    copyMarkdown: copyMarkdown,
    resetRoom: resetRoom,
    stopRunning: stopRunning,
    insertMentionById: insertMentionById,
    reactChar: reactChar
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
