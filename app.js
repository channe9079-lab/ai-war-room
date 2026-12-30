'use strict';

/* ============================================================
 * AI 팀 단톡방 — 카카오톡 UX · 결과물 방 · AI 회의실 버전 (v6 · 이름 호출 대상 자동 인식 v6.7 · 1:1 방 기록 연동·첨부 걸어 보내기 v6.8 · 기본 호출 팀장 자비스 단독 v6.9 · AI 주제 방 행 라우팅·파일 카드 v7.0 · 설정에 현재 버전 표시 v7.1 · 서버 room·question_id 우선 라우팅·깨진 파일명 표시 v7.2 · Supabase Realtime 웹소켓 실시간 연결 + 폴링 안전망 v7.3)
 *  - 방 3종: 📋 결과물(id results, 기본 시작 방) / 💬 AI 회의실(id shared) / ＋ 새 단톡방(주제 방)
 *    · 결과물 : 병찬 님이 결과물 방에서 보낸 지시(+그 직접 답) · 서버 공용 기록에서 결과 태그/완료 보고를
 *      만족하는 최종 결과만 · 회의실에서 '결과물로 보내기'로 이 브라우저에 찍어 둔 핀(pin)
 *    · AI 회의실 : 서버 공용 기록(/api/messages) 전체 — AI 4인방이 이야기·QA·진행 상황을 주고받는 방
 *      (주제 방에서 생긴 서버 행 seq는 topicRowSeqs 로 걸러 섞이지 않음 · 방 비우기는 로컬 clearedBeforeSeq)
 *    · 주제 방 : 이 브라우저(localStorage)에 방마다 대화를 저장, AI 호출 때 방 주제를 함께 전달(2af7a10 유지)
 *  - 작성자 판별: 서버 행은 sender뿐 아니라 name(이름)까지 보고 말풍선을 정한다(병찬=노랑 / 멤버=흰색).
 *  - 데스크톱은 채팅 목록 + 대화 창 두 창, 모바일은 목록 ↔ 대화방 슬라이드(‹ 뒤로).
 *  - 말풍선은 같은 보낸 사람·같은 분이면 묶어 꼬리·시각을 첫/마지막에만 표시합니다.
 *  - 접속 표시는 실제 응답 중이거나 최근 10분 안에 응답/활동이 확인된 멤버에게만 켜집니다.
 *  - v7.4.0: 모바일 전면 개선 — visualViewport 키보드 잠금 · 16px 입력 · 터치 타깃 · 바텀시트 ·
 *    브라우저 뒤로가기(History API)로 모달/드로어/대화방이 사이트를 벗어나지 않고 한 층씩 닫힘.
 *  - API 키·토큰은 화면 코드와 브라우저 저장소에 두지 않습니다.
 * ============================================================ */

var LS_KEY = 'ai-war-room:v1';
var APP_VERSION = '7.4.0';
var API_BASE = 'https://ai-war-room-api.vercel.app';

var ORDER1 = ['jarvis', 'gemini', 'friday', 'pickle'];
var ORDER2 = ['gemini', 'friday', 'pickle', 'jarvis'];
var ORDER3 = ['jarvis', 'gemini', 'friday', 'pickle'];

var ROUND_LABELS = { 1: '의견 개진', 2: '반박 · 검증', 3: '실행 순서 확정' };

var SHARED_ROOM_ID = 'shared';
var SHARED_ROOM_TITLE = 'AI 회의실';
var RESULTS_ROOM_ID = 'results';
var RESULTS_ROOM_TITLE = '결과물';
var ACTIVITY_WINDOW_MS = 10 * 60 * 1000; /* 이 시간 안의 응답·활동만 '접속 중'으로 표시 */

var DEFAULT_MEMBERS = [
  {
    id: 'jarvis', name: '자비스', tag: '팀장 · 실행', color: '#3B82F6', active: true,
    desc: '의제 정리, 역할 배분, 최종 결론 요약',
    prompt: '의제 정리, 역할 배분, 최종 결론 요약. 회의를 열어 안건과 역할을 정리하고, 마지막에 결정·리스크·체크리스트로 결론을 마무리한다.'
  },
  {
    id: 'gemini', name: 'Gemini', tag: '비판 · 분석', color: '#8B6CF6', active: true,
    desc: '허점·리스크 지적, 구조 분석, 대안 제시',
    prompt: '허점·리스크 지적, 구조 분석, 대안 제시. 결론을 그대로 받아들이지 않고 약점과 더 나은 대안을 먼저 찾는다.'
  },
  {
    id: 'friday', name: '프라이데이', tag: '더블체크', color: '#F0623F', active: true,
    desc: '논리·사실 재확인, 놓친 조건·예외 점검',
    prompt: '논리·사실 재확인, 놓친 조건·예외 점검. 수치·기한·표기·전제 조건을 다시 확인하고 빠진 예외를 짚는다.'
  },
  {
    id: 'pickle', name: '피클', tag: 'QA · 실행 검증', color: '#1E96D6', active: true,
    desc: '실제 사용자 동선, 재현 가능성, 체크리스트·검증 결과',
    prompt: '실제 사용자 동선, 재현 가능성, 체크리스트·검증 결과. 사용자가 실제로 겪는 순서로 재현해 보고 통과·수정 항목을 남긴다.'
  }
];

/* 4인방 1:1 방 6개 (4C2) — 서로 둘만 이야기하는 로컬 방. 결과물·AI 회의실에는 섞이지 않는다. */
var PAIR_ROOM_DEFS = [
  ['pickle', 'jarvis'],
  ['pickle', 'friday'],
  ['pickle', 'gemini'],
  ['jarvis', 'friday'],
  ['jarvis', 'gemini'],
  ['friday', 'gemini']
];
function pairRoomId(a, b) { return 'pair:' + a + '-' + b; }

/* ============================================================
 * 5. 백엔드 연결 (ai-war-room-api)
 * ============================================================ */

var backendMembers = {}; /* id -> '연결됨' | '연결 전' (백엔드 /api/status 기준 = 호출 가능 여부) */
var backendReachable = false; /* /api/status 에 실제로 닿았는지 */

/* 서버가 '연결됨'이라고 답해도 그건 '호출 가능(키·창구 설정됨)'이라는 뜻이지
   지금 방에 접속해 있다는 뜻이 아니다. 접속 중 표시는 아래 presenceOf()가
   실제 관측 신호(응답 중·답 대기·최근 10분 응답/활동)로만 판단한다. */
function backendConfigured(id) {
  return backendMembers[id] === '연결됨';
}
function memberStatus(id) {
  return (backendReachable && backendConfigured(id)) ? '연결됨' : '연결 전';
}
function applyBackendMembers(list) {
  if (!Array.isArray(list)) return;
  list.forEach(function (m) {
    if (m && m.id) backendMembers[m.id] = m.status === '연결됨' ? '연결됨' : '연결 전';
  });
}
function fetchBackendStatus() {
  return fetch(API_BASE + '/api/status').then(function (res) {
    if (!res.ok) throw new Error('백엔드 HTTP ' + res.status);
    return res.json();
  }).then(function (data) {
    backendReachable = true;
    applyBackendMembers(data && data.members);
    refreshPresenceUI(true);
    if (!currentRoom().messages.length) renderStream();
    return data;
  }).catch(function () {
    /* 백엔드에 닿지 않으면 전원 오프라인으로 정직하게 표시 */
    backendReachable = false;
    backendMembers = {};
    refreshPresenceUI(true);
    if (!currentRoom().messages.length) renderStream();
  });
}

/* ---------- 접속 상태(프레즌스) ----------
 * responding : 지금 요청을 기다리는 중(인플라이트) 또는 타이핑 중
 * pending    : 질문이 창구에 들어가 답을 기다리는 중(10분 안) → 응답 대기 중
 * online     : 최근 10분 안에 실제 응답/활동이 확인됨 → 접속 중
 * available  : Gemini 가 호출 가능하지만 지금은 활동 없음 → 호출 가능(자는 중)
 * idle       : 폴링 멤버가 설정돼 있지만 지금은 활동 없음 → 대기 중(자는 중)
 * offline    : 서버에 닿지 않거나 설정 전 → 오프라인
 * disabled   : 사용자가 꺼 둔 멤버 → 꺼짐
 */
var PRESENCE_META = {
  responding: { cls: 'busy', label: '응답 중', awake: true },
  pending: { cls: 'busy', label: '응답 대기 중', awake: true },
  online: { cls: 'ok', label: '접속 중', awake: true },
  available: { cls: 'avail', label: '호출 가능', awake: false },
  idle: { cls: 'off', label: '대기 중', awake: false },
  offline: { cls: 'off', label: '오프라인', awake: false },
  disabled: { cls: 'off', label: '꺼짐', awake: false }
};
function isRespondingNow(id) {
  if (rt && rt.running && rt.inflight && rt.inflight.indexOf(id) !== -1) return true;
  if (rt && rt.typingMember === id) return true;
  return false;
}
function pendingQuestionAge(id) {
  var oldest = null;
  ((state && state.rooms) || []).forEach(function (room) {
    (room.messages || []).forEach(function (m) {
      if (m && m.pendingQuestionId && m.memberId === id) {
        var t = typeof m.time === 'number' ? m.time : 0;
        if (oldest === null || t < oldest) oldest = t;
      }
    });
  });
  return oldest === null ? null : Math.max(0, Date.now() - oldest);
}
function presenceOf(id) {
  var m = memberById(id);
  if (!m || !m.active) return 'disabled';
  if (!backendReachable || !backendConfigured(id)) return 'offline';
  if (isRespondingNow(id)) return 'responding';
  var age = pendingQuestionAge(id);
  if (age !== null && age < ACTIVITY_WINDOW_MS) return 'pending';
  var la = (state && state.lastActivity) ? state.lastActivity[id] : 0;
  if (la && (Date.now() - la) < ACTIVITY_WINDOW_MS) return 'online';
  if (id === 'gemini') return 'available';
  return 'idle';
}
function presenceMeta(id) {
  return PRESENCE_META[presenceOf(id)] || PRESENCE_META.offline;
}
function noteActivity(id, ts) {
  if (!id || !ts || isNaN(ts)) return;
  if (!state || !state.lastActivity) return;
  var prev = state.lastActivity[id] || 0;
  if (ts > prev) { state.lastActivity[id] = ts; saveSoon(); }
}
var lastPresenceSig = '';
function presenceSig() {
  return state.members.map(function (m) { return m.id + ':' + presenceOf(m.id); }).join('|');
}
function refreshPresenceUI(force) {
  var sig = presenceSig();
  if (!force && sig === lastPresenceSig) return;
  lastPresenceSig = sig;
  if (typeof renderHeader === 'function') renderHeader();
}
function myName() {
  return (state && state.profileName) ? state.profileName : '병찬';
}
function askBackend(message, targets, history, opts) {
  opts = opts || {};
  var body = { message: message, targets: targets, history: history || [], name: myName() };
  if (opts.clientId) body.clientId = opts.clientId;
  if (opts.logText !== undefined) body.logText = opts.logText;
  /* 1:1 방 이름(v6.7) — 백엔드가 메시지 앞에 "[1:1 방: …]"을 붙여 상대가 어느 방인지 구분한다. */
  if (opts.room) body.room = String(opts.room).slice(0, 60);
  return fetch(API_BASE + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok) throw new Error((data && data.error) || ('백엔드 HTTP ' + res.status));
      applyBackendMembers(data && data.members);
      return data; /* { replies, members, messages(공용 기록 행), logError? } */
    });
  });
}
/* ============================================================
 * 공용 대화 기록 (서버 ai_room_messages) — 공간과 같은 기록
 * ============================================================ */
var lastSeq = 0;
var myClientIds = {};
var TOPIC_HIDDEN_ROOM = '__topic__'; /* 공용 방에 섞이지 않게 숨긴 주제 방 행(이 브라우저에 그 주제 방이 없을 때) */
var topicAnchor = null; /* { seq, roomId } — 공용 기록에서 주제 방 발화와 뒤따르는 답 구간을 알아보기 위한 표시 */
var MEMBER_ALIASES = {
  jarvis: ['jarvis', '자비스'],
  gemini: ['gemini', '제미나이', '제미니'],
  friday: ['friday', '프라이데이'],
  pickle: ['pickle', '피클']
};
function normAuthorName(s) {
  return String(s == null ? '' : s).replace(/^@+/, '').replace(/\s+/g, ' ').trim().toLowerCase();
}
function newClientId() {
  var id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  myClientIds[id] = true;
  return id;
}
/* 결과물 방에서 보낸 지시에 서버가 매긴 seq를 붙인다(같은 client_id 행). */
function attachSentSeq(sent, rows) {
  if (!sent || !Array.isArray(rows)) return;
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r && sent.clientId && r.client_id === sent.clientId && typeof r.seq === 'number') { sent.seq = r.seq; break; }
  }
}
/* 서버 행의 작성자를 이름까지 보고 판별한다.
   /api/messages(POST)는 누가 쓴 글이든 sender:'user'로 기록하고 이름(name)에 작성자가 들어간다.
   (예: 공간에서 자비스가 올린 글 = sender:'user', name:'자비스' / 피클 보고 = sender:'user', name:'피클')
   그래서 sender만 보고 user 말풍선(노란색)으로 그리면 자비스 글이 병찬 노란 말풍선으로 보인다. */
function resolveMemberByName(name) {
  var n = normAuthorName(name);
  if (!n) return null;
  for (var i = 0; i < state.members.length; i++) {
    var m = state.members[i];
    if (normAuthorName(m.name) === n || normAuthorName(m.id) === n) return m;
  }
  for (var j = 0; j < DEFAULT_MEMBERS.length; j++) {
    var d = DEFAULT_MEMBERS[j];
    var aliases = [d.id, d.name].concat(MEMBER_ALIASES[d.id] || []);
    for (var k = 0; k < aliases.length; k++) {
      if (normAuthorName(aliases[k]) === n) return memberById(d.id) || { id: d.id, name: d.name, tag: d.tag, color: d.color };
    }
  }
  return null;
}
function rowAuthor(row) {
  if (row.sender === 'user') {
    var byName = resolveMemberByName(row.name);
    if (byName) return { kind: 'member', member: byName, viaUserName: true };
    return { kind: 'user' };
  }
  var m = memberById(row.sender) || resolveMemberByName(row.sender) || resolveMemberByName(row.name);
  if (m) return { kind: 'member', member: m, viaUserName: false };
  return { kind: 'member', member: { id: row.sender || 'guest', name: row.name || row.sender || '멤버', tag: '', color: '#6B7A89' }, viaUserName: false };
}
function topicPrefixTitle(text) {
  var m = /^\s*\[단톡방 주제:\s*([^\]]*)\]\s*/.exec(String(text || ''));
  return m ? m[1].trim() : '';
}
function findTopicRoomIdByTitle(title) {
  var t = normAuthorName(title);
  if (!t) return '';
  for (var i = 0; i < state.rooms.length; i++) {
    var r = state.rooms[i];
    if (r.shared || r.results) continue;
    if (normAuthorName(r.title || r.topic || '') === t) return r.id;
  }
  /* "피클·자비스" 처럼 가운뎃점 주변 공백·별칭 철자가 달라도 AI 1:1 방 이름이면 그 방으로 */
  return pairRoomIdFromLabel(title) || '';
}
/* ---------- v6.8: 서버 1:1 방 기록을 각 1:1 방으로 읽어 온다 ----------
   서버 행은 row.room, 또는 본문 앞의 [1:1 방: …] / [단톡방 주제: …] 로 어느 1:1 방인지 알려준다.
   "자비스·프라이데이" · "자비스 · 프라이데이" · "피클·Gemini" 같은 표기를 같은 방으로 묶는다. */
var ONE_ON_ONE_PREFIX_RE = /^\s*\[1:1\s*방\s*:\s*([^\]]*)\]\s*/;
function oneOnOnePrefixOf(text) {
  var m = ONE_ON_ONE_PREFIX_RE.exec(String(text == null ? '' : text));
  return m ? m[1].trim() : '';
}
function stripOneOnOnePrefix(text) {
  return String(text == null ? '' : text).replace(ONE_ON_ONE_PREFIX_RE, '');
}
/* 말풍선에 보여줄 필요 없는 라우팅 접두어([1:1 방: …] · [단톡방 주제: …])를 앞에서부터 걷어낸다. */
function stripRoutingPrefixes(text) {
  var t = String(text == null ? '' : text);
  for (var i = 0; i < 3; i++) {
    var next = stripTopicPrefix(stripOneOnOnePrefix(t));
    if (next === t) break;
    t = next;
  }
  return t;
}
/* /api/send 가 앞에 붙인 "자비스: " 같은 보낸 사람 이름 꼬리표를 떼어 낸다. */
function stripSenderPrefix(text, name) {
  var t = String(text == null ? '' : text);
  var n = String(name || '').trim();
  if (!n) return t;
  var re;
  try { re = new RegExp('^' + escapeRegExp(n) + '\\s*[:：]\\s*'); } catch (e) { return t; }
  return re.test(t) ? t.replace(re, '') : t;
}
function pairRoomIdFromLabel(label) {
  var s = String(label == null ? '' : label).replace(/\s+/g, ' ').trim();
  if (!s) return '';
  var parts = s.split(/\s*[·・•∙,/|&]\s*/).filter(Boolean);
  if (parts.length < 2) parts = s.split(/\s+/).filter(Boolean);
  /* v7.2: 'jarvis-friday' 처럼 멤버 id 를 '-' 로 이은 표기도 같은 1:1 방으로 묶는다. */
  if (parts.length < 2) {
    var hy = s.split(/\s*-\s*/).filter(Boolean);
    if (hy.length === 2 && resolveMemberByName(hy[0]) && resolveMemberByName(hy[1])) parts = hy;
  }
  var ids = [];
  for (var i = 0; i < parts.length; i++) {
    var m = resolveMemberByName(parts[i]);
    if (!m || ids.indexOf(m.id) !== -1) return '';
    ids.push(m.id);
  }
  if (ids.length !== 2) return '';
  ids.sort();
  var want = ids.join('+');
  var rooms = (state && state.rooms) || [];
  for (var j = 0; j < rooms.length; j++) {
    var r = rooms[j];
    if (!r || !r.pair || r.pair.length !== 2) continue;
    if (r.pair.slice().sort().join('+') === want) return r.id;
  }
  return '';
}
function pairRoomById(id) {
  if (!id) return null;
  var rooms = (state && state.rooms) || [];
  for (var i = 0; i < rooms.length; i++) {
    if (rooms[i] && rooms[i].id === id && rooms[i].pair && rooms[i].pair.length) return rooms[i];
  }
  return null;
}
/* v6.9: 서버의 주제 방 행을 이 브라우저의 그 주제 방(또는 1:1 방)에도 병합한다.
   1:1 방 라우팅(pairRoomIdOfRow)과 같은 방식 — AI 회의실·결과물 방에는 넣지 않는다. */
function routedRoomById(id) {
  if (!id || id === TOPIC_HIDDEN_ROOM) return null;
  var rooms = (state && state.rooms) || [];
  for (var i = 0; i < rooms.length; i++) {
    var r = rooms[i];
    if (r && r.id === id && !r.shared && !r.results) return r;
  }
  return null;
}
function routeTopicRow(row, roomId) {
  if (!row || typeof row.seq !== 'number') return false;
  var target = routedRoomById(roomId);
  if (!target) return false;
  /* 내 화면에서 비운 구간(clearedBeforeSeq)은 되살리지 않는다. */
  if (row.seq <= (target.clearedBeforeSeq || 0)) return false;
  return mergeServerMessages([row], target);
}
/* ---------- v7.0: 주제 방 목록 기기 간 동기화 (서버 [단톡방 주제: …] 행 → 주제 방 자동 생성) ----------
   주제 방은 이 브라우저(localStorage)에만 있으니 새 기기에서는 방 자체가 없었다.
   서버 행의 [단톡방 주제: <제목>] 을 보고 이 브라우저에 같은 제목의 방이 없으면 자동으로 만든다.
   - 제목 정규화: trim · 연속 공백 단일화 · 대소문자 무시(normAuthorName/topicTitleKey)
   - 사용자가 이 기기에서 명시적으로 삭제(deletedTopicTitles)했거나 이름을 바꾼 옛 제목은 되살리지 않는다. */
function normTopicTitle(s) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
}
function topicTitleKey(s) {
  return normTopicTitle(s).toLowerCase();
}
function isTopicTitleDeleted(title) {
  var key = topicTitleKey(title);
  if (!key) return true;
  var del = (state && Array.isArray(state.deletedTopicTitles)) ? state.deletedTopicTitles : [];
  for (var i = 0; i < del.length; i++) { if (topicTitleKey(del[i]) === key) return true; }
  return false;
}
function rememberDeletedTopicTitle(title) {
  var clean = normTopicTitle(title).slice(0, 40);
  if (!clean) return;
  if (!Array.isArray(state.deletedTopicTitles)) state.deletedTopicTitles = [];
  if (!isTopicTitleDeleted(clean)) state.deletedTopicTitles.push(clean);
}
function forgetDeletedTopicTitle(title) {
  var key = topicTitleKey(title);
  if (!key || !state || !Array.isArray(state.deletedTopicTitles)) return;
  state.deletedTopicTitles = state.deletedTopicTitles.filter(function (t) { return topicTitleKey(t) !== key; });
}
/* 같은 제목의 주제 방(또는 1:1 방)을 찾고, 없으면 서버 기준으로 자동 생성한다.
   { id, created } 를 돌려준다. 삭제한 제목이면 id '' → 호출자가 숨김(__topic__) 처리한다. */
function ensureTopicRoomForTitle(title) {
  var clean = normTopicTitle(title).slice(0, 40);
  if (!clean) return { id: '', created: false };
  /* v7.2: 예약 방 이름(AI 회의실/shared · 결과물/results)으로는 주제 방을 새로 만들지 않는다. */
  var rk = reservedRoomKind(clean);
  if (rk) return { id: rk === 'shared' ? SHARED_ROOM_ID : RESULTS_ROOM_ID, created: false };
  var existing = findTopicRoomIdByTitle(clean);
  if (existing) return { id: existing, created: false };
  if (isTopicTitleDeleted(clean)) return { id: '', created: false };
  var room = { id: uid(), title: clean, topic: clean, shared: false, createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
  state.rooms.splice(2, 0, room); /* [결과물, AI 회의실] 뒤 · 기존 주제 방보다 위(새로 발견된 주제 방이 위로) */
  return { id: room.id, created: true };
}
/* ---------- v7.2: 서버 room · question_id 필드 최우선 라우팅 ----------
   자비스 팀장이 백엔드 /api/messages 행에 room(방 제목) · question_id(질문 UUID)를 내려준다.
   우선순위: ① row.room → ② row.question_id 로 부모 질문 행의 room 상속 → ③ 본문 접두어 → ④ 기존 anchor.
   - 예약 방 이름(AI 회의실/shared · 결과물/results)은 새 주제 방을 만들지 않고 원래 방으로 매칭한다. */
function reservedRoomKind(label) {
  var k = normAuthorName(label).replace(/\s+/g, '');
  if (!k) return '';
  if (k === 'shared' || k === 'sharedroom' || k === 'ai회의실' || k === '회의실') return 'shared';
  if (k === 'results' || k === 'result' || k === '결과물' || k === '결과물방') return 'results';
  return '';
}
/* 이 행 자체가 말해 주는 방 라벨(room 필드 → [1:1 방: …] → [단톡방 주제: …]). 없으면 ''. */
function explicitRoomLabel(row) {
  if (!row) return '';
  var rm = normTopicTitle(row.room);
  if (rm) return rm;
  var t = oneOnOnePrefixOf(row.text) || topicPrefixTitle(row.text);
  return t ? normTopicTitle(t) : '';
}
/* 방 라벨을 실제 목적지로 해석한다.
   { type:'pair', id } | { type:'topic', id, created } | { type:'hidden' } | { type:'shared' } | { type:'results' } | null */
function resolveRoomDestination(label) {
  var clean = normTopicTitle(label);
  if (!clean) return null;
  var pairId = pairRoomIdFromLabel(clean);
  if (pairId) return { type: 'pair', id: pairId, label: clean };
  var rk = reservedRoomKind(clean);
  if (rk === 'shared') return { type: 'shared', label: clean };
  if (rk === 'results') return { type: 'results', label: clean };
  var ensured = ensureTopicRoomForTitle(clean);
  if (!ensured.id || ensured.id === SHARED_ROOM_ID || ensured.id === RESULTS_ROOM_ID) return { type: 'hidden', label: clean };
  return { type: 'topic', id: ensured.id, label: clean, created: !!ensured.created };
}
function roomRouteLabel(room) {
  if (!room) return '';
  if (room.shared) return SHARED_ROOM_TITLE;
  if (room.results) return RESULTS_ROOM_TITLE;
  return normTopicTitle(room.title || room.topic || '');
}
/* v7.2: question_id → 부모 질문이 있던 방 라벨을 이 기기에 저장(다음 폴링에서 question_id만 와도 방을 찾게). */
function rememberQuestionRoom(qid, label) {
  if (!qid || !label) return;
  var clean = normTopicTitle(label).slice(0, 40);
  if (!clean) return;
  if (!state.qidRooms || typeof state.qidRooms !== 'object') state.qidRooms = {};
  var key = String(qid);
  if (state.qidRooms[key] === clean) return;
  state.qidRooms[key] = clean;
  var keys = Object.keys(state.qidRooms);
  if (keys.length > 300) {
    keys.slice(0, keys.length - 300).forEach(function (k) { delete state.qidRooms[k]; });
  }
}
/* question_id → 방 라벨 찾기용 표를 만든다.
   - 이 기기에 저장된 state.qidRooms
   - 지금까지 받은 서버 행(기존 저장된 부모 질문 행 포함): row.id → row.room
   - 이번 배치: 질문 행 다음에 오는 question_id 행은 그 질문 배치의 방을 상속 */
function buildQuestionRoomContext(rows) {
  var idToLabel = {};
  var qidToLabel = {};
  if (state && state.qidRooms && typeof state.qidRooms === 'object') {
    Object.keys(state.qidRooms).forEach(function (q) {
      var lab = normTopicTitle(state.qidRooms[q]);
      if (lab) qidToLabel[q] = lab;
    });
  }
  Object.keys(allServerRows).forEach(function (k) {
    var r = allServerRows[k];
    if (!r || !r.id) return;
    var lab = explicitRoomLabel(r);
    if (lab) idToLabel[r.id] = lab;
  });
  var list = (rows || []).filter(function (r) { return r && typeof r === 'object'; })
    .slice().sort(function (a, b) { return ((a && a.seq) || 0) - ((b && b.seq) || 0); });
  list.forEach(function (r) {
    if (!r.id) return;
    var lab = explicitRoomLabel(r);
    if (lab) idToLabel[r.id] = lab;
  });
  var lastQuestionLabel = null;
  list.forEach(function (r) {
    var author = rowAuthor(r);
    if (author.kind === 'user') lastQuestionLabel = explicitRoomLabel(r) || null;
    if (!r.question_id) return;
    var qid = String(r.question_id);
    if (qidToLabel[qid]) return;
    if (idToLabel[qid]) qidToLabel[qid] = idToLabel[qid];
    else if (lastQuestionLabel) qidToLabel[qid] = lastQuestionLabel;
  });
  return { idToLabel: idToLabel, qidToLabel: qidToLabel };
}
/* 이 서버 행이 어느 1:1 방의 기록인지: row.room 필드 · [1:1 방: …] · [단톡방 주제: …](1:1 방 이름) */
function pairRoomIdOfRow(row) {
  if (!row) return '';
  var candidates = [row.room, oneOnOnePrefixOf(row.text), topicPrefixTitle(row.text)];
  for (var i = 0; i < candidates.length; i++) {
    if (!candidates[i]) continue;
    var id = pairRoomIdFromLabel(candidates[i]);
    if (id) return id;
  }
  return '';
}
function serverRowToMessage(row) {
  var time = row.created_at ? Date.parse(row.created_at) : Date.now();
  if (!time || isNaN(time)) time = Date.now();
  var author = rowAuthor(row);
  if (author.kind === 'user') {
    var shownName = row.name || '병찬';
    var mine = !!(row.client_id && myClientIds[row.client_id]);
    if (!mine && normAuthorName(shownName) === normAuthorName(myName())) mine = true;
    return {
      type: 'user', text: row.text || '', name: shownName,
      seq: row.seq, serverId: row.id, clientId: row.client_id || undefined,
      mine: mine, time: time
    };
  }
  var member = author.member;
  var pending = row.status === 'pending';
  var offline = row.status === 'not_connected';
  return {
    type: 'speech', memberId: member.id, name: member.name || row.name || row.sender,
    tag: member.tag || '', color: member.color || '#6B7A89',
    text: pending ? '답을 기다리고 있어요… 몇 분 걸릴 수 있어요.' : (row.text || ''),
    source: offline ? 'offline' : 'api', chat: true,
    seq: row.seq, serverId: row.id, clientId: row.client_id || undefined,
    pendingQuestionId: pending ? (row.question_id || undefined) : undefined,
    time: time
  };
}
/* v7.0: 라우팅이 바뀐 서버 행(seq)이 다른 방에 이미 들어가 있으면 그 방에서 걷어 낸다.
   (예전 버전에서 AI 회의실에 섞여 들어간 [단톡방 주제: …] AI 행이 다시 받아질 때 등) */
function omitServerSeqFromRoom(room, seq) {
  if (!room || !Array.isArray(room.messages) || typeof seq !== 'number') return false;
  var removed = false;
  for (var i = room.messages.length - 1; i >= 0; i--) {
    var m = room.messages[i];
    if (m && m.seq === seq) { room.messages.splice(i, 1); removed = true; }
  }
  if (removed) room.updatedAt = Date.now();
  return removed;
}
/* 서버 행들을 지정한 방에 seq 기준으로 병합한다. pending 행은 같은 seq를 교체하고,
   낙관적 말풍선은 client_id가 같은 서버 행으로 교체해 중복을 막는다.
   - room.shared : 공용 방. 주제별 방에 매핑된 seq(topicRowSeqs)와 주제 접두어가 붙은 행(과 그 답)은 섞이지 않게 건넌다.
   - 그 외(주제별 방) : 이 방의 서버 행 seq 를 topicRowSeqs 에 등록해 공용 방에 안 보이게 한다. */
function mergeServerMessages(rows, room) {
  if (!Array.isArray(rows) || !rows.length) return false;
  rememberServerRows(rows);
  room = room || currentRoom();
  if (!Array.isArray(room.messages)) room.messages = [];
  if (!state.topicRowSeqs) state.topicRowSeqs = {};
  if (!state.qidRooms || typeof state.qidRooms !== 'object') state.qidRooms = {};
  var changed = false;
  var ordered = rows.slice().sort(function (a, b) { return ((a && a.seq) || 0) - ((b && b.seq) || 0); });
  var qctx = buildQuestionRoomContext(ordered); /* v7.2: question_id → 부모 질문 방 라벨 */
  ordered.forEach(function (row) {
    if (!row || typeof row.seq !== 'number') return;
    if (row.seq > lastSeq) lastSeq = row.seq;
    var key = String(row.seq);
    var author = rowAuthor(row);
    var isTopicRow = false;
    var topicRoomId = '';
    /* v7.2 라우팅 우선순위: ① row.room → ② row.question_id(부모 질문의 room 상속) → ③ 본문 접두어 → ④ anchor */
    var explicitLabel = normTopicTitle(row.room);
    var routeLabel = explicitLabel;
    if (!routeLabel && row.question_id) routeLabel = normTopicTitle(qctx.qidToLabel[String(row.question_id)] || '');
    if (!routeLabel) routeLabel = normTopicTitle(oneOnOnePrefixOf(row.text) || topicPrefixTitle(row.text));
    var dest = resolveRoomDestination(routeLabel);
    var destLabel = (dest && dest.label) ? dest.label : routeLabel;

    if (dest && dest.type === 'pair') {
      /* v6.8: 서버의 1:1 방 행은 그 1:1 방으로 바로 보낸다. AI 회의실·결과물·다른 방에는 넣지 않는다. */
      if (state.topicRowSeqs[key] !== dest.id) { state.topicRowSeqs[key] = dest.id; changed = true; }
      if (row.question_id) rememberQuestionRoom(row.question_id, destLabel);
      if (room.id !== dest.id) {
        var routeRoom = pairRoomById(dest.id);
        if (routeRoom && mergeServerMessages([row], routeRoom)) changed = true;
        if (omitServerSeqFromRoom(room, row.seq)) changed = true;
        return;
      }
      isTopicRow = true; topicRoomId = dest.id;
      topicAnchor = { seq: row.seq, roomId: dest.id };
    } else if (dest && dest.type === 'topic') {
      /* v7.0: 사람 메시지든 AI(sender=user·name=별칭) 메시지든 방이 정해진 행이면
         이 브라우저에 그 주제 방이 없을 때 서버 기록으로 자동 생성한다(기기 간 방 목록 동기화). */
      if (dest.created) changed = true;
      isTopicRow = true;
      topicRoomId = dest.id;
      if (row.question_id) rememberQuestionRoom(row.question_id, destLabel);
      topicAnchor = { seq: row.seq, roomId: topicRoomId };
    } else if (dest && dest.type === 'hidden') {
      /* 삭제한 주제 방(또는 이름 바꾼 옛 제목) 행 → 이 기기에서는 숨김(__topic__) */
      isTopicRow = true;
      topicRoomId = TOPIC_HIDDEN_ROOM;
      if (row.question_id) rememberQuestionRoom(row.question_id, destLabel);
      topicAnchor = { seq: row.seq, roomId: topicRoomId };
    } else if (dest && dest.type === 'results') {
      /* 예약 방 '결과물'/'results' → 새 주제 방을 만들지 않고 실제 결과물 방 소유로만 표시한다. */
      if (state.topicRowSeqs[key] !== RESULTS_ROOM_ID) { state.topicRowSeqs[key] = RESULTS_ROOM_ID; changed = true; }
      if (room.id !== RESULTS_ROOM_ID && omitServerSeqFromRoom(room, row.seq)) changed = true;
      return;
    } else if (dest && dest.type === 'shared') {
      /* 예약 방 'AI 회의실'/'shared' → 공용 기록 행 그대로(AI 회의실) */
      topicAnchor = null;
    } else if (author.kind === 'user') {
      topicAnchor = null; /* 공용 대화의 사용자 발화 이후 */
    } else if (author.viaUserName) {
      topicAnchor = null; /* 공간 등에서 이름으로 올린 멤버 발화(공용 대화) 이후 */
    }
    var mapped = state.topicRowSeqs[key];
    if (room.shared) {
      if (isTopicRow) {
        /* v7.0: 주제 행은 예전 매핑(__topic__ 포함)과 상관없이 지금의 방 목록 기준으로 다시 라우팅한다.
           (방이 자동 생성됐거나 새로 생겼으면 그 방으로, 삭제한 주제면 숨김으로) */
        state.topicRowSeqs[key] = topicRoomId;
        changed = true; /* 이 브라우저에 그 주제 방이 있으면 그 방 소유로, 없으면 숨김 처리 */
        /* v6.9: 이 브라우저에 그 주제 방이 있으면 서버 행을 그 방에도 병합한다(안읽음 배지·동기화). */
        if (topicRoomId !== TOPIC_HIDDEN_ROOM && routeTopicRow(row, topicRoomId)) changed = true;
        if (omitServerSeqFromRoom(room, row.seq)) changed = true;
        return;
      }
      if (mapped) { if (omitServerSeqFromRoom(room, row.seq)) changed = true; return; } /* 주제별 방에서 생긴 서버 행은 공용 방에 섞지 않는다 */
      /* 주제 방 질문 뒤에 이어지는 멤버 답(방 신호가 없는 예전 행)도 공용 방에 넣지 않는다. */
      if (topicAnchor && author.kind === 'member' && !author.viaUserName && row.seq > topicAnchor.seq) {
        var anchorRoomId = topicAnchor.roomId || TOPIC_HIDDEN_ROOM;
        state.topicRowSeqs[key] = anchorRoomId;
        changed = true;
        /* 그 답이 1:1 방 대화의 답이면 그 1:1 방에도 넣는다. */
        var anchorPairRoom = pairRoomById(anchorRoomId);
        if (anchorPairRoom && anchorPairRoom.id !== room.id) {
          if (mergeServerMessages([row], anchorPairRoom)) changed = true;
        }
        /* v6.9: 주제 방 대화의 답이면 이 브라우저의 그 주제 방에도 넣는다. */
        if (!anchorPairRoom) {
          var anchorTopicRoom = routedRoomById(anchorRoomId);
          if (anchorTopicRoom) {
            if (row.question_id) rememberQuestionRoom(row.question_id, roomRouteLabel(anchorTopicRoom));
            if (routeTopicRow(row, anchorRoomId)) changed = true;
          }
        }
        if (omitServerSeqFromRoom(room, row.seq)) changed = true;
        return;
      }
      if (row.seq <= (state.clearedBeforeSeq || 0)) return; /* 내 화면에서 숨긴 구간 */
    } else {
      /* 주제별 방·1:1 방에 직접 병합 중 */
      if (isTopicRow && topicRoomId && topicRoomId !== room.id) {
        /* 다른 방에 속한 행이 이 방으로 들어오려 하면 그 방으로 보내고 여기서는 뺀다. */
        if (topicRoomId !== TOPIC_HIDDEN_ROOM && routeTopicRow(row, topicRoomId)) changed = true;
        if (omitServerSeqFromRoom(room, row.seq)) changed = true;
        return;
      }
      if (dest && dest.type === 'shared' && !room.shared) {
        /* 예약 방 'AI 회의실' 행이 주제 방에 섞여 들어오려 하면 공용 방으로 */
        var sharedDest = sharedRoom();
        if (sharedDest && sharedDest.id !== room.id) {
          if (mergeServerMessages([row], sharedDest)) changed = true;
          if (omitServerSeqFromRoom(room, row.seq)) changed = true;
          return;
        }
      }
      if (mapped && mapped !== room.id && mapped !== TOPIC_HIDDEN_ROOM) return;
      if (mapped !== room.id) { state.topicRowSeqs[key] = room.id; changed = true; }
      if (isTopicRow) topicAnchor = { seq: row.seq, roomId: room.id };
      if (row.question_id && !room.results) rememberQuestionRoom(row.question_id, roomRouteLabel(room));
    }
    var msg = serverRowToMessage(row);
    /* 서버 기록에는 주제 맥락 · 1:1 방 앞문장이 붙어 있으니 말풍선에는 알맹이만 보여준다.
       v7.0: AI 행에도 [단톡방 주제: …] 접두어가 붙을 수 있으니 함께 걷어 낸다(예: 자비스 PPT 행 seq=316). */
    var hadOneOnePrefix = !!oneOnOnePrefixOf(row.text);
    var hadTopicPrefix = !!topicPrefixTitle(row.text);
    if (msg.type === 'user') msg.text = stripRoutingPrefixes(msg.text);
    else if (hadOneOnePrefix || hadTopicPrefix) msg.text = stripSenderPrefix(stripRoutingPrefixes(msg.text), msg.name);
    var idx = -1;
    for (var i = 0; i < room.messages.length; i++) {
      var m = room.messages[i];
      if (m.seq === row.seq || (row.client_id && m.clientId === row.client_id && !m.seq)) { idx = i; break; }
    }
    if (idx !== -1) {
      var prev = room.messages[idx];
      /* 답을 기다리던 pending 행이 실제 답(sent)으로 바뀌는 순간 = 멤버가 방금 활동한 증거 */
      if (msg.type === 'speech' && row.status === 'sent' && prev && prev.pendingQuestionId && !msg.pendingQuestionId) {
        var ansAt = Date.now();
        noteActivity(msg.memberId, ansAt);
        /* v6.9: 답이 도착한 시각을 메시지 시각으로 — 사이드바 최신 대화·정렬·안읽음 배지가 실제 답 도착 순서를 따른다. */
        msg.answeredAt = ansAt; msg.time = ansAt;
      } else if (msg.type === 'speech' && prev && prev.answeredAt && !msg.pendingQuestionId) {
        /* 이미 답이 기록된 버블을 서버 행으로 다시 맞출 때는 도착 시각을 유지한다. */
        msg.answeredAt = prev.answeredAt; msg.time = prev.answeredAt;
      }
      msg.id = prev.id;
      if (JSON.stringify(prev) !== JSON.stringify(msg)) { changed = true; room.messages[idx] = msg; }
    } else {
      msg.id = uid();
      room.messages.push(msg);
      changed = true;
      if (msg.type === 'speech' && row.status === 'sent' && msg.time) noteActivity(msg.memberId, msg.time);
    }
  });
  /* v6.9: 배열 순서가 아니라 실제 대화 시각(답 도착 시각 answeredAt || time) → seq 순으로 정렬한다. */
  room.messages.sort(compareRoomMessages);
  if (changed) room.updatedAt = Date.now();
  return changed;
}
var sharedFetchBusy = false;
var sharedLastSeq = 0;
/* v7.4.1: 공용 기록 최근 150건·lastSeq를 localStorage에 캐시해 재방문 시 after=0 전체 재조회 방지 */
var SHARED_CACHE_KEY = 'ai_war_room_shared_cache_v1';
var SHARED_CACHE_LIMIT = 150;
function loadSharedCache() {
  try {
    var raw = localStorage.getItem(SHARED_CACHE_KEY);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    var seq = typeof parsed.lastSeq === 'number' && parsed.lastSeq > 0 ? parsed.lastSeq : 0;
    var msgs = Array.isArray(parsed.messages) ? parsed.messages : [];
    if (!seq || !msgs.length) return null;
    return { lastSeq: seq, messages: msgs };
  } catch (e) { return null; }
}
function saveSharedCache() {
  try {
    if (!sharedLastSeq || sharedLastSeq <= 0) return;
    var room = sharedRoom();
    var msgs = (room && Array.isArray(room.messages)) ? room.messages.slice(-SHARED_CACHE_LIMIT) : [];
    localStorage.setItem(SHARED_CACHE_KEY, JSON.stringify({
      lastSeq: sharedLastSeq,
      messages: msgs,
      savedAt: Date.now()
    }));
  } catch (e) { /* 저장 용량 초과 등은 조용히 무시 */ }
}
/* v7.3: 공용 기록 폴링 주기 — 웹소켓이 붙어 있으면 30초 안전망, 끊기면 기존처럼 10초. */
var sharedPollTimer = null;
function sharedPollDelay() { return REALTIME.state === 'connected' ? 30000 : 10000; }
function scheduleSharedPoll() {
  if (sharedPollTimer) clearTimeout(sharedPollTimer);
  sharedPollTimer = setTimeout(function () {
    sharedPollTimer = null;
    fetchSharedMessages(false).then(scheduleSharedPoll, scheduleSharedPoll);
  }, sharedPollDelay());
}
function fetchSharedMessages(initial) {
  if (sharedFetchBusy) return Promise.resolve(false);
  sharedFetchBusy = true;
  if (initial && sharedLastSeq <= 0) {
    var cached = loadSharedCache();
    if (cached) {
      var sr = sharedRoom();
      if (!sr.messages || !sr.messages.length) {
        sr.messages = cached.messages.slice();
        sr.messages.sort(compareRoomMessages);
      }
      sharedLastSeq = cached.lastSeq;
      if (cached.lastSeq > lastSeq) lastSeq = cached.lastSeq;
      rebuildResultsRoom();
      renderStream({ incoming: false, forceBottom: true });
      renderRooms(); renderHeader();
    }
  }
  var after = (sharedLastSeq > 0 && sharedRoom().messages && sharedRoom().messages.length > 0) ? sharedLastSeq : 0;
  return fetch(API_BASE + '/api/messages?after=' + after).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }).then(function (data) {
    var rows = (data && data.messages) || [];
    var prevSeq = sharedLastSeq;
    rows.forEach(function (r) { if (r && typeof r.seq === 'number' && r.seq > sharedLastSeq) sharedLastSeq = r.seq; });
    var changed = mergeServerMessages(rows, sharedRoom());
    var resChanged = rebuildResultsRoom();
    if (rows.length > 0 || sharedLastSeq > prevSeq) saveSharedCache();
    if (changed || resChanged) {
      saveState();
      renderStream({ incoming: !initial, forceBottom: !!initial });
      renderRooms(); renderHeader();
    }
    refreshPresenceUI(false);
    return changed;
  }).catch(function () { return false; /* 다음 주기에 다시 확인 */ })
    .then(function (v) { sharedFetchBusy = false; return v; });
}
/* 멘션 없는 메시지를 공용 기록에 넣는다. 낙관적 말풍선을 먼저 띄우고 서버 행으로 교체한다. */
function postSharedMessage(text) {
  var room = currentRoom();
  if (room.results) { sendFromResults(text); return Promise.resolve(null); }
  var clientId = newClientId();
  var optimistic = addMessage(room, { type: 'user', text: text, name: myName(), mine: true, clientId: clientId });
  renderStream(); renderRooms(); scrollToBottom();
  return fetch(API_BASE + '/api/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: myName(), text: text, clientId: clientId })
  }).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok) throw new Error((data && data.error) || ('백엔드 HTTP ' + res.status));
      if (data && data.message) mergeServerMessages([data.message], room);
      renderStream(); renderRooms(); scrollToBottom();
      return data;
    });
  }).catch(function (err) {
    addMessage(room, { type: 'system', text: '⚠️ 공용 기록에 저장하지 못했어요 — ' + (err && err.message ? err.message : String(err)) });
    renderStream(); scrollToBottom();
    return null;
  });
}
/* 폴링 멤버(피클·프라이데이·자비스) 답 도착 확인: 대기 중인 말풍선을 실제 답으로 교체.
   모든 방의 pendingQuestionId를 한 번에 확인하므로, 다른 방을 보고 있어도
   답은 원래 있던 방의 말풍선에 정확히 들어간다. */
function pollPendingAnswers() {
  var pending = [];
  (state.rooms || []).forEach(function (room) {
    (room.messages || []).forEach(function (m) { if (m.pendingQuestionId) pending.push(m); });
  });
  if (!pending.length) return;
  var ids = pending.map(function (m) { return m.pendingQuestionId; }).join(',');
  fetch(API_BASE + '/api/answers?ids=' + encodeURIComponent(ids)).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }).then(function (data) {
    var changed = false;
    (data.answers || []).forEach(function (a) {
      if (a.status !== 'answered' || !a.reply) return;
      pending.forEach(function (m) {
        if (m.pendingQuestionId === a.id) {
          var now = Date.now();
          m.text = a.reply; m.source = 'api'; delete m.pendingQuestionId;
          /* v6.9: 답이 도착한 시각을 메시지 시각(answeredAt·time)으로 기록 —
             사이드바 최신 대화·시각·정렬·안읽음 배지가 실제 답 도착 순서를 따른다. */
          m.answeredAt = now; m.time = now;
          changed = true;
          noteActivity(m.memberId, now);
        }
      });
    });
    if (changed) {
      (state.rooms || []).forEach(sortRoomMessages);
      saveState();
      renderStream(); renderRooms(); renderHeader();
      refreshPresenceUI(true);
    }
  }).catch(function () { /* 다음 주기에 다시 확인 */ });
}
setInterval(pollPendingAnswers, 15000);

/* ============================================================
 * 5-2. 실시간 웹소켓 (Supabase Realtime Broadcast) — v7.3
 *  - 백엔드 /api/realtime-config 로 공개 설정(url · anon 공개 키 · 채널)을 받아
 *    Supabase Realtime 웹소켓(Phoenix 프로토콜)에 붙는다. 비밀값(service_role·room_token)은 쓰지 않는다.
 *  - 서버가 공용 기록을 저장한 직후 공개 채널(ai-room-live)로 보내는 신호(new_message / answer_ready)만
 *    받는다. 본문은 싣지 않고, 신호를 받으면 즉시 GET /api/messages?after=... 를 다시 읽어 병합한다
 *    (누가 위조 신호를 보내도 실제 기록만 보이므로 안전).
 *  - 연결이 끊기거나 실패하면 기존 폴링(공용 기록 10초 · 답 확인 15초)이 자동 안전망으로 계속 돈다.
 * ============================================================ */
var REALTIME = {
  config: null,        /* /api/realtime-config 응답 */
  ws: null,
  state: 'off',        /* 'off' | 'connecting' | 'connected' | 'fallback' */
  joined: false,
  lastError: null,
  lastMessageAt: 0,
  lastConnectedAt: 0,
  connectedCount: 0,
  retry: 0,
  retryTimer: null,
  heartbeatTimer: null,
  joinTimer: null,
  syncTimer: null,
  refSeq: 0,
  stats: { events: 0, byEvent: {}, fetches: 0, reconnects: 0 }
};
var REALTIME_MAX_BACKOFF = 30000;
var REALTIME_JOIN_TIMEOUT = 8000;
var REALTIME_HEARTBEAT_MS = 25000;
var REALTIME_STALE_MS = 50000;

function realtimeLabel() {
  return REALTIME.state === 'connected' ? '웹소켓 연결됨' : '폴링 안전망';
}
function realtimeStatusText() { return '실시간 연결: ' + realtimeLabel(); }
function renderRealtimeStatus() {
  var el = document.getElementById('settingsRealtime');
  if (!el) return;
  el.textContent = realtimeStatusText();
  el.setAttribute('data-state', REALTIME.state === 'connected' ? 'connected' : 'fallback');
  el.setAttribute('title', REALTIME.state === 'connected'
    ? ('Supabase Realtime 채널 ' + ((REALTIME.config && REALTIME.config.channel) || 'ai-room-live') + ' 연결됨 · 신호 ' + REALTIME.stats.events + '건 수신')
    : ('웹소켓 연결 대기 중 — 기존 폴링이 자동 안전망으로 동작합니다' + (REALTIME.lastError ? ' (' + REALTIME.lastError + ')' : '')));
}
function setRealtimeState(next) {
  var prev = REALTIME.state;
  REALTIME.state = next;
  if (prev === next) return;
  renderRealtimeStatus();
  /* 폴링 주기는 'connected' 경계를 드나들 때만 조정한다(10초↔30초).
     connecting↔fallback 재시도가 폴링 타이머를 계속 미루지 않게 해서, 끊긴 동안에도 10초 폴링이 반드시 돈다. */
  if (sharedPollTimer && (prev === 'connected' || next === 'connected')) scheduleSharedPoll();
}
function loadRealtimeConfig() {
  return fetch(API_BASE + '/api/realtime-config').then(function (res) {
    if (!res.ok) throw new Error('실시간 설정 HTTP ' + res.status);
    return res.json();
  }).then(function (cfg) {
    if (!cfg || !cfg.enabled || !cfg.wsUrl || !cfg.anonKey || !cfg.channel) throw new Error('실시간 설정 없음');
    REALTIME.config = cfg;
    return cfg;
  });
}
function clearRealtimeTimers() {
  if (REALTIME.heartbeatTimer) { clearInterval(REALTIME.heartbeatTimer); REALTIME.heartbeatTimer = null; }
  if (REALTIME.joinTimer) { clearTimeout(REALTIME.joinTimer); REALTIME.joinTimer = null; }
}
function realtimeWsUrl(cfg) {
  var base = cfg.wsUrl || (String(cfg.url || '').replace(/^http/, 'ws') + '/realtime/v1/websocket');
  return base + (base.indexOf('?') === -1 ? '?' : '&') + 'apikey=' + encodeURIComponent(cfg.anonKey) + '&vsn=1.0.0';
}
function scheduleRealtimeSync() {
  if (REALTIME.syncTimer) return;
  REALTIME.syncTimer = setTimeout(function () {
    REALTIME.syncTimer = null;
    REALTIME.stats.fetches++;
    fetchSharedMessages(false);
    pollPendingAnswers();
  }, 120);
}
function handleRealtimeFrame(data) {
  if (!data || typeof data !== 'object') return;
  var ev = data.event;
  if (ev === 'phx_reply' && data.topic && String(data.topic).indexOf('realtime:') === 0) {
    var status = data.payload && data.payload.status;
    if (status === 'ok') {
      if (!REALTIME.joined) {
        REALTIME.joined = true;
        REALTIME.retry = 0;
        REALTIME.lastError = null;
        REALTIME.lastConnectedAt = Date.now();
        REALTIME.connectedCount++;
        if (REALTIME.joinTimer) { clearTimeout(REALTIME.joinTimer); REALTIME.joinTimer = null; }
        setRealtimeState('connected');
        scheduleRealtimeSync(); /* 연결 사이 놓친 메시지·답을 바로 따라잡는다 */
      }
    } else {
      REALTIME.lastError = (data.payload && data.payload.response && data.payload.response.reason) || '채널 입장 거부';
      try { if (REALTIME.ws) REALTIME.ws.close(); } catch (e) {}
    }
    return;
  }
  if (ev === 'broadcast') {
    var p = data.payload || {};
    var name = p.event || 'unknown';
    REALTIME.lastMessageAt = Date.now();
    REALTIME.stats.events++;
    REALTIME.stats.byEvent[name] = (REALTIME.stats.byEvent[name] || 0) + 1;
    /* new_message · answer_ready 모두 공용 기록 재조회 + pending 답 확인으로 처리한다. */
    scheduleRealtimeSync();
    return;
  }
  if (ev === 'system' && data.payload && data.payload.status === 'error') {
    REALTIME.lastError = String(data.payload.message || 'realtime system error').slice(0, 160);
    renderRealtimeStatus();
    return;
  }
  if (ev === 'phx_error' || ev === 'phx_close') {
    try { if (REALTIME.ws) REALTIME.ws.close(); } catch (e) {}
  }
}
function scheduleRealtimeRetry() {
  if (REALTIME.retryTimer) return;
  var delay = Math.min(REALTIME_MAX_BACKOFF, 1000 * Math.pow(2, Math.min(REALTIME.retry, 5)));
  REALTIME.retry++;
  REALTIME.retryTimer = setTimeout(function () {
    REALTIME.retryTimer = null;
    connectRealtime();
  }, delay);
}
function disconnectRealtime() {
  if (REALTIME.retryTimer) { clearTimeout(REALTIME.retryTimer); REALTIME.retryTimer = null; }
  clearRealtimeTimers();
  REALTIME.joined = false;
  var ws = REALTIME.ws;
  REALTIME.ws = null;
  if (ws) { try { ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null; ws.close(); } catch (e) {} }
  setRealtimeState('off');
}
function connectRealtime() {
  if (typeof WebSocket === 'undefined') { REALTIME.lastError = 'WebSocket 미지원'; setRealtimeState('fallback'); return; }
  if (REALTIME.ws && (REALTIME.ws.readyState === 0 || REALTIME.ws.readyState === 1)) return;
  if (!REALTIME.config) {
    setRealtimeState('connecting');
    loadRealtimeConfig().then(function () { connectRealtime(); }).catch(function (e) {
      REALTIME.lastError = String((e && e.message) || e).slice(0, 160);
      setRealtimeState('fallback');
      scheduleRealtimeRetry();
    });
    return;
  }
  var cfg = REALTIME.config;
  setRealtimeState('connecting');
  var ws;
  try { ws = new WebSocket(realtimeWsUrl(cfg)); } catch (e) {
    REALTIME.lastError = String((e && e.message) || e).slice(0, 160);
    setRealtimeState('fallback');
    scheduleRealtimeRetry();
    return;
  }
  REALTIME.ws = ws;
  REALTIME.joined = false;
  var joinRef = String(++REALTIME.refSeq);
  REALTIME.joinTimer = setTimeout(function () {
    REALTIME.joinTimer = null;
    if (!REALTIME.joined) {
      REALTIME.lastError = '채널 입장 시간 초과';
      try { ws.close(); } catch (e) {}
    }
  }, REALTIME_JOIN_TIMEOUT);
  ws.onopen = function () {
    if (REALTIME.ws !== ws) return;
    try {
      ws.send(JSON.stringify({
        topic: 'realtime:' + cfg.channel, event: 'phx_join',
        payload: { config: { broadcast: { ack: true, self: false }, presence: { key: '' }, private: false } },
        ref: joinRef, join_ref: joinRef
      }));
    } catch (e) {}
    REALTIME.heartbeatTimer = setInterval(function () {
      if (REALTIME.ws !== ws || ws.readyState !== 1) return;
      if (REALTIME.lastMessageAt && Date.now() - REALTIME.lastMessageAt > REALTIME_STALE_MS) {
        REALTIME.lastError = 'heartbeat 시간 초과'; /* 죽은 소켓 → 닫고 재연결 */
        try { ws.close(); } catch (e) {}
        return;
      }
      try { ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++REALTIME.refSeq) })); } catch (e) {}
    }, REALTIME_HEARTBEAT_MS);
  };
  ws.onmessage = function (evt) {
    if (REALTIME.ws !== ws) return;
    REALTIME.lastMessageAt = Date.now();
    var data = null;
    try { data = JSON.parse(evt.data); } catch (e) { return; }
    handleRealtimeFrame(data);
  };
  ws.onerror = function () {
    if (REALTIME.ws !== ws) return;
    REALTIME.lastError = '웹소켓 오류';
  };
  ws.onclose = function () {
    if (REALTIME.ws !== ws) return;
    clearRealtimeTimers();
    REALTIME.ws = null;
    var wasJoined = REALTIME.joined;
    REALTIME.joined = false;
    if (wasJoined) REALTIME.stats.reconnects++;
    setRealtimeState('fallback');
    /* 끊긴 사이 놓친 메시지가 있을 수 있어 한 번 재조회하고, 지수 백오프로 재연결한다. */
    scheduleRealtimeSync();
    scheduleRealtimeRetry();
  };
}
function initRealtime() {
  renderRealtimeStatus();
  connectRealtime();
  window.addEventListener('online', function () {
    if (REALTIME.state === 'connected') return;
    if (REALTIME.retryTimer) { clearTimeout(REALTIME.retryTimer); REALTIME.retryTimer = null; }
    REALTIME.retry = 0;
    connectRealtime();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || REALTIME.state === 'connected') return;
    if (!REALTIME.ws || REALTIME.ws.readyState > 1) {
      if (REALTIME.retryTimer) { clearTimeout(REALTIME.retryTimer); REALTIME.retryTimer = null; }
      REALTIME.retry = 0;
      connectRealtime();
    }
  });
}

function roomHistory(room) {
  return (room.messages || []).filter(function (m) {
    return (m.type === 'user' || m.type === 'speech') && m.text && !m.pendingQuestionId && m.source !== 'offline';
  }).slice(-20).map(function (m) {
    return { name: m.name || (m.type === 'user' ? '사용자' : 'AI'), text: String(m.text).slice(0, 500) };
  });
}

/* ============================================================
 * 6. 상태 · 저장
 * ============================================================ */

var state = loadState();
var rt = { running: false, paused: false, runId: 0, kind: null, typingMember: null, queuedNotes: [], resolvers: [], inflight: null };
var ui = { meetingMode: false, drawer: { tab: 'links', scope: 'room' }, sideQuery: '', pairsOpen: false };

function loadState() {
  var raw = null;
  try { raw = localStorage.getItem(LS_KEY); } catch (e) { raw = null; }
  var s = null;
  if (raw) { try { s = JSON.parse(raw); } catch (e) { s = null; } }
  if (!s || typeof s !== 'object') s = {};

  var members = DEFAULT_MEMBERS.map(function (d) {
    var found = null;
    if (Array.isArray(s.members)) {
      for (var i = 0; i < s.members.length; i++) {
        if (s.members[i] && s.members[i].id === d.id) found = s.members[i];
      }
    }
    return {
      id: d.id,
      name: (found && typeof found.name === 'string' && found.name.trim()) ? found.name : d.name,
      tag: (found && typeof found.tag === 'string') ? found.tag : d.tag,
      color: d.color,
      active: (found && typeof found.active === 'boolean') ? found.active : true,
      prompt: (found && typeof found.prompt === 'string') ? found.prompt : d.prompt,
      desc: d.desc
    };
  });

  var st = (s.settings && typeof s.settings === 'object') ? s.settings : {};
  var prevVersion = (typeof s.version === 'number') ? s.version : 0;
  var isV6 = prevVersion >= 6;
  var settings = {
    rounds: [1, 2, 3].indexOf(Number(st.rounds)) !== -1 ? Number(st.rounds) : 2,
    speed: st.speed === 'fast' ? 'fast' : 'normal'
  };

  /* 방 구성
   *  - 'shared' 방 하나는 서버 공용 기록(/api/messages)을 비춘다 (Muse 공간과 연동).
   *  - 그 외 방은 주제별 단톡방: 대화를 이 브라우저(localStorage)에 방별로 보관한다.
   *  - 이전 버전(v2)의 localStorage 방/메시지가 남아 있으면 '기본 회의방'으로 감싸서
   *    대화와 pending 질문 ID(pendingQuestionId)를 잃지 않게 보존한다. */
  var now = Date.now();
  var savedRooms = Array.isArray(s.rooms) ? s.rooms.filter(function (r) { return r && typeof r === 'object' && r.id; }) : [];
  var sharedSaved = null;
  savedRooms.forEach(function (r) { if (r.id === SHARED_ROOM_ID) sharedSaved = r; });
  var sharedRoom = {
    id: SHARED_ROOM_ID, title: SHARED_ROOM_TITLE, topic: '', shared: true,
    createdAt: (sharedSaved && typeof sharedSaved.createdAt === 'number') ? sharedSaved.createdAt : now,
    updatedAt: (sharedSaved && typeof sharedSaved.updatedAt === 'number') ? sharedSaved.updatedAt : now,
    messages: []
  };
  var localRooms = [];
  var savedPairs = {};
  savedRooms.forEach(function (r) {
    if (r.id === SHARED_ROOM_ID) return;
    if (r.pairRoom || r.pair || /^pair:/.test(String(r.id))) {
      savedPairs[String(r.id)] = r;
      return;
    }
    var msgs = Array.isArray(r.messages) ? r.messages.filter(function (m) { return m && typeof m === 'object'; }) : [];
    if (!msgs.length && r.shared === true) return;
    var title = (typeof r.title === 'string' && r.title.trim()) ? r.title.trim().slice(0, 40) : '기본 회의방';
    localRooms.push({
      id: String(r.id),
      title: title,
      topic: (typeof r.topic === 'string' && r.topic) ? r.topic : title,
      shared: false,
      createdAt: (typeof r.createdAt === 'number') ? r.createdAt : now,
      updatedAt: (typeof r.updatedAt === 'number') ? r.updatedAt : now,
      /* v6.9: 내 화면에서 비운 주제 방 구간(서버 행 다시 병합 방지) */
      clearedBeforeSeq: (typeof r.clearedBeforeSeq === 'number' && r.clearedBeforeSeq > 0) ? Math.floor(r.clearedBeforeSeq) : 0,
      messages: msgs
    });
  });
  var legacyMigrated = !sharedSaved && localRooms.length > 0;
  if (legacyMigrated) {
    /* v2 시절 방 제목이 '새 방'/'새 회의실'처럼 두루뭉술하면 '기본 회의방'으로 바꿔 찾기 쉽게 */
    if (['새 방', '새 회의실', 'AI 팀 단톡방', '새 단톡방'].indexOf(localRooms[0].title) !== -1) localRooms[0].title = '기본 회의방';
  }
  localRooms.forEach(function (r) {
    r.messages.forEach(function (m) {
      if (typeof m.time !== 'number') m.time = r.createdAt;
      if (typeof m.id !== 'string') m.id = uid();
    });
  });
  localRooms.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });

  /* 1:1 방 6개 — 항상 존재(기본 이름), 저장된 대화가 있으면 유지 */
  var pairRooms = PAIR_ROOM_DEFS.map(function (def) {
    var id = pairRoomId(def[0], def[1]);
    var sv = savedPairs[id];
    var ma = null, mb = null;
    members.forEach(function (mm) { if (mm.id === def[0]) ma = mm; if (mm.id === def[1]) mb = mm; });
    var title = (ma ? ma.name : def[0]) + ' · ' + (mb ? mb.name : def[1]);
    var pmsgs = (sv && Array.isArray(sv.messages)) ? sv.messages.filter(function (m) { return m && typeof m === 'object'; }) : [];
    pmsgs.forEach(function (m) {
      if (typeof m.time !== 'number') m.time = (sv && typeof sv.createdAt === 'number') ? sv.createdAt : now;
      if (typeof m.id !== 'string') m.id = uid();
    });
    return {
      id: id, title: title, topic: title, pair: def.slice(), pairRoom: true, shared: false,
      createdAt: (sv && typeof sv.createdAt === 'number') ? sv.createdAt : now,
      updatedAt: (sv && typeof sv.updatedAt === 'number') ? sv.updatedAt : now,
      messages: pmsgs
    };
  });

  /* 📋 결과물 방 — 로컬 큐레이션: 회의실에서 찍어 둔 핀(pins) + 결과물 방에서 보낸 지시(sent) + 서버 결과 행 */
  var savedRes = (s.results && typeof s.results === 'object') ? s.results : {};
  var resPins = [];
  (Array.isArray(savedRes.pins) ? savedRes.pins : []).forEach(function (p) {
    if (!p || typeof p !== 'object' || typeof p.text !== 'string' || !p.text) return;
    resPins.push({
      id: String(p.id || uid()), kind: p.kind === 'user' ? 'user' : 'speech', name: String(p.name || ''),
      memberId: p.memberId ? String(p.memberId) : undefined, tag: p.tag ? String(p.tag) : '',
      color: p.color ? String(p.color) : '', text: p.text, time: typeof p.time === 'number' ? p.time : now,
      mine: !!p.mine, seq: typeof p.seq === 'number' ? p.seq : null,
      pinnedAt: typeof p.pinnedAt === 'number' ? p.pinnedAt : now
    });
  });
  var resSent = [];
  (Array.isArray(savedRes.sent) ? savedRes.sent : []).forEach(function (x) {
    if (!x || typeof x !== 'object' || typeof x.text !== 'string' || !x.text) return;
    resSent.push({
      id: String(x.id || uid()), clientId: x.clientId ? String(x.clientId) : undefined,
      text: x.text, name: x.name ? String(x.name) : '', time: typeof x.time === 'number' ? x.time : now,
      seq: typeof x.seq === 'number' ? x.seq : null
    });
  });
  var resHidden = {};
  if (savedRes.hidden && typeof savedRes.hidden === 'object') {
    Object.keys(savedRes.hidden).forEach(function (k) { if (savedRes.hidden[k]) resHidden[String(k)] = 1; });
  }
  var resultsData = { pins: resPins, sent: resSent, hidden: resHidden };

  /* 자료함 메모·링크 (이 브라우저 localStorage) */
  var memos = [];
  (Array.isArray(s.memos) ? s.memos : []).forEach(function (mm) {
    if (!mm || typeof mm !== 'object') return;
    if (typeof mm.text !== 'string' && typeof mm.title !== 'string') return;
    memos.push({
      id: String(mm.id || uid()), roomId: String(mm.roomId || SHARED_ROOM_ID),
      title: String(mm.title || ''), text: String(mm.text || ''),
      createdAt: typeof mm.createdAt === 'number' ? mm.createdAt : now
    });
  });

  var resultsRoomObj = {
    id: RESULTS_ROOM_ID, title: RESULTS_ROOM_TITLE, topic: '', shared: false, results: true, virtual: true,
    createdAt: now, updatedAt: now, messages: []
  };

  var rooms = [resultsRoomObj, sharedRoom].concat(localRooms).concat(pairRooms);

  /* v6 기본 시작 방은 📋 결과물. 이전 버전 저장소는 한 번 결과물로 옮겨 준다. */
  var cur = RESULTS_ROOM_ID;
  if (isV6 && typeof s.currentRoomId === 'string') {
    for (var ci = 0; ci < rooms.length; ci++) { if (rooms[ci].id === s.currentRoomId) cur = s.currentRoomId; }
  }

  var lastReadAt = {};
  if (s.lastReadAt && typeof s.lastReadAt === 'object') {
    Object.keys(s.lastReadAt).forEach(function (k) {
      if (typeof s.lastReadAt[k] === 'number' && isFinite(s.lastReadAt[k])) lastReadAt[k] = s.lastReadAt[k];
    });
  }
  if (!isV6) {
    /* 첫 v6 진입: 지금 있는 방들은 읽음 처리해 과거 기록이 빨간 배지로 쏟아지지 않게 */
    rooms.forEach(function (r) { lastReadAt[r.id] = now; });
  }

  var profileName = '';
  if (typeof s.profileName === 'string' && s.profileName.trim()) profileName = s.profileName.trim().slice(0, 40);
  else if (st && typeof st.profileName === 'string' && st.profileName.trim()) profileName = st.profileName.trim().slice(0, 40);

  var lastActivity = {};
  if (s.lastActivity && typeof s.lastActivity === 'object') {
    DEFAULT_MEMBERS.forEach(function (d) {
      var v = s.lastActivity[d.id];
      if (typeof v === 'number' && isFinite(v) && v > 0) lastActivity[d.id] = v;
    });
  }
  var topicRowSeqs = {};
  if (s.topicRowSeqs && typeof s.topicRowSeqs === 'object') {
    Object.keys(s.topicRowSeqs).forEach(function (k) {
      var seq = Number(k);
      if (isFinite(seq) && seq > 0 && typeof s.topicRowSeqs[k] === 'string') topicRowSeqs[String(Math.floor(seq))] = s.topicRowSeqs[k];
    });
  }
  /* v7.0: 이 기기에서 명시적으로 삭제·이름 변경한 주제 방 제목(서버 행으로 되살아나지 않게) */
  var deletedTopicTitles = [];
  if (Array.isArray(s.deletedTopicTitles)) {
    s.deletedTopicTitles.forEach(function (t) {
      if (typeof t === 'string' && t.replace(/\s+/g, ' ').trim()) deletedTopicTitles.push(t.replace(/\s+/g, ' ').trim().slice(0, 40));
    });
  }
  /* v7.2: question_id → 부모 질문 방 라벨(서버 question_id 답글이 어느 방인지 기억) */
  var qidRooms = {};
  if (s.qidRooms && typeof s.qidRooms === 'object') {
    Object.keys(s.qidRooms).forEach(function (q) {
      if (q && typeof s.qidRooms[q] === 'string' && s.qidRooms[q].trim()) qidRooms[String(q)] = s.qidRooms[q].replace(/\s+/g, ' ').trim().slice(0, 40);
    });
  }

  return {
    version: 6, rooms: rooms, currentRoomId: cur, members: members, settings: settings,
    clearedBeforeSeq: (typeof s.clearedBeforeSeq === 'number' && s.clearedBeforeSeq > 0) ? Math.floor(s.clearedBeforeSeq) : 0,
    profileName: profileName, lastActivity: lastActivity, topicRowSeqs: topicRowSeqs,
    deletedTopicTitles: deletedTopicTitles, qidRooms: qidRooms,
    results: resultsData, lastReadAt: lastReadAt, memos: memos
  };
}

function saveState() {
  /* 공용 방 대화는 서버 공용 기록이 원본이라 저장하지 않는다.
     주제별 단톡방 대화는 이 브라우저에만 저장한다. */
  try {
    var copy = {
      version: 6,
      rooms: state.rooms.filter(function (r) { return !r.results; }).map(function (r) {
        return {
          id: r.id, title: r.title, topic: r.topic, shared: !!r.shared,
          pair: r.pair ? r.pair.slice() : undefined, pairRoom: !!r.pairRoom,
          createdAt: r.createdAt, updatedAt: r.updatedAt,
          clearedBeforeSeq: r.clearedBeforeSeq || undefined,
          messages: r.shared ? [] : (r.messages || []).map(function (m) {
            var c = {};
            for (var k in m) { if (Object.prototype.hasOwnProperty.call(m, k)) c[k] = m[k]; }
            return c;
          })
        };
      }),
      currentRoomId: state.currentRoomId,
      members: state.members,
      settings: state.settings,
      clearedBeforeSeq: state.clearedBeforeSeq || 0,
      profileName: state.profileName || '',
      lastActivity: state.lastActivity || {},
      topicRowSeqs: state.topicRowSeqs || {},
      deletedTopicTitles: state.deletedTopicTitles || [],
      qidRooms: state.qidRooms || {},
      results: state.results || { pins: [], sent: [], hidden: {} },
      lastReadAt: state.lastReadAt || {},
      memos: state.memos || []
    };
    localStorage.setItem(LS_KEY, JSON.stringify(copy));
  } catch (e) { /* 저장 실패는 조용히 무시 */ }
}
var saveTimer = null;
function saveSoon() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(function () { saveState(); }, 220);
}

function sharedRoom() {
  for (var i = 0; i < state.rooms.length; i++) {
    if (state.rooms[i].shared || state.rooms[i].id === SHARED_ROOM_ID) return state.rooms[i];
  }
  var r = { id: SHARED_ROOM_ID, title: SHARED_ROOM_TITLE, topic: '', shared: true, createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
  state.rooms.unshift(r);
  return r;
}

function findRoom(id) {
  for (var i = 0; i < state.rooms.length; i++) { if (state.rooms[i].id === id) return state.rooms[i]; }
  return null;
}

function resultsRoom() {
  for (var i = 0; i < state.rooms.length; i++) {
    if (state.rooms[i].results) return state.rooms[i];
  }
  return null;
}

function currentRoom() {
  for (var i = 0; i < state.rooms.length; i++) {
    if (state.rooms[i].id === state.currentRoomId) return state.rooms[i];
  }
  var r = resultsRoom() || sharedRoom();
  state.currentRoomId = r.id;
  return r;
}

function makeTopicRoom(title) {
  title = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 40) || '새 채팅방';
  forgetDeletedTopicTitle(title); /* v7.0: 삭제했던 제목으로 다시 만들면 서버 행을 다시 받는다 */
  var room = { id: uid(), title: title, topic: title, shared: false, createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
  state.rooms.splice(2, 0, room); /* [결과물, AI 회의실] 뒤에 주제 방 */
  return room;
}
function makeRoom(title) { return makeTopicRoom(title); }

/* ============================================================
 * 📋 결과물 방 — 큐레이션 피드
 *  1) 서버 공용 기록에서 ‘결과 행’만 골라 보여준다(isResultServerRow)
 *  2) 결과물 방에서 병찬 님이 보낸 지시(+그 지시에 대한 직접 답)
 *  3) AI 회의실에서 ‘결과물로 보내기’로 이 브라우저에 찍어 둔 핀(pin)
 *  서버 기록은 읽기만 하고 절대 바꾸지 않는다.
 * ============================================================ */
var allServerRows = {}; /* seq -> 서버 행(읽기 전용 원본 캐시). 결과물 방 필터는 이 원본만 본다. */
function rememberServerRows(rows) {
  if (!Array.isArray(rows)) return;
  rows.forEach(function (r) { if (r && typeof r.seq === 'number') allServerRows[String(r.seq)] = r; });
}
function isTopicRowSeq(seq) {
  return !!(state && state.topicRowSeqs && state.topicRowSeqs[String(seq)]);
}
/* 결과물 방에 뜨는 ‘결과 행’ 판정 규칙
 *  - 주제 방에서 생긴 행(topicRowSeqs 등록 또는 [단톡방 주제: …] 접두어)은 제외
 *  - 멤버가 쓴 글만(병찬 님 등 사람이 쓴 글은 제외), pending/짧은 잡담(30자 미만)은 제외
 *  - 잡담·테스트·폴링·점검 얘기는 제외
 *  - 명시 태그: [결과] [결과물] [최종] [최종 결론] [최종 보고] [완료 보고] [배포 완료]
 *  - 완료 보고 표현: ‘완료 보고’, ‘배포·검증 완료’, ‘배포 완료’, ‘작업 완료’, ‘최종 결론 정리/공유/보고’
 *  - ‘정리해놨어요/배치 완료’ 같은 납품 알림 표현
 *  - 단, 미래형(‘올리겠습니다·하겠습니다·예정·진행 중·하고 있어’)은 태그가 있을 때만 인정 */
var RESULT_TAG_RE = /(^|\s)\[(결과|결과물|최종|최종\s*결론|최종\s*보고|완료\s*보고|배포\s*완료)\]/;
var RESULT_PHRASE_RE = /(완료\s*보고|배포\s*[·・,\s]?\s*검증\s*완료|배포\s*완료|작업\s*완료|최종\s*결론\s*(카드|정리|공유|보고))/;
var RESULT_DELIVER_RE = /((정리|배치|등록|매핑|반영|업로드)\s*(해\s*놨어요|해\s*놓았|해\s*뒀어요|해\s*두었|완료했|완료))/;
var RESULT_FUTURE_RE = /(올리겠습니다|올리겠|올릴게|올려줘|올려\s*줘|드리겠습니다|하겠습니다|할게요|예정|진행\s*중|하고\s*있|시작합니다|곧\s|보내겠|남기겠|작업할게|점검할게|해줘|해\s*줘|보고해|점검해|확인해줘)/;
var RESULT_NOISE_RE = /(연동\s*테스트|테스트예요|테스트야|테스트\s*중|(^|\s)test\b|(^|\s)핑($|[\s!.?])|ping\b|점검\s*중|확인해\s*봤는데)/i;
function isResultServerRow(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.status === 'pending') return false;
  /* v7.2: 예약 방 '결과물'/'results' 로 명시된 서버 행(room 필드 또는 [단톡방 주제: 결과물] 접두어)은 결과물 방 행이다(주제 방을 새로 만들지 않는다). */
  var reserved = reservedRoomKind(explicitRoomLabel(row));
  if (reserved === 'results') {
    if (rowAuthor(row).kind !== 'member') return false;
    return !!String(row.text == null ? '' : row.text).trim();
  }
  if (reserved === 'shared') return false; /* 'AI 회의실'/'shared' 행은 결과물이 아니다 */
  if (isTopicRowSeq(row.seq)) return false;
  if (topicPrefixTitle(row.text)) return false;
  if (oneOnOnePrefixOf(row.text)) return false; /* v6.8: 1:1 방 행은 결과물 방에 넣지 않는다 */
  var author = rowAuthor(row);
  if (author.kind !== 'member') return false;
  var text = String(row.text == null ? '' : row.text).trim();
  if (!text) return false;
  var tagged = RESULT_TAG_RE.test(text);
  if (tagged) return true; /* [결과] 등 명시 태그가 있으면 결과로 인정 */
  if (text.length < 30) return false;
  if (/^@/.test(text)) return false; /* @피클 … 처럼 지시·배분하는 글은 결과가 아니다 */
  if (RESULT_NOISE_RE.test(text)) return false;
  if (RESULT_FUTURE_RE.test(text)) return false;
  if (RESULT_PHRASE_RE.test(text)) return true;
  if (RESULT_DELIVER_RE.test(text)) return true;
  return false;
}
function pinToMessage(p) {
  if (p.kind === 'user') {
    return { id: 'p' + p.id, type: 'user', text: p.text, name: p.name || myName(), mine: !!p.mine, time: p.time, resultKind: 'pin', pinId: p.id, seq: p.seq || undefined };
  }
  return {
    id: 'p' + p.id, type: 'speech', memberId: p.memberId || 'guest', name: p.name || '멤버', tag: p.tag || '',
    color: p.color || '#6B7A89', text: p.text, source: 'api', time: p.time, resultKind: 'pin', pinId: p.id, seq: p.seq || undefined
  };
}
var resultsSig = '';
function rebuildResultsRoom() {
  var room = resultsRoom();
  if (!room) return false;
  if (!state.results) state.results = { pins: [], sent: [], hidden: {} };
  var res = state.results;
  var hidden = res.hidden || {};
  var items = [];
  var seenSeq = {};
  var seqKeys = Object.keys(allServerRows);

  /* 1) 서버 공용 기록의 결과 행 */
  seqKeys.forEach(function (k) {
    var row = allServerRows[k];
    if (!row || hidden[k]) return;
    if (!isResultServerRow(row)) return;
    seenSeq[k] = true;
    var m = serverRowToMessage(row);
    if (m.text) m.text = stripRoutingPrefixes(m.text); /* v7.2: 예약 방 행의 [단톡방 주제: 결과물] 접두어 제거 */
    m.resultKind = 'result';
    if (!m.id) m.id = 's' + row.seq;
    items.push({ t: m.time || 0, seq: row.seq, order: 1, msg: m });
  });

  /* 2) 회의실에서 찍어 둔 핀 */
  var pinnedSeqs = {};
  (res.pins || []).forEach(function (p) {
    if (p.seq !== null && p.seq !== undefined) {
      var pk = String(p.seq);
      if (seenSeq[pk] || hidden[pk] || pinnedSeqs[pk]) return;
      pinnedSeqs[pk] = true;
    }
    var pm = pinToMessage(p);
    items.push({ t: p.time || p.pinnedAt || 0, seq: (typeof p.seq === 'number' ? p.seq : 0), order: 2, msg: pm });
  });

  /* 3) 결과물 방에서 보낸 지시 + 그 지시에 대한 직접 답(다음 사람 발화 전까지의 멤버 행) */
  var humanSeqs = [];
  seqKeys.forEach(function (k) {
    var r = allServerRows[k];
    if (r && typeof r.seq === 'number' && rowAuthor(r).kind === 'user') humanSeqs.push(r.seq);
  });
  humanSeqs.sort(function (a, b) { return a - b; });
  var sentList = (res.sent || []).slice().sort(function (a, b) { return (a.time || 0) - (b.time || 0); });
  sentList.forEach(function (s) {
    var mineMsg = {
      id: 'c' + (s.clientId || s.id), type: 'user', text: s.text, name: s.name || myName(), mine: true,
      time: s.time, clientId: s.clientId, resultKind: 'mine'
    };
    if (typeof s.seq === 'number') mineMsg.seq = s.seq;
    items.push({ t: s.time || 0, seq: (typeof s.seq === 'number' ? s.seq : 0), order: 3, msg: mineMsg });
    if (typeof s.seq !== 'number') return;
    var nextHuman = null;
    for (var h = 0; h < humanSeqs.length; h++) { if (humanSeqs[h] > s.seq) { nextHuman = humanSeqs[h]; break; } }
    seqKeys.forEach(function (k) {
      var row = allServerRows[k];
      if (!row || typeof row.seq !== 'number') return;
      if (row.seq <= s.seq) return;
      if (nextHuman !== null && row.seq >= nextHuman) return;
      if (seenSeq[k] || isTopicRowSeq(row.seq)) return;
      if (rowAuthor(row).kind !== 'member') return;
      var rm = serverRowToMessage(row);
      rm.resultKind = 'reply';
      if (!rm.id) rm.id = 's' + row.seq;
      items.push({ t: rm.time || 0, seq: row.seq, order: 4, msg: rm });
    });
  });

  items.sort(function (a, b) { return (a.t - b.t) || (a.seq - b.seq) || (a.order - b.order); });
  var used = {};
  var messages = [];
  items.forEach(function (it) {
    if (used[it.msg.id]) return;
    used[it.msg.id] = true;
    messages.push(it.msg);
  });
  var sig = JSON.stringify(messages.map(function (m) { return [m.id, m.type, m.memberId || m.name || '', m.text, m.time, m.resultKind || '']; }));
  if (sig === resultsSig) return false;
  resultsSig = sig;
  room.messages = messages;
  var maxT = 0;
  messages.forEach(function (m) { if (m.time > maxT) maxT = m.time; });
  if (maxT) room.updatedAt = maxT;
  return true;
}
function pinMessage(m) {
  if (!m || !state.results) return false;
  var pins = state.results.pins;
  if (typeof m.seq === 'number') {
    for (var i = 0; i < pins.length; i++) { if (pins[i].seq === m.seq) return false; }
  }
  var text = m.text || '';
  if (m.type === 'conclusion') {
    var c = m.conclusion || {};
    text = '최종 결론 — ' + (c.summary || '');
    (c.decisions || []).forEach(function (d) { text += '\n· ' + d; });
    (c.checklist || []).forEach(function (d) { text += '\n☐ ' + d; });
  }
  if (!text) return false;
  pins.push({
    id: uid(), kind: m.type === 'user' ? 'user' : 'speech', name: m.name || '',
    memberId: m.memberId, tag: m.tag || '', color: m.color || '', text: text,
    time: m.time || Date.now(), mine: !!m.mine, seq: (typeof m.seq === 'number') ? m.seq : null, pinnedAt: Date.now()
  });
  saveState();
  return true;
}
function unpinMessage(pinId) {
  if (!state.results) return false;
  var pins = state.results.pins;
  for (var i = 0; i < pins.length; i++) {
    if (pins[i].id === pinId) { pins.splice(i, 1); saveState(); return true; }
  }
  return false;
}

/* ---------- 읽음 추적 · 빨간 배지 ---------- */
function markRead(roomId) {
  if (!roomId) return;
  if (!state.lastReadAt) state.lastReadAt = {};
  var now = Date.now();
  if (Math.abs(now - (state.lastReadAt[roomId] || 0)) > 1200) { state.lastReadAt[roomId] = now; saveSoon(); }
}
function unreadCount(room) {
  if (!room || room.id === state.currentRoomId) return 0;
  var since = (state.lastReadAt && state.lastReadAt[room.id]) || 0;
  var n = 0;
  (room.messages || []).forEach(function (m) {
    if (!m || (m.type !== 'user' && m.type !== 'speech')) return;
    if (m.mine) return;
    if (isPlaceholderMessage(m)) return; /* v7.2: pending 자리표시자('답을 기다리고 있어요…')·'연결 전' 상태 말풍선은 안읽음 배지에서 제외 */
    var t = messageTimeOf(m);
    if (t > since) n++;
  });
  return n;
}
/* ---------- v6.9: 메시지 표시 시각 · 정렬 · 사이드바 최신 메시지 ----------
   - 답을 기다리던 대기 말풍선(pending)은 답이 오면 같은 버블이 실제 답으로 바뀐다.
   - 그때 답이 도착한 시각(answeredAt)을 메시지 시각으로 삼아, 사이드바 미리보기·시각·
     안읽음 배지·방 안 정렬이 모두 ‘실제 대화가 오간 순서’를 따르게 한다. */
function isPlaceholderMessage(m) {
  if (!m) return false;
  if (m.pendingQuestionId) return true;
  if (m.type === 'speech' && m.source === 'offline') return true; /* ‘연결 전이에요.’ 같은 상태 말풍선 */
  return m.type === 'speech' && /^답을 기다리고 있어요/.test(String(m.text || ''));
}
function messageTimeOf(m) {
  if (!m) return 0;
  if (typeof m.answeredAt === 'number' && isFinite(m.answeredAt)) return m.answeredAt;
  if (typeof m.time === 'number' && isFinite(m.time)) return m.time;
  return 0;
}
function messageSeqOf(m) {
  if (!m) return 0;
  if (typeof m.seq === 'number' && isFinite(m.seq)) return m.seq;
  if (typeof m.afterSeq === 'number' && isFinite(m.afterSeq)) return m.afterSeq + 0.5;
  return 0;
}
function compareRoomMessages(a, b) {
  var ta = messageTimeOf(a), tb = messageTimeOf(b);
  if (ta !== tb) return ta - tb;
  return messageSeqOf(a) - messageSeqOf(b);
}
function sortRoomMessages(room) {
  if (room && Array.isArray(room.messages)) room.messages.sort(compareRoomMessages);
}
/* 사이드바 미리보기·시각이 참조하는 ‘실제 표시 가능한 최신 메시지’.
   - 대화 메시지(user·speech·conclusion)만 본다.
   - 대기 자리표시자는 실제 메시지가 하나라도 있으면 건너뛴다(자리표시자뿐이면 그것을 보여 준다).
   - 배열 순서가 아니라 시각(answeredAt || time) 오름차순 → 동시각이면 seq 순으로 정렬해 마지막을 고른다. */
function latestDisplayMessage(room) {
  var ms = (room && room.messages) || [];
  var shown = [];
  for (var i = 0; i < ms.length; i++) {
    var m = ms[i];
    if (m && (m.type === 'user' || m.type === 'speech' || m.type === 'conclusion')) shown.push(m);
  }
  if (!shown.length) return null;
  var real = shown.filter(function (m) { return !isPlaceholderMessage(m); });
  var pool = (real.length ? real : shown).slice().sort(compareRoomMessages);
  return pool[pool.length - 1] || null;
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
  return state.members.some(function (m) { return memberStatus(m.id) === '연결됨'; });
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

/* AI 답변의 가벼운 마크다운을 안전하게(전부 esc 후 우리 태그만) 그린다. */
function trimUrlTail(u) {
  var trail = '';
  for (;;) {
    var m = /&(quot|#39|gt|lt);$/.exec(u);
    if (m) { trail = m[0] + trail; u = u.slice(0, -m[0].length); continue; }
    if (/[.,;:!?)\]]$/.test(u)) { trail = u.slice(-1) + trail; u = u.slice(0, -1); continue; }
    break;
  }
  return [u, trail];
}
function mdInline(raw) {
  var out = '';
  var parts = String(raw == null ? '' : raw).split(/(`[^`\n]+`)/g);
  parts.forEach(function (part) {
    if (/^`[^`\n]+`$/.test(part)) { out += '<code>' + esc(part.slice(1, -1)) + '</code>'; return; }
    var s = esc(part).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/https?:\/\/[^\s<>"']+/g, function (u) {
      var t = trimUrlTail(u);
      if (!t[0]) return t[1];
      return '<a href="' + t[0] + '" target="_blank" rel="noopener noreferrer">' + t[0] + '</a>' + t[1];
    });
    out += s;
  });
  return out;
}
function renderRichText(text) {
  return String(text == null ? '' : text).split('\n').map(function (line) {
    var h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    if (h) return '<strong class="md-h">' + mdInline(h[1]) + '</strong>';
    if (/^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) return '<span class="md-hr" aria-hidden="true"></span>';
    var q = /^\s{0,3}>\s?(.*)$/.exec(line);
    if (q) return '<span class="md-q">' + mdInline(q[1]) + '</span>';
    return mdInline(line);
  }).join('\n');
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

var streamEl, streamInnerEl, composerInput, sendBtnEl, meetingBarEl, mentionPopupEl, plusMenuEl, plusFileBtnEl, plusMeetingBtnEl;
var statusLineEl, avatarStackEl, memberCountEl, roomListEl, roomHeadingTextEl, newMsgPillEl, backBtnEl, headerClearBtnEl;
var settingsDrawerEl, settingsScrimEl;
var newRoomScrimEl, toastEl, modalScrimEl, day;
var drawerSheetEl, drawerScrimEl, drawerBodyEl, drawerBtnEl, attachInputEl, attachBtnEl;
var searchBtnEl, searchBarEl, searchInputEl, searchCountEl, sideSearchInputEl;
var replyBarEl, replyToLabelEl, replySnipEl;

function cacheEls() {
  streamEl = $('#stream');
  streamInnerEl = $('#streamInner');
  composerInput = $('#composerInput');
  sendBtnEl = $('#sendBtn');
  mentionPopupEl = $('#mentionPopup');
  plusMenuEl = $('#plusMenu');
  plusFileBtnEl = $('#plusFileBtn');
  plusMeetingBtnEl = $('#plusMeetingBtn');
  meetingBarEl = $('#meetingBar');
  statusLineEl = $('#statusLine');
  avatarStackEl = $('#avatarStack');
  memberCountEl = $('#memberCount');
  roomHeadingTextEl = $('#roomHeadingText');
  newMsgPillEl = $('#newMsgPill');
  backBtnEl = $('#backBtn');
  headerClearBtnEl = $('#headerClearBtn');
  roomListEl = $('#roomList');
  settingsDrawerEl = $('#settingsDrawer');
  settingsScrimEl = $('#settingsScrim');
  newRoomScrimEl = $('#newRoomScrim');
  drawerSheetEl = $('#drawerSheet');
  drawerScrimEl = $('#drawerScrim');
  drawerBodyEl = $('#drawerBody');
  drawerBtnEl = $('#drawerBtn');
  attachInputEl = $('#attachInput');
  attachBtnEl = $('#attachBtn');
  searchBtnEl = $('#searchBtn');
  searchBarEl = $('#searchBar');
  searchInputEl = $('#searchInput');
  searchCountEl = $('#searchCount');
  sideSearchInputEl = $('#sideSearchInput');
  replyBarEl = $('#replyBar');
  replyToLabelEl = $('#replyToLabel');
  replySnipEl = $('#replySnip');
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
    navPushLayer('modal:confirm');
  });
}
function closeConfirm(ok, fromHistory) {
  var r = confirmResolve;
  confirmResolve = null;
  if (modalScrimEl) modalScrimEl.classList.remove('show');
  setTimeout(function () { if (modalScrimEl) modalScrimEl.hidden = true; }, 160);
  if (!fromHistory && r !== null) navRequestBack('modal:confirm');
  if (r) r(!!ok);
}

/* ============================================================
 * 10. 렌더링
 * ============================================================ */

function isMobileView() {
  try { return window.matchMedia('(max-width: 768px)').matches; } catch (e) { return window.innerWidth <= 768; }
}

function renderAll() {
  renderHeader();
  renderStream({ forceBottom: true });
  renderComposerArea();
  renderRooms();
  hideNewMsgPill();
  closeMentionPopup();
  closePlusMenu();
}

function renderHeader() {
  var room = currentRoom();
  var isResults = !!room.results;
  var isPair = !!(room.pairRoom && room.pair && room.pair.length);
  var visMembers = isPair ? state.members.filter(function (m) { return room.pair.indexOf(m.id) !== -1; }) : state.members;
  memberCountEl.textContent = isResults ? '' : String(isPair ? room.pair.length : (state.members.length + 1));
  if (roomHeadingTextEl) roomHeadingTextEl.textContent = (room && room.title) ? room.title : '새 채팅방';
  statusLineEl.innerHTML = visMembers.map(function (m) {
    var pm = presenceMeta(m.id);
    return '<span class="st st-' + pm.cls + '" data-presence="' + presenceOf(m.id) + '">' + esc(m.name) + ' · ' + pm.label + '</span>';
  }).join('');
  if (avatarStackEl) {
    avatarStackEl.innerHTML = visMembers.map(function (m) {
      var pm = presenceMeta(m.id);
      return '<span class="stack-ava' + (pm.awake ? '' : ' off') + '" style="background:' + hexToRgba(m.color, 0.22) + ';color:' + m.color + ';" title="' + esc(m.name + ' · ' + pm.label) + '">' + esc(initial(m.name)) + '</span>';
    }).join('') + '<span class="stack-ava me" title="나">나</span>';
  }
  document.title = (room && room.title) ? room.title : '채팅';
}

function welcomeHtml() {
  var room = currentRoom();
  if (room.results) {
    return '<div class="room-empty">' +
      '<h2>결과물</h2>' +
      '<p>AI 팀이 보내는 최종 결과만 여기 모여요.<br>진행 상황은 <b>AI 회의실</b>에 있어요.</p>' +
      '<p class="empty-sub">AI 회의실에서 글에 <b>결과물로 보내기</b>를 누르면 여기에도 모입니다.</p>' +
      '</div>' +
      '<div class="date-pill">' + fmtDateKorean(room.createdAt) + '</div>';
  }
  var html = '<div class="date-pill">' + fmtDateKorean(room.createdAt) + '</div>';
  if (room.pairRoom) {
    html += '<div class="room-intro topic"><b>' + esc(room.title || '') + '</b> 1:1 방</div>';
  } else if (room.shared) {
    html += '<div class="room-intro"><b>AI 회의실</b> · AI 4인방이 이야기하고 QA · 더블체크 · 진행 상황을 주고받는 방이에요. 최종 결과는 <b>결과물</b> 방에 모여요.</div>';
  } else {
    html += '<div class="room-intro topic"><b>' + esc(room.title || '') + '</b> 주제 방</div>';
  }
  return html;
}

/* ---------- 메시지 묶음 그리기 (같은 보낸 사람 · 같은 분) ---------- */
var GROUP_WINDOW_MS = 60 * 1000;
function dateKeyOf(ts) { var d = new Date(ts || 0); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
function senderKeyOf(m) {
  if (!m) return '';
  if (m.type === 'user') return 'u:' + (m.mine ? 'me' : normAuthorName(m.name || 'user'));
  if (m.type === 'speech') return 'm:' + (m.memberId || normAuthorName(m.name || ''));
  return '';
}
function msgActionsHtml(m, room) {
  if (!m || m.welcome) return '';
  var out = '<span class="msg-actions">';
  out += '<button type="button" data-act="copy" title="텍스트 복사">복사</button>';
  if (m.type === 'user' || m.type === 'speech') out += '<button type="button" data-act="reply" title="이 메시지에 답장">답장</button>';
  if (room.shared) out += '<button type="button" class="pin" data-act="pin" title="결과물 방에 보내기">결과물로 보내기</button>';
  if (room.results && m.resultKind === 'pin') out += '<button type="button" class="unpin" data-act="unpin" title="결과물 방에서 빼기">결과물에서 빼기</button>';
  out += '</span>';
  return out;
}
function bubbleAttrs(m) {
  var a = ' data-mid="' + esc(m.id || '') + '"';
  if (typeof m.seq === 'number') a += ' data-seq="' + m.seq + '"';
  return a;
}
function resultLinkHtml(m) {
  if (!m || (m.resultKind !== 'result' && m.resultKind !== 'reply') || typeof m.seq !== 'number') return '';
  return '<button type="button" class="result-link" data-act="view" data-seq="' + m.seq + '">AI 회의실 원문 보기</button>';
}
function renderGroup(group, room) {
  var first = group[0];
  if (first.type === 'user') {
    var out = '<div class="msg-group me" data-member="user">' +
      '<div class="group-body">' +
      '<div class="msg-head me-head"><span class="msg-name user-name">' + esc(first.name || myName()) + '</span>' + (first.mine ? '<span class="me-tag">나</span>' : '') + '</div>';
    for (var i = 0; i < group.length; i++) {
      var m = group[i];
      var last = i === group.length - 1;
      out += '<div class="bubble-line me-line' + (i === 0 ? ' first' : '') + '"' + bubbleAttrs(m) + '>' +
        (last ? '<span class="msg-time">' + fmtKoreanTime(m.time) + '</span>' : '') +
        '<div class="bubble me-bubble' + (i === 0 ? ' has-tail' : '') + '">' + renderBubbleContent(m) + '</div>' +
        msgActionsHtml(m, room) +
        '</div>';
    }
    out += resultLinkHtml(first);
    out += '</div></div>';
    return out;
  }
  var color = first.color || '#6B7A89';
  var isApi = first.source === 'api';
  var label = first.welcome ? '안내' : (first.pendingQuestionId ? '답 대기 중' : (isApi ? '응답' : '연결 전'));
  var labelCls = (isApi || first.welcome) ? 'lbl' : 'lbl demo';
  var out2 = '<div class="msg-group ai" data-member="' + esc(first.memberId || 'ai') + '">' +
    '<div class="ava-col"><div class="avatar-sq" style="background:' + hexToRgba(color, 0.16) + ';color:' + color + ';border-color:' + hexToRgba(color, 0.42) + '">' + esc(initial(first.name)) + '</div></div>' +
    '<div class="group-body">' +
    '<div class="msg-head"><span class="msg-name">' + esc(first.name || '') + '</span><span class="' + labelCls + '">' + label + '</span>' +
    (first.tag ? '<span class="msg-tag">' + esc(first.tag) + '</span>' : '') + '</div>';
  for (var k = 0; k < group.length; k++) {
    var mm = group[k];
    var lastK = k === group.length - 1;
    out2 += '<div class="bubble-line ai-line' + (k === 0 ? ' first' : '') + '"' + bubbleAttrs(mm) + '>' +
      '<div class="bubble ai-bubble' + (k === 0 ? ' has-tail' : '') + '">' + renderBubbleContent(mm) + '</div>' +
      (lastK ? '<span class="msg-time">' + fmtKoreanTime(mm.time) + '</span>' : '') +
      msgActionsHtml(mm, room) +
      '</div>';
  }
  out2 += resultLinkHtml(first);
  out2 += '</div></div>';
  return out2;
}

function typingGroupHtml(member) {
  var color = member.color || '#6B7A89';
  var pm = presenceMeta(member.id);
  var labelCls = (pm.cls === 'busy' || pm.cls === 'ok') ? 'lbl' : 'lbl demo';
  return '<div class="msg-group ai typing" data-member="' + esc(member.id) + '">' +
    '<div class="ava-col"><div class="avatar-sq" style="background:' + hexToRgba(color, 0.16) + ';color:' + color + ';border-color:' + hexToRgba(color, 0.42) + '">' + esc(initial(member.name)) + '</div></div>' +
    '<div class="group-body"><div class="msg-head"><span class="msg-name">' + esc(member.name) + '</span><span class="' + labelCls + '">' + (pm.awake ? pm.label : '응답 준비 중') + '</span>' +
    (member.tag ? '<span class="msg-tag">' + esc(member.tag) + '</span>' : '') + '</div>' +
    '<div class="bubble-line ai-line first"><div class="bubble ai-bubble has-tail typing-bubble"><span class="tdots"><i></i><i></i><i></i></span></div></div></div></div>';
}

function conclusionModeText(c) {
  var meta = (c && c.meta) || {};
  var out = [];
  if (meta.rounds) out.push(meta.rounds + '라운드');
  out.push('백엔드 연결');
  return out.join(' · ');
}

function conclusionHtml(m) {
  var c = m.conclusion || {};
  var author = m.authorName || '자비스';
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
  var pinBtn = currentRoom().shared
    ? '<button type="button" class="btn-white" data-action="pin-msg" data-mid="' + esc(m.id || '') + '">결과물로 보내기</button>'
    : '';
  return '<article class="conclusion-card" id="conclusionCard" data-testid="conclusion-card" data-mid="' + esc(m.id || '') + '">' +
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
    '<button type="button" class="btn-yellow" id="cardCopyBoardBtn" data-action="copy-board">협업 보드 행 복사</button>' +
    '<button type="button" class="btn-white" id="cardCopyMdBtn" data-action="copy-md">마크다운 회의록 복사</button>' +
    pinBtn +
    '<span class="cc-mode">' + esc(conclusionModeText(c)) + '</span>' +
    '</div>' +
    '</article>';
}

function buildStreamHtml(room) {
  var msgs = room.messages || [];
  var html = '';
  var i = 0;
  var lastDate = '';
  while (i < msgs.length) {
    var m = msgs[i];
    if (!m) { i++; continue; }
    if (m.type === 'system') { html += '<div class="sys-line"><span>' + esc(m.text) + '</span></div>'; i++; continue; }
    if (m.type === 'round') { html += '<div class="round-divider"><span>라운드 ' + m.round + ' · ' + esc(m.label || '') + '</span></div>'; i++; continue; }
    if (m.type === 'conclusion') {
      var dkC = dateKeyOf(m.time);
      if (dkC !== lastDate) { html += '<div class="date-pill">' + fmtDateKorean(m.time) + '</div>'; lastDate = dkC; }
      html += conclusionHtml(m);
      i++;
      continue;
    }
    if (m.type === 'user' || m.type === 'speech') {
      var dk = dateKeyOf(m.time);
      if (dk !== lastDate) { html += '<div class="date-pill">' + fmtDateKorean(m.time) + '</div>'; lastDate = dk; }
      var key = senderKeyOf(m);
      var minute = Math.floor((m.time || 0) / GROUP_WINDOW_MS);
      var group = [m];
      var j = i + 1;
      while (j < msgs.length) {
        var n = msgs[j];
        if (!n || (n.type !== 'user' && n.type !== 'speech')) break;
        if (senderKeyOf(n) !== key) break;
        if (Math.floor((n.time || 0) / GROUP_WINDOW_MS) !== minute) break;
        if (dateKeyOf(n.time) !== dk) break;
        group.push(n); j++;
      }
      html += renderGroup(group, room);
      i = j;
      continue;
    }
    i++;
  }
  return html;
}

function isNearBottom() {
  if (!streamEl) return true;
  return (streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight) < 180;
}
function showNewMsgPill() { if (newMsgPillEl) newMsgPillEl.hidden = false; }
function hideNewMsgPill() { if (newMsgPillEl) newMsgPillEl.hidden = true; }

function renderStream(opts) {
  opts = opts || {};
  if (!streamEl || !streamInnerEl) return;
  var room = currentRoom();
  var prevTop = streamEl.scrollTop;
  var near = isNearBottom();
  var hasMsgs = room.messages && room.messages.length;
  if (!hasMsgs && !rt.typingMember) {
    streamInnerEl.innerHTML = welcomeHtml();
    if (opts.forceBottom || near) { streamEl.scrollTop = streamEl.scrollHeight; hideNewMsgPill(); }
    else streamEl.scrollTop = prevTop;
    markRead(room.id);
    if (searchState.open) applySearchHighlights(false);
    return;
  }
  var html = buildStreamHtml(room);
  if (rt.typingMember) {
    var tm = memberById(rt.typingMember);
    if (tm) html += typingGroupHtml(tm);
  }
  if (rt.running && rt.paused && rt.kind === 'meeting') {
    html += '<div class="paused-line"><span>⏸ 일시정지됨 — 계속을 누르면 이어서 진행합니다</span></div>';
  }
  streamInnerEl.innerHTML = html;
  if (opts.forceBottom || near) { streamEl.scrollTop = streamEl.scrollHeight; hideNewMsgPill(); }
  else { streamEl.scrollTop = prevTop; if (opts.incoming) showNewMsgPill(); }
  markRead(room.id);
  if (searchState.open) applySearchHighlights(false);
}

function scrollToBottom(smooth) {
  if (!streamEl) return;
  if (smooth) {
    try { streamEl.scrollTo({ top: streamEl.scrollHeight, behavior: 'smooth' }); }
    catch (e) { streamEl.scrollTop = streamEl.scrollHeight; }
  } else {
    streamEl.scrollTop = streamEl.scrollHeight;
  }
  hideNewMsgPill();
}

/* ---------- @ 멘션 자동완성 · ＋ 메뉴 ---------- */
var mentionState = { open: false, query: '', start: 0, end: 0, index: 0, lastQuery: '' };

function mentionCandidates(query) {
  var q = normAuthorName(query);
  var list = [];
  var room = currentRoom();
  var isPair = !!(room && room.pair && room.pair.length);
  var pool = isPair
    ? state.members.filter(function (m) { return room.pair.indexOf(m.id) !== -1 && m.active; })
    : state.members.filter(function (m) { return m.active; });
  pool.forEach(function (m) {
    if (q && normAuthorName(m.name).indexOf(q) === -1 && normAuthorName(m.id).indexOf(q) === -1) return;
    list.push({ id: m.id, name: m.name, label: '@' + m.name, tag: m.tag || '', color: m.color });
  });
  if (isPair) {
    if (!q || '둘다'.indexOf(q.replace(/\s+/g, '')) !== -1 || 'all'.indexOf(q) !== -1) {
      list.push({ id: 'all', name: '둘 다', label: '@둘 다', tag: '둘에게', color: '#6B7A89' });
    }
  } else if (!q || '모두'.indexOf(q) !== -1 || 'all'.indexOf(q) !== -1) {
    list.push({ id: 'all', name: '모두', label: '@모두', tag: '전체에게', color: '#6B7A89' });
  }
  return list;
}
function currentMentionToken() {
  if (!composerInput) return null;
  var pos = composerInput.selectionStart;
  if (typeof pos !== 'number') return null;
  var before = String(composerInput.value || '').slice(0, pos);
  var m = /(^|\s)@([^\s@]{0,20})$/.exec(before);
  if (!m) return null;
  return { start: pos - m[2].length - 1, end: pos, query: m[2] };
}
function closeMentionPopup() {
  mentionState.open = false;
  if (mentionPopupEl) { mentionPopupEl.hidden = true; mentionPopupEl.innerHTML = ''; }
}
function renderMentionPopup() {
  if (!mentionPopupEl) return;
  if (!mentionState.open) { mentionPopupEl.hidden = true; mentionPopupEl.innerHTML = ''; return; }
  var cands = mentionCandidates(mentionState.query);
  if (!cands.length) { closeMentionPopup(); return; }
  if (mentionState.index >= cands.length) mentionState.index = 0;
  if (mentionState.index < 0) mentionState.index = cands.length - 1;
  mentionPopupEl.innerHTML = cands.map(function (c, i) {
    var ava = c.id === 'all'
      ? '<span class="mp-ava" style="background:#EDF1F5;color:#5C6B7A">ALL</span>'
      : '<span class="mp-ava" style="background:' + hexToRgba(c.color, 0.18) + ';color:' + c.color + '">' + esc(initial(c.name)) + '</span>';
    return '<button type="button" class="mp-item' + (i === mentionState.index ? ' on' : '') + '" data-mid="' + esc(c.id) + '" role="option">' + ava +
      '<span class="mp-name">' + esc(c.label) + '</span>' + (c.tag ? '<span class="mp-tag">' + esc(c.tag) + '</span>' : '') + '</button>';
  }).join('');
  mentionPopupEl.hidden = false;
}
function updateMentionPopup() {
  var tok = currentMentionToken();
  if (!tok) { closeMentionPopup(); return; }
  mentionState.open = true;
  if (tok.query !== mentionState.lastQuery) { mentionState.index = 0; mentionState.lastQuery = tok.query; }
  mentionState.query = tok.query; mentionState.start = tok.start; mentionState.end = tok.end;
  renderMentionPopup();
}
function selectMentionById(id) {
  var label;
  var cr = currentRoom();
  if (id === 'all') label = (cr && cr.pair && cr.pair.length) ? '@둘 다 ' : '@모두 ';
  else {
    var m = memberById(id);
    if (!m) return;
    label = '@' + m.name + ' ';
  }
  var v = String(composerInput.value || '');
  var tok = currentMentionToken();
  if (tok) {
    composerInput.value = v.slice(0, tok.start) + label + v.slice(tok.end).replace(/^\s+/, '');
    var pos = tok.start + label.length;
    try { composerInput.setSelectionRange(pos, pos); } catch (e) {}
  } else {
    composerInput.value = label + v.replace(/^\s+/, '');
    try { composerInput.setSelectionRange(label.length, label.length); } catch (e) {}
  }
  closeMentionPopup();
  autosize();
  composerInput.focus();
}
function closePlusMenu() {
  if (plusMenuEl) plusMenuEl.hidden = true;
  if (attachBtnEl) attachBtnEl.setAttribute('aria-expanded', 'false');
}
function togglePlusMenu() {
  if (!plusMenuEl) return;
  var willOpen = plusMenuEl.hidden;
  closeMentionPopup();
  plusMenuEl.hidden = !willOpen;
  if (plusMeetingBtnEl) plusMeetingBtnEl.hidden = !!currentRoom().results;
  if (attachBtnEl) attachBtnEl.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
}

/* ---------- 대화 내용 검색 (헤더 돋보기) — 현재 방 메시지에서 글·파일명·보낸 사람 이름 매칭 ---------- */
var searchState = { open: false, query: '', matches: [], index: 0 };

function highlightInElement(root, query, marks) {
  var q = String(query || '').toLowerCase();
  if (!q || !root) return;
  var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
  var nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(function (node) {
    var text = node.nodeValue || '';
    var low = text.toLowerCase();
    if (low.indexOf(q) === -1) return;
    var frag = document.createDocumentFragment();
    var pos = 0;
    while (true) {
      var i = low.indexOf(q, pos);
      if (i === -1) { if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos))); break; }
      if (i > pos) frag.appendChild(document.createTextNode(text.slice(pos, i)));
      var mk = document.createElement('mark');
      mk.className = 'hl';
      mk.textContent = text.slice(i, i + q.length);
      frag.appendChild(mk);
      marks.push(mk);
      pos = i + q.length;
    }
    node.parentNode.replaceChild(frag, node);
  });
}
function updateSearchCount() {
  if (!searchCountEl) return;
  var n = (searchState.matches || []).length;
  searchCountEl.textContent = n ? ((searchState.index + 1) + '/' + n) : '0/0';
}
function focusSearchMatch() {
  var ms = searchState.matches || [];
  for (var i = 0; i < ms.length; i++) ms[i].classList.remove('cur');
  if (!ms.length) { updateSearchCount(); return; }
  if (searchState.index < 0) searchState.index = ms.length - 1;
  if (searchState.index >= ms.length) searchState.index = 0;
  var el = ms[searchState.index];
  el.classList.add('cur');
  try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { try { el.scrollIntoView(); } catch (e2) {} }
  updateSearchCount();
}
function applySearchHighlights(jump) {
  searchState.matches = [];
  if (!searchState.open || !searchState.query) { updateSearchCount(); return; }
  var marks = [];
  if (streamInnerEl) {
    var bubbles = streamInnerEl.querySelectorAll('.bubble');
    for (var bi = 0; bi < bubbles.length; bi++) highlightInElement(bubbles[bi], searchState.query, marks);
  }
  searchState.matches = marks;
  if (searchState.index >= marks.length) searchState.index = 0;
  if (!marks.length) { updateSearchCount(); return; }
  if (jump) focusSearchMatch();
  else { if (marks[searchState.index]) marks[searchState.index].classList.add('cur'); updateSearchCount(); }
}
function openSearch() {
  if (searchState.open) return;
  searchState.open = true;
  if (searchBarEl) searchBarEl.hidden = false;
  if (searchBtnEl) searchBtnEl.classList.add('on');
  renderStream();
  applySearchHighlights(false);
  if (searchInputEl) { searchInputEl.focus(); searchInputEl.select(); }
  navPushLayer('overlay:search');
}
function closeSearch(fromHistory) {
  if (!searchState.open && !searchState.query) return;
  if (!fromHistory && navRequestBack('overlay:search')) return;
  searchState.open = false; searchState.query = ''; searchState.index = 0; searchState.matches = [];
  if (searchBarEl) searchBarEl.hidden = true;
  if (searchInputEl) searchInputEl.value = '';
  if (searchBtnEl) searchBtnEl.classList.remove('on');
  updateSearchCount();
  renderStream();
}
function onSearchInput() {
  var q = String((searchInputEl && searchInputEl.value) || '');
  searchState.query = q;
  searchState.index = 0;
  renderStream();
  applySearchHighlights(!!q);
}
function stepSearch(delta) {
  var ms = searchState.matches || [];
  if (!ms.length) return;
  searchState.index = (searchState.index + delta + ms.length) % ms.length;
  focusSearchMatch();
}

function renderComposerArea() {
  if (!meetingBarEl) return;
  var inMeeting = rt.running && rt.kind === 'meeting';
  var chatBusy = rt.running && rt.kind !== 'meeting';
  if (inMeeting) {
    meetingBarEl.hidden = false;
    meetingBarEl.innerHTML = '<span class="mb-tag">회의 진행 중</span>' +
      '<button type="button" class="mb-btn" id="pauseBtn">' + (rt.paused ? '계속' : '일시정지') + '</button>' +
      '<button type="button" class="mb-btn danger" id="stopBtn">중단</button>';
  } else if (ui.meetingMode) {
    meetingBarEl.hidden = false;
    meetingBarEl.innerHTML = '<span class="mb-tag">회의 모드</span>' +
      '<span class="mb-label">라운드</span><div class="seg" id="roundsSeg" role="group" aria-label="라운드 수">' +
      [1, 2, 3].map(function (n) { return '<button type="button" data-rounds="' + n + '"' + (state.settings.rounds === n ? ' class="on"' : '') + '>' + n + '</button>'; }).join('') + '</div>' +
      '<span class="mb-label">속도</span><div class="seg" id="speedSeg" role="group" aria-label="진행 속도">' +
      '<button type="button" data-speed="fast"' + (state.settings.speed === 'fast' ? ' class="on"' : '') + '>빠름</button>' +
      '<button type="button" data-speed="normal"' + (state.settings.speed === 'normal' ? ' class="on"' : '') + '>보통</button></div>' +
      '<button type="button" class="mb-off" id="meetingOff">끄기</button>';
  } else {
    meetingBarEl.hidden = true;
    meetingBarEl.innerHTML = '';
  }
  if (inMeeting) {
    composerInput.placeholder = '메시지 입력';
    sendBtnEl.classList.remove('off');
  } else if (chatBusy) {
    composerInput.placeholder = '답변을 준비하고 있어요…';
    sendBtnEl.classList.add('off');
  } else if (ui.meetingMode) {
    composerInput.placeholder = '회의 안건 입력';
    sendBtnEl.classList.remove('off');
  } else {
    composerInput.placeholder = '메시지 입력';
    sendBtnEl.classList.remove('off');
  }
}

/* v7.2: 사이드바 미리보기에서도 깨진 밑줄 파일명(__________________.pptx)은 읽기 좋은 이름/폴백으로 보여 준다. */
function previewDisplayText(text) {
  var t = String(text == null ? '' : text);
  if (t.indexOf('📎') === -1 || !/_{4,}/.test(t)) return t;
  findAttachments(t).forEach(function (a) {
    if (!a || !isBrokenFileName(a.name)) return;
    var shown = betterAttachmentName(a);
    if (shown) t = t.split(a.name).join(shown);
  });
  return t;
}
function lastPreviewText(room) {
  /* v6.9: 배열의 마지막 요소가 아니라 실제 표시 가능한 최신 메시지(대기 자리표시자 제외, 시각·seq 정렬)를 본다. */
  var m = latestDisplayMessage(room);
  if (m) {
    if (m.type === 'user') return '나: ' + previewDisplayText(m.text);
    if (m.type === 'speech') return (m.name || '') + ': ' + previewDisplayText(m.text);
    if (m.type === 'conclusion') return '최종 결론 · ' + ((m.conclusion && m.conclusion.summary) || '');
  }
  if (room.results) return '아직 결과물이 없어요 — AI 팀이 보낸 결과가 여기 모여요';
  if (room.shared) return 'AI 4인방이 모여 이야기하는 방';
  return '빈 방 — 새 대화를 시작해 보세요';
}
function lastMessageTime(room) {
  /* v6.9: 미리보기와 같은 메시지의 시각(응답 도착 시각 answeredAt 우선). */
  var m = latestDisplayMessage(room);
  if (m) return messageTimeOf(m);
  var ms = room.messages || [];
  for (var i = ms.length - 1; i >= 0; i--) { if (ms[i] && typeof ms[i].time === 'number') return ms[i].time; }
  return 0;
}
function fmtRoomListTime(ts) {
  if (!ts) return '';
  var d = new Date(ts), now = new Date();
  if (dateKeyOf(ts) === dateKeyOf(now.getTime())) return fmtKoreanTime(ts);
  var y = now.getTime() - 86400000;
  if (dateKeyOf(ts) === dateKeyOf(y)) return '어제';
  return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
}
function roomAvatarHtml(r) {
  if (r.results) return '<span class="room-ava results" aria-hidden="true">결</span>';
  if (r.shared) return '<span class="room-ava shared" aria-hidden="true">회</span>';
  return '<span class="room-ava topic" aria-hidden="true">' + esc(initial(r.title || '톡')) + '</span>';
}

function pairAvatarHtml(r) {
  var a = memberById(r.pair[0]) || { color: '#6B7A89', name: '?' };
  var b = memberById(r.pair[1]) || { color: '#6B7A89', name: '?' };
  return '<span class="room-ava pair" style="background:linear-gradient(135deg,' + hexToRgba(a.color, 0.22) + ' 0 50%,' + hexToRgba(b.color, 0.22) + ' 50% 100%)" aria-hidden="true">' +
    '<i style="color:' + a.color + '">' + esc(initial(a.name)) + '</i><i style="color:' + b.color + '">' + esc(initial(b.name)) + '</i></span>';
}

function roomItemHtml(r) {
  var active = r.id === state.currentRoomId ? ' active' : '';
  var preview = lastPreviewText(r);
  var ts = lastMessageTime(r);
  var unread = unreadCount(r);
  var acts = (r.results || r.shared || r.pairRoom) ? '' :
    '<span class="room-acts">' +
    '<button type="button" class="room-edit" aria-label="' + esc((r.title || '방') + ' 이름 바꾸기') + '" title="이름 바꾸기">✎</button>' +
    '<button type="button" class="room-del" aria-label="' + esc((r.title || '방') + ' 삭제') + '" title="삭제">✕</button></span>';
  return '<div class="room-item' + active + '" role="button" tabindex="0" data-room-id="' + esc(r.id) + '">' +
    (r.pairRoom ? pairAvatarHtml(r) : roomAvatarHtml(r)) +
    '<span class="room-info">' +
      '<span class="room-top"><span class="room-name">' + esc(r.title || '새 채팅방') + '</span>' +
      '<span class="room-time">' + (ts ? fmtRoomListTime(ts) : '') + '</span></span>' +
      '<span class="room-bottom"><span class="room-sub">' + esc(clip(preview, 70)) + '</span>' +
      (unread ? '<span class="unread-badge" aria-label="안 읽은 메시지 ' + unread + '개">' + (unread > 99 ? '99+' : unread) + '</span>' : '') +
      '</span>' +
    '</span>' + acts +
    '</div>';
}

function renderRooms() {
  if (!roomListEl) return;
  var html = '';
  var sideQ = normAuthorName(ui.sideQuery || '');
  var top = [], topics = [], pairs = [];
  state.rooms.forEach(function (r) {
    if (r.results || r.shared) top.push(r);
    else if (r.pairRoom) pairs.push(r);
    else topics.push(r);
  });
  function matches(r) {
    if (!sideQ) return true;
    return normAuthorName((r.title || '') + ' ' + (lastPreviewText(r) || '')).indexOf(sideQ) !== -1;
  }
  var shown = 0;
  top.concat(topics).forEach(function (r) {
    if (!matches(r)) return;
    shown++;
    html += roomItemHtml(r);
  });
  var matchedPairs = pairs.filter(matches);
  if (matchedPairs.length) {
    if (sideQ) {
      matchedPairs.forEach(function (r) { shown++; html += roomItemHtml(r); });
    } else {
      html += '<button type="button" class="pair-toggle" id="pairToggle" aria-expanded="' + (ui.pairsOpen ? 'true' : 'false') + '">' +
        '<span>AI 1:1 (' + pairs.length + ')</span><span class="pair-caret">' + (ui.pairsOpen ? '▴' : '▾') + '</span></button>';
      if (ui.pairsOpen) {
        pairs.forEach(function (r) { html += roomItemHtml(r); });
      }
    }
  }
  if (!shown && !matchedPairs.length) html += '<div class="dempty">검색 결과가 없어요.</div>';
  roomListEl.innerHTML = html;
  if (headerClearBtnEl) headerClearBtnEl.disabled = !!currentRoom().results;
  var clearBtn = $('#clearRoomBtn');
  if (clearBtn) {
    var room = currentRoom();
    if (room.results) {
      clearBtn.disabled = true;
      clearBtn.textContent = '결과물 방은 비울 필요가 없어요';
      clearBtn.title = '결과물 방은 서버 결과와 찍어 둔 핀을 그대로 보여줘요. 각 항목의 “결과물에서 빼기”로 정리할 수 있어요';
    } else if (room.shared) {
      clearBtn.disabled = !(room.messages.length > 0) && !rt.running;
      clearBtn.textContent = '내 화면에서만 AI 회의실 숨기기';
      clearBtn.title = '공용 기록은 지워지지 않고 이 브라우저 화면에서만 숨겨집니다';
    } else {
      clearBtn.disabled = !(room.messages.length > 0) && !rt.running;
      clearBtn.textContent = room.pairRoom ? '이 1:1 방 대화 지우기' : '이 주제 방 대화 지우기';
      clearBtn.title = '이 방의 대화만 이 브라우저에서 지웁니다';
    }
  }
}

/* ============================================================
 * 11. @멘션 처리 · 단톡방 응답
 * ============================================================ */

/* v6.7: @ 없이 이름만 불러도 그 멤버를 부른 걸로 본다.
   예) "이거 다시 해 자비스", "피클아 확인해줘", "제미나이, 프라이데이 검토해"
   - 명시 @멘션(@자비스 · @Gemini · @모두 등)이 하나라도 있으면 그걸 그대로 따른다.
   - @멘션이 없을 때만 이름(별칭·호격·조사 포함)을 찾는다. */
var PLAIN_NAME_SUFFIXES = ['께서', '에게', '한테', '처럼', '보다', '부터', '까지', '하고', '이랑', '라도', '라서', '이나',
  '님', '야', '아', '여', '시', '씨', '요', '께', '랑', '와', '과', '나', '은', '는', '이', '가', '을', '를', '도', '만', '의'];
function memberNameAliases(member) {
  var list = (MEMBER_ALIASES[member && member.id] || []).slice();
  var base = String((member && member.name) || '');
  if (base) list.push(base);
  var out = [];
  list.forEach(function (a) {
    var low = String(a || '').trim().toLowerCase();
    if (low && out.indexOf(low) === -1) out.push(low);
  });
  return out;
}
/* 이름이 다른 낱말의 일부가 아닐 때만 부른 걸로 본다(예: "자비스러운"·"슈퍼자비스"는 제외).
   한국어 이름 뒤에는 조사·호격이 붙어도(자비스야·피클아·프라이데이한테·자비스님) 인식한다. */
function hasPlainNameMention(text, member) {
  var t = String(text || '');
  if (!t) return false;
  var names = memberNameAliases(member);
  for (var i = 0; i < names.length; i++) {
    var a = names[i];
    var re;
    if (/^[a-z0-9]+$/.test(a)) {
      re = new RegExp('(?:^|[^A-Za-z0-9])' + escapeRegExp(a) + '(?![A-Za-z0-9])', 'i');
    } else {
      re = new RegExp('(?:^|[^가-힣A-Za-z0-9])' + escapeRegExp(a) +
        '(?=$|[^가-힣A-Za-z0-9]|(?:' + PLAIN_NAME_SUFFIXES.join('|') + '))');
    }
    if (re.test(t)) return true;
  }
  return false;
}
/* 반환: { all: @모두 여부, matched: @멘션으로 불린 id, plain: @ 없이 이름만 불러 불린 id(@멘션이 있을 땐 항상 빈 배열) } */
function parseMentions(text) {
  var t = String(text || '');
  var low = t.toLowerCase();
  var all = /@(모두|전원|all|everyone|둘\s*다)/i.test(t);
  var matched = [];
  state.members.forEach(function (m) {
    var names = memberNameAliases(m);
    for (var i = 0; i < names.length; i++) {
      if (names[i] && low.indexOf('@' + names[i]) !== -1) { matched.push(m.id); break; }
    }
  });
  var plain = [];
  /* 인용 헤더([답장 | 자비스: …])가 아니라 새로 쓴 본문만 넘겨받는다. */
  if (!all && !matched.length) {
    state.members.forEach(function (m) {
      if (hasPlainNameMention(t, m)) plain.push(m.id);
    });
  }
  return { all: all, matched: matched, plain: plain };
}

/* v6.9: 이름도 @멘션도 없이 이어 말할 때의 기본 호출 대상.
   - 회의·전체 호출 키워드(회의하자, 회의해, 다 같이, 다같이, 모두, 전원, 전체, 팀 회의)가 있으면 방 전체(['all']).
   - 1:1(pair) 방은 기존대로 두 멤버.
   - 주제 방 · AI 회의실(shared) · 결과물(results) 방은 팀장 자비스 단독(['jarvis']) — 팀장과 이어 말하는 흐름. */
var LEAD_MEMBER_ID = 'jarvis';
var MEETING_CALL_RE = /(?:회의\s*하자|회의\s*해|다\s*같이|모두|전원|전체(?!적)|팀\s*회의)/;
function hasMeetingCall(text) {
  return MEETING_CALL_RE.test(String(text || ''));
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
  t = t.replace(/@(모두|전원|all|everyone|둘\s*다)\s*/ig, '');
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
}

/* 주제별 방에서 AI(서버)에 넘길 주제 맥락 앞문장. 공용 방은 빈 문자열. */
function roomTopicPrefix(room) {
  if (!room || room.shared) return '';
  var t = oneLine(room.title || room.topic || '').slice(0, 60);
  return t ? '[단톡방 주제: ' + t + ']' : '';
}
function stripTopicPrefix(text) {
  return String(text == null ? '' : text).replace(/^\[단톡방 주제: [^\]]*\]\s*/, '');
}

function sendChatMessage(text, attachNote) {
  var room = currentRoom();
  var replyPrefix = replyPrefixFor(replyTarget);
  var fullText = replyPrefix ? (replyPrefix + text) : text;
  if (room.results) { sendFromResults(fullText, text, attachNote); return; }
  var pm = parseMentions(text);
  var isPairRoom = !!(room.pair && room.pair.length);
  /* 이름만 부른 경우(v6.7): 1:1 방에서는 그 방의 두 멤버만 후보로 본다. */
  var plainIds = pm.plain || [];
  if (isPairRoom) {
    plainIds = plainIds.filter(function (id) { return room.pair.indexOf(id) !== -1; });
  }
  var usedPlain = !pm.all && !pm.matched.length && plainIds.length > 0;
  /* v6.9: 이름도 @멘션도 없이 이어 말할 때 —
     회의·전체 호출 키워드가 있으면 방 전체, 1:1 방은 두 멤버,
     그 외(주제 방 · AI 회의실 · 결과물 방)는 팀장 자비스 단독으로 부른다. */
  var noCallName = !pm.all && !pm.matched.length && !usedPlain;
  if (noCallName && !isPairRoom && hasMeetingCall(text)) pm.all = true;
  var clientId = newClientId();
  addMessage(room, { type: 'user', text: fullText, name: myName(), mine: true, clientId: clientId });
  room.updatedAt = Date.now();
  if (room.shared) saveSoon();
  renderStream();
  renderRooms();
  renderHeader();
  scrollToBottom();

  var activeIds = state.members.filter(function (m) { return m.active; }).map(function (m) { return m.id; });
  var targets = [];
  if (isPairRoom && (pm.all || noCallName)) {
    targets = room.pair.filter(function (id) { return activeIds.indexOf(id) !== -1; });
    if (pm.all && pm.matched.length) {
      pm.matched.forEach(function (id) { if (room.pair.indexOf(id) !== -1 && targets.indexOf(id) === -1) targets.push(id); });
    }
    if (!targets.length) {
      addMessage(room, { type: 'system', text: '이 1:1 방의 두 멤버가 모두 꺼져 있어요. 설정(⚙)에서 켜면 부를 수 있어요.' });
      saveState(); renderStream(); scrollToBottom();
      toast('두 멤버가 모두 꺼져 있어요.');
      return;
    }
  } else if (pm.all) {
    targets = activeIds.slice();
  } else {
    /* v6.9: 이름·@멘션 없이 이어 말하면 팀장 자비스 단독(회의 키워드는 위에서 pm.all 처리). */
    var wantedIds = noCallName ? [LEAD_MEMBER_ID] : (usedPlain ? plainIds : pm.matched);
    targets = wantedIds.filter(function (id) { return activeIds.indexOf(id) !== -1; });
    if (!targets.length && wantedIds.length) {
      var offNames = wantedIds.map(function (id) { var mm = memberById(id); return mm ? mm.name : id; }).join(', ');
      addMessage(room, { type: 'system', text: offNames + ' — 지금은 꺼져 있어요. 설정(⚙)에서 켜면 부를 수 있어요.' });
      saveState();
      renderStream();
      scrollToBottom();
      toast('부른 친구가 꺼져 있어요. 설정에서 켤 수 있어요.');
      /* 공용 방이면 부른 말 자체는 공용 기록에 남긴다(낙관적 말풍선은 서버 행으로 교체됨). */
      if (room.shared) {
        fetch(API_BASE + '/api/messages', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: myName(), text: fullText, clientId: clientId })
        }).then(function (res) { return res.json().catch(function () { return {}; }); })
          .then(function (data) { if (data && data.message) { mergeServerMessages([data.message], room); renderStream(); } })
          .catch(function () {});
      }
      return;
    }
    if (!targets.length) { return; }
  }
  targets.sort(function (a, b) { return ORDER1.indexOf(a) - ORDER1.indexOf(b); });
  targets = targets.slice(0, 4); /* @모두 포함 최대 4번까지 이어 말하기 제한 */
  runChatReplies(fullText, targets, clientId, attachNote);
}

async function runChatReplies(rawText, targets, clientId, attachNote) {
  var room = currentRoom();
  var runId = ++rt.runId;
  rt.running = true;
  rt.kind = 'chat';
  rt.paused = false;
  rt.queuedNotes = [];
  rt.typingMember = null;
  rt.inflight = targets.slice();
  var clean = stripMentions(rawText) || rawText;
  /* v6.8: 걸어 둔 첨부를 보냈으면 AI가 읽을 메시지에 첨부 파일 URL을 붙인다(기록에는 업로드 행이 따로 남는다). */
  var askClean = attachNote ? (clean + '\n\n' + attachNote) : clean;
  var history = roomHistory(room).slice(0, -1); /* 방금 보낸 내 메시지 제외 */
  var prefix = roomTopicPrefix(room);
  var askMessage = prefix ? prefix + '\n' + askClean : askClean;
  /* 주제별 방의 서버 기록에는 주제를 앞에 붙여 남긴다(공용 방에는 seq 매핑으로 안 보이고, 공간에는 맥락이 보임). */
  var logText = prefix ? (prefix + ' ' + rawText) : rawText;
  var roomName = (room && room.pairRoom && room.pair && room.pair.length) ? oneLine(room.title || room.topic || '') : '';
  var askOpts = { clientId: clientId, logText: logText };
  if (roomName) askOpts.room = roomName; /* 1:1 방에서만 room 필드를 보낸다(공용 방·결과물 방은 기존 그대로) */
  renderComposerArea();
  try {
    var first = memberById(targets[0]);
    if (first) showTyping(first.id);
    refreshPresenceUI(true);
    var data = await askBackend(askMessage, targets.length >= 4 ? ['all'] : targets, history, askOpts);
    checkRun(runId);
    removeTyping();
    if (data && data.logError) {
      addMessage(room, { type: 'system', text: '⚠️ 공용 기록 저장에 실패했어요 — ' + data.logError });
    }
    /* 공용 기록 행이 오면 그걸 이 방에 병합한다(낙관적 말풍선 교체, 답 말풍선 중복 방지). */
    if (data && Array.isArray(data.messages) && data.messages.length) {
      mergeServerMessages(data.messages, room);
      saveState();
      renderStream(); renderRooms(); renderHeader(); scrollToBottom();
      refreshPresenceUI(true);
      return;
    }
    var replies = (data && data.replies) || [];
    for (var i = 0; i < replies.length; i++) {
      var r = replies[i];
      var member = memberById(r.id) || { id: r.id, name: r.name, tag: '', color: '#6B7A89' };
      var connected = r.status === '연결됨' && r.text;
      var waiting = r.status === '대기 중' && r.questionId;
      if (connected) noteActivity(member.id, Date.now());
      addMessage(room, {
        type: 'speech', memberId: member.id, name: r.name || member.name,
        tag: member.tag, color: member.color,
        text: connected ? r.text : waiting ? '답을 기다리고 있어요… 몇 분 걸릴 수 있어요.' : '연결 전이에요.',
        source: connected || waiting ? 'api' : 'offline', chat: true,
        pendingQuestionId: waiting ? r.questionId : undefined
      });
      saveState();
      renderStream();
      renderRooms();
      renderHeader();
      scrollToBottom();
      await nap(pacing().gap, runId);
    }
    if (!replies.length) {
      addMessage(room, { type: 'system', text: '백엔드에서 답이 오지 않았어요.' });
      saveState(); renderStream();
    }
  } catch (err) {
    removeTyping();
    if (!(err && err.name === 'AbortRun')) {
      addMessage(room, { type: 'system', text: '⚠️ 백엔드 호출에 실패했어요 — ' + (err && err.message ? err.message : String(err)) });
      saveState(); renderStream();
    }
  } finally {
    if (rt.runId === runId) {
      rt.running = false;
      rt.kind = null;
      rt.typingMember = null;
      rt.inflight = null;
      renderComposerArea();
      renderStream();
      renderRooms();
      renderHeader();
      refreshPresenceUI(true);
    }
  }
}

/* 결과물 방으로 보낸 병찬 님 지시에 대한 AI 답 (공용 기록에 남기고, 결과물 방에는 ‘직접 답’으로 보인다) */
async function runResultsReplies(rawText, targets, clientId, sent, attachNote) {
  var shared = sharedRoom();
  var runId = ++rt.runId;
  rt.running = true;
  rt.kind = 'chat';
  rt.paused = false;
  rt.queuedNotes = [];
  rt.typingMember = null;
  rt.inflight = targets.slice();
  var clean = stripMentions(rawText) || rawText;
  var askText = attachNote ? (clean + '\n\n' + attachNote) : clean;
  var history = roomHistory(shared).slice(-20);
  renderComposerArea();
  try {
    var first = memberById(targets[0]);
    if (first) showTyping(first.id);
    refreshPresenceUI(true);
    var data = await askBackend(askText, targets.length >= 4 ? ['all'] : targets, history, { clientId: clientId, logText: rawText });
    checkRun(runId);
    removeTyping();
    if (data && data.logError) toast('공용 기록 저장 실패 — ' + data.logError);
    if (data && Array.isArray(data.messages) && data.messages.length) {
      attachSentSeq(sent, data.messages);
      saveState();
      mergeServerMessages(data.messages, shared);
      rebuildResultsRoom();
      renderStream(); renderRooms(); renderHeader();
      refreshPresenceUI(true);
      return;
    }
    var replies = (data && data.replies) || [];
    for (var i = 0; i < replies.length; i++) {
      var r = replies[i];
      var member = memberById(r.id) || { id: r.id, name: r.name, tag: '', color: '#6B7A89' };
      var connected = r.status === '연결됨' && r.text;
      var waiting = r.status === '대기 중' && r.questionId;
      if (connected) noteActivity(member.id, Date.now());
      addMessage(shared, {
        type: 'speech', memberId: member.id, name: r.name || member.name,
        tag: member.tag, color: member.color,
        text: connected ? r.text : waiting ? '답을 기다리고 있어요… 몇 분 걸릴 수 있어요.' : '연결 전이에요.',
        source: connected || waiting ? 'api' : 'offline', chat: true,
        pendingQuestionId: waiting ? r.questionId : undefined
      });
      await nap(pacing().gap, runId);
    }
    if (!replies.length) toast('백엔드에서 답이 오지 않았어요.');
    else toast('답이 공용 기록 없이 도착했어요 — AI 회의실에서 볼 수 있어요.');
    renderStream(); renderRooms(); renderHeader();
  } catch (err) {
    removeTyping();
    if (!(err && err.name === 'AbortRun')) toast('백엔드 호출에 실패했어요 — ' + (err && err.message ? err.message : String(err)));
  } finally {
    if (rt.runId === runId) {
      rt.running = false;
      rt.kind = null;
      rt.typingMember = null;
      rt.inflight = null;
      renderComposerArea();
      renderStream();
      renderRooms();
      renderHeader();
      refreshPresenceUI(true);
    }
  }
}

/* 결과물 방에서 지시 보내기: 공용 기록에 남기고, 멘션이 있으면 바로 답을 받는다. */
function sendFromResults(text, rawForMentions, attachNote) {
  var shared = sharedRoom();
  var rawScan = typeof rawForMentions === 'string' ? rawForMentions : text;
  var pm = parseMentions(rawScan);
  var clientId = newClientId();
  var sent = { id: uid(), clientId: clientId, text: text, name: myName(), time: Date.now(), seq: null };
  state.results.sent.push(sent);
  saveState();
  rebuildResultsRoom();
  renderStream({ forceBottom: true });
  renderRooms();
  var activeIds = state.members.filter(function (m) { return m.active; }).map(function (m) { return m.id; });
  var targets = [];
  var hasCallName = pm.all || pm.matched.length > 0 || (pm.plain || []).length > 0;
  if (pm.all) targets = activeIds.slice();
  else if (hasCallName) {
    /* @멘션·이름만 부른 호칭(v6.7)이 있으면 그 멤버에게만. */
    var wantedIds = pm.matched.length ? pm.matched : (pm.plain || []);
    targets = wantedIds.filter(function (id) { return activeIds.indexOf(id) !== -1; });
  } else {
    /* v6.9: 이름도 @멘션도 없으면 회의·전체 호출 키워드일 때만 전체, 그 외에는 팀장 자비스 단독. */
    var defaultIds = hasMeetingCall(rawScan) ? activeIds : [LEAD_MEMBER_ID];
    targets = defaultIds.filter(function (id) { return activeIds.indexOf(id) !== -1; });
  }
  if (targets.length) {
    targets.sort(function (a, b) { return ORDER1.indexOf(a) - ORDER1.indexOf(b); });
    targets = targets.slice(0, 4);
    runResultsReplies(text, targets, clientId, sent, attachNote);
    return;
  }
  fetch(API_BASE + '/api/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: myName(), text: text, clientId: clientId })
  }).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok) throw new Error((data && data.error) || ('백엔드 HTTP ' + res.status));
      return data;
    });
  }).then(function (data) {
    if (data && data.message) {
      attachSentSeq(sent, [data.message]);
      saveState();
      mergeServerMessages([data.message], shared);
      rebuildResultsRoom();
      renderStream(); renderRooms(); renderHeader();
      refreshPresenceUI(true);
    }
  }).catch(function (err) {
    toast('결과물 방 지시를 보내지 못했어요 — ' + (err && err.message ? err.message : String(err)));
  });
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
}

function removeTyping() {
  rt.typingMember = null;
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
  if (typeof msg.seq !== 'number' && typeof msg.afterSeq !== 'number') msg.afterSeq = lastSeq;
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
  rt.inflight = null;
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
  refreshPresenceUI(true);
}

function startMeeting(topic) {
  if (rt.running) return;
  if (currentRoom().results) { toast('회의 모드는 AI 회의실이나 주제 방에서 써 주세요.'); return; }
  topic = String(topic || '').trim();
  if (!topic) { toast('안건을 입력해 주세요.'); composerInput.focus(); return; }
  var room = currentRoom();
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
  var rounds = Number(state.settings.rounds) || 2;
  var activeIds = state.members.filter(function (m) { return m.active; }).map(function (m) { return m.id; });
  var prefix = roomTopicPrefix(room);

  addMessage(room, { type: 'system', text: '회의를 시작합니다 — 안건: ' + topic + ' · ' + rounds + '라운드 · 백엔드 연결' });
  if (room.shared) postSharedMessage('회의 안건: ' + topic); /* 안건은 공용 기록에도 남긴다 */
  saveState();
  renderHeader(); renderComposerArea(); renderStream(); renderRooms(); scrollToBottom();

  try {
    var anyConnected = false;
    for (var r = 1; r <= rounds; r++) {
      checkRun(runId);
      await waitIfPaused(runId);
      addMessage(room, { type: 'round', round: r, label: ROUND_LABELS[r] || '' });
      renderStream(); scrollToBottom();
      var notes = takeQueuedNotes();
      var prompt = (prefix ? prefix + '\n' : '') + '회의 안건: ' + topic + '\n라운드 ' + r + '/' + rounds + ' (' + (ROUND_LABELS[r] || '') + ')'
        + (notes.length ? '\n사용자 추가 지시: ' + notes.join(' / ') : '')
        + '\n네 역할 관점에서 한국어로 답해줘.';
      var first = memberById(activeIds[0]);
      if (first) showTyping(first.id);
      rt.inflight = activeIds.slice();
      refreshPresenceUI(true);
      /* 라운드 프롬프트 자체는 기록하지 않고(logText:null) 답만 공용 기록에 남긴다. */
      var data = await askBackend(prompt, activeIds.length >= 4 ? ['all'] : activeIds, roomHistory(room), { logText: null });
      checkRun(runId);
      removeTyping();
      rt.inflight = null;
      if (data && data.logError) {
        addMessage(room, { type: 'system', text: '⚠️ 공용 기록 저장에 실패했어요 — ' + data.logError });
      }
      var replies = (data && data.replies) || [];
      if (data && Array.isArray(data.messages) && data.messages.length) {
        replies.forEach(function (rep) {
          if ((rep.status === '연결됨' && rep.text) || (rep.status === '대기 중' && rep.questionId)) anyConnected = true;
          if (rep.status === '연결됨' && rep.text) noteActivity(rep.id, Date.now());
        });
        mergeServerMessages(data.messages, room);
        saveState();
        renderStream(); renderHeader(); scrollToBottom();
        refreshPresenceUI(true);
        await nap(pacing().gap, runId);
        continue;
      }
      for (var i = 0; i < replies.length; i++) {
        var rep = replies[i];
        var member = memberById(rep.id) || { id: rep.id, name: rep.name, tag: '', color: '#6B7A89' };
        var connected = rep.status === '연결됨' && rep.text;
        var waiting = rep.status === '대기 중' && rep.questionId;
        if (connected || waiting) anyConnected = true;
        if (connected) noteActivity(member.id, Date.now());
        addMessage(room, {
          type: 'speech', memberId: member.id, name: rep.name || member.name,
          tag: member.tag, color: member.color,
          text: connected ? rep.text : waiting ? '답을 기다리고 있어요… 몇 분 걸릴 수 있어요.' : '연결 전이에요.',
          round: r, source: connected || waiting ? 'api' : 'offline',
          pendingQuestionId: waiting ? rep.questionId : undefined
        });
        saveState(); renderStream(); renderHeader(); scrollToBottom();
        await nap(pacing().gap, runId);
      }
      if (!anyConnected) break; /* 전원 연결 전이면 라운드를 반복하지 않음 */
    }
    addMessage(room, { type: 'system', text: anyConnected
      ? '회의를 마쳤어요.'
      : '아직 연결된 AI가 없어 회의를 진행할 수 없어요. 연결되면 다시 열어 주세요.' });
    ui.meetingMode = false;
    saveState(); renderAll(); scrollToBottom();
  } catch (err) {
    removeTyping();
    if (!(err && err.name === 'AbortRun')) {
      addMessage(room, { type: 'system', text: '회의가 오류로 멈췄습니다 — ' + (err && err.message ? err.message : String(err)) });
      saveState(); renderStream();
    }
  } finally {
    if (rt.runId === runId) {
      rt.running = false;
      rt.paused = false;
      rt.kind = null;
      rt.typingMember = null;
      rt.inflight = null;
      renderHeader(); renderComposerArea(); renderStream(); renderRooms(); scrollToBottom();
      refreshPresenceUI(true);
    }
  }
}

function sendUserNote(text) {
  rt.queuedNotes.push(text);
  var room = currentRoom();
  if (room.shared) {
    postSharedMessage(text);
  } else {
    addMessage(room, { type: 'user', text: text, name: myName(), mine: true });
    saveState();
    renderStream(); renderRooms(); scrollToBottom();
  }
}

function primaryAction() {
  var text = composerInput.value.trim();
  if (stagedBusy) { toast('첨부를 올리는 중이에요…'); return; }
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
  if (!text && !stagedFiles.length) { composerInput.focus(); return; }
  composerInput.value = '';
  autosize();
  if (ui.meetingMode) {
    var mtext = stripMentions(text) || text;
    clearReply();
    if (stagedFiles.length) {
      flushStagedSend(text, { uploadOnly: true }).then(function (uploads) {
        var note = buildAttachNote(uploads);
        startMeeting(mtext ? (note ? mtext + '\n\n' + note : mtext) : note);
      });
      return;
    }
    startMeeting(mtext);
    return;
  }
  if (stagedFiles.length) {
    /* v6.8: 걸어 둔 사진/파일을 올린 뒤, 쓴 메시지가 있으면 그 첨부 URL을 붙여 AI에게 한 번에 보낸다. */
    flushStagedSend(text).then(function () { clearReply(); });
    return;
  }
  sendChatMessage(text);
  clearReply();
}

function autosize() {
  if (!composerInput) return;
  composerInput.style.height = 'auto';
  var h = Math.min(composerInput.scrollHeight, 140);
  composerInput.style.height = h + 'px';
}

/* ============================================================
 * 13. 방 관리 (주제별 단톡방 생성 · 전환 · 이름 변경 · 삭제 · 비우기)
 * ============================================================ */

var roomModalMode = 'new';
var roomModalTargetId = null;

function openRoomModal(mode, roomId) {
  if (rt.running) { toast('답을 준비하고 있어요. 끝난 뒤에 방을 바꿀 수 있어요.'); return; }
  roomModalMode = mode === 'rename' ? 'rename' : 'new';
  roomModalTargetId = roomId || null;
  var input = $('#newRoomInput');
  var titleEl = $('#newRoomTitle');
  var okBtn = $('#newRoomOk');
  if (!newRoomScrimEl || !input) return;
  if (roomModalMode === 'rename') {
    var r = findRoom(roomId);
    if (!r || r.shared || r.pairRoom) return;
    titleEl.textContent = '채팅방 이름 바꾸기';
    okBtn.textContent = '확인';
    input.value = r.title || '';
  } else {
    titleEl.textContent = '새 채팅방';
    okBtn.textContent = '확인';
    input.value = '';
  }
  newRoomScrimEl.hidden = false;
  requestAnimationFrame(function () {
    newRoomScrimEl.classList.add('show');
    setTimeout(function () { try { input.focus(); } catch (e) {} }, 60);
  });
  navPushLayer('modal:newroom');
}

function closeRoomModal(fromHistory) {
  if (!newRoomScrimEl) return;
  if (!fromHistory && navRequestBack('modal:newroom')) return;
  newRoomScrimEl.classList.remove('show');
  setTimeout(function () { newRoomScrimEl.hidden = true; }, 160);
}

function submitRoomModal() {
  var input = $('#newRoomInput');
  var val = String((input && input.value) || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!val) { toast('채팅방 이름을 입력해 주세요.'); if (input) input.focus(); return; }
  if (roomModalMode === 'rename') {
    var r = findRoom(roomModalTargetId);
    if (r && !r.shared) {
      /* v7.0: 옛 제목으로 서버 행([단톡방 주제: 옛 제목])이 새 방을 다시 만들지 않게 기록 */
      if (r.title && normTopicTitle(r.title) !== val) rememberDeletedTopicTitle(r.title);
      forgetDeletedTopicTitle(val);
      r.title = val; r.topic = val; r.updatedAt = Date.now();
      saveState();
      renderAll(); refreshPresenceUI(true);
      toast('이름을 바꿨어요.');
    }
    closeRoomModal();
    return;
  }
  /* v7.4.0: 모바일에서 새 방을 만들면 '새 채팅방' 모달 기록을 그대로 '대화방' 기록으로 바꿔 끼운다
     (뒤로가기 한 번이면 목록 — 모달 항목이 유령 기록으로 남지 않는다). 데스크톱은 모달 기록만 되돌린다. */
  if (isMobileView() && navTopLayer() === 'modal:newroom') {
    closeRoomModal(true);
    openTopicRoom(val, 'replace');
    return;
  }
  closeRoomModal();
  openTopicRoom(val);
}

function openTopicRoom(title, navMode) {
  if (rt.running) { toast('답을 준비하고 있어요. 끝난 뒤에 새 방을 만들 수 있어요.'); return null; }
  if (searchState.open) closeSearch();
  var room = makeTopicRoom(title);
  state.currentRoomId = room.id;
  state.lastReadAt[room.id] = Date.now();
  ui.meetingMode = false;
  saveState();
  if (isMobileView()) {
    document.body.classList.add('room-open');
    if (navMode === 'replace') navReplaceTopLayer('room'); else navPushLayer('room');
  }
  renderAll(); refreshPresenceUI(true);
  composerInput.focus();
  toast('‘' + room.title + '’ 채팅방을 만들었어요.');
  return room;
}

function newRoom() {
  openRoomModal('new');
}

function switchRoom(id) {
  var r = findRoom(id);
  if (!r) return;
  if (id !== state.currentRoomId) {
    if (rt.running) { toast('답을 준비하고 있어요. 끝난 뒤에 방을 옮길 수 있어요.'); return; }
    if (searchState.open) closeSearch();
    /* v6.9: 떠나는 방은 지금까지 다 본 것으로 표시한다(보고 있던 방에 안읽음이 잘못 남지 않게). */
    if (!state.lastReadAt) state.lastReadAt = {};
    state.lastReadAt[state.currentRoomId] = Date.now();
    state.currentRoomId = id;
    ui.meetingMode = false;
  }
  if (!state.lastReadAt) state.lastReadAt = {};
  state.lastReadAt[id] = Date.now();
  saveState();
  if (isMobileView()) { document.body.classList.add('room-open'); navPushLayer('room'); }
  renderAll(); refreshPresenceUI(true);
}

function deleteRoom(id) {
  var r = findRoom(id);
  if (!r) return;
  if (r.results) { toast('결과물 방은 삭제할 수 없어요.'); return; }
  if (r.pairRoom) { toast('AI 1:1 방은 삭제할 수 없어요.'); return; }
  if (r.shared) { toast('AI 회의실은 삭제할 수 없어요. 대화만 화면에서 숨기려면 설정의 방 비우기를 써 주세요.'); return; }
  if (rt.running) { toast('답을 준비하고 있어요. 끝난 뒤에 삭제할 수 있어요.'); return; }
  askConfirm('채팅방을 삭제할까요?', '‘' + r.title + '’ 채팅방과 대화 기록이 이 브라우저에서 지워집니다.', '삭제').then(function (ok) {
    if (!ok) return;
    var idx = state.rooms.indexOf(r);
    if (idx !== -1) state.rooms.splice(idx, 1);
    /* v7.0: 삭제한 주제 제목을 기록해 서버 [단톡방 주제: …] 행으로 방이 다시 생기지 않게 한다. */
    if (!r.shared && !r.results && !r.pairRoom && r.title) rememberDeletedTopicTitle(r.title);
    if (state.currentRoomId === r.id) state.currentRoomId = RESULTS_ROOM_ID;
    saveState();
    renderAll(); refreshPresenceUI(true);
    toast('‘' + r.title + '’ 채팅방을 삭제했어요.');
  });
}

function resetRoom() {
  var room = currentRoom();
  if (room.results) {
    toast('결과물 방은 비울 필요가 없어요. 각 항목의 “결과물에서 빼기”로 정리할 수 있어요.');
    return;
  }
  if (!room.messages.length && !rt.running) return;
  if (room.shared) {
    askConfirm('내 화면에서 대화를 숨길까요?',
      '지금까지의 공용 대화가 이 브라우저 화면에서만 숨겨집니다. 공용 기록과 다른 사람 화면(Muse 공간 포함)에는 그대로 남습니다.',
      '내 화면에서 숨기기').then(function (ok) {
      if (!ok) return;
      if (rt.running) stopRunning(null);
      state.clearedBeforeSeq = lastSeq;
      room.messages = [];
      room.topic = '';
      room.updatedAt = Date.now();
      ui.meetingMode = false;
      saveState();
      renderAll(); refreshPresenceUI(true);
      toast('내 화면에서만 숨겼어요. 공용 기록은 그대로예요.');
    });
    return;
  }
  askConfirm('이 방의 대화를 지울까요?',
    '‘' + room.title + '’ 방에 있는 대화만 이 브라우저에서 지워집니다. 다른 방과 공용 기록은 그대로예요.',
    '대화 지우기').then(function (ok) {
    if (!ok) return;
    if (rt.running) stopRunning(null);
    room.messages = [];
    room.updatedAt = Date.now();
    /* v6.9: 서버 주제 방 행이 다시 병합돼 되살아나지 않게, 지금까지의 seq는 비운 것으로 표시한다. */
    room.clearedBeforeSeq = lastSeq;
    ui.meetingMode = false;
    saveState();
    renderAll(); refreshPresenceUI(true);
    toast('이 방의 대화를 지웠어요.');
  });
}

/* ============================================================
 * 13-b. 메시지 동작 (복사 · 결과물로 보내기 · 회의실로 보기 · 빼기)
 * ============================================================ */

function findMsgById(room, id) {
  if (!room || !id) return null;
  var ms = room.messages || [];
  for (var i = 0; i < ms.length; i++) { if (ms[i] && ms[i].id === id) return ms[i]; }
  return null;
}
function messageCopyText(m) {
  if (!m) return '';
  if (m.type === 'conclusion') {
    var c = m.conclusion || {};
    var lines = ['최종 결론 — ' + (c.summary || '')];
    (c.decisions || []).forEach(function (x) { lines.push('· ' + x); });
    (c.risks || []).forEach(function (x) { lines.push('· ' + x); });
    (c.checklist || []).forEach(function (x) { lines.push('☐ ' + x); });
    return lines.join('\n');
  }
  return m.text || '';
}
function viewInShared(seq) {
  if (typeof seq !== 'number' || isNaN(seq)) return;
  state.currentRoomId = SHARED_ROOM_ID;
  if (!state.lastReadAt) state.lastReadAt = {};
  state.lastReadAt[SHARED_ROOM_ID] = Date.now();
  ui.meetingMode = false;
  saveState();
  if (isMobileView()) { document.body.classList.add('room-open'); navPushLayer('room'); }
  renderAll(); refreshPresenceUI(true);
  setTimeout(function () {
    var el = streamInnerEl.querySelector('[data-seq="' + seq + '"]');
    if (!el) { toast('AI 회의실에서 그 글을 찾지 못했어요 — 숨긴 구간일 수 있어요.'); return; }
    try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
    el.classList.add('flash');
    setTimeout(function () { el.classList.remove('flash'); }, 2100);
  }, 80);
}
function handleStreamAction(btn) {
  var act = btn.getAttribute('data-act');
  if (act === 'view') { viewInShared(Number(btn.getAttribute('data-seq'))); return; }
  if (act === 'jumpquote') { jumpToQuoted(btn.getAttribute('data-qmid') || (btn.closest('.bubble-line') ? btn.closest('.bubble-line').getAttribute('data-mid') : '')); return; }
  if (act === 'reply') {
    var rline = btn.closest ? btn.closest('.bubble-line') : null;
    var rm = rline ? findMsgById(currentRoom(), rline.getAttribute('data-mid')) : null;
    if (rm) setReplyTarget(rm);
    return;
  }
  var line = btn.closest ? btn.closest('.bubble-line') : null;
  var room = currentRoom();
  if (act === 'unpin') {
    var mU = line ? findMsgById(room, line.getAttribute('data-mid')) : null;
    if (mU && mU.pinId && unpinMessage(mU.pinId)) {
      rebuildResultsRoom(); renderStream(); renderRooms(); toast('결과물 방에서 뺐어요.');
    }
    return;
  }
  var m = line ? findMsgById(room, line.getAttribute('data-mid')) : null;
  if (!m) return;
  if (act === 'copy') { copyText(messageCopyText(m), '메시지를 복사했어요.'); return; }
  if (act === 'pin') {
    if (pinMessage(m)) { rebuildResultsRoom(); renderRooms(); toast('결과물 방에 찍어 뒀어요.'); }
    else toast('이미 결과물 방에 있어요.');
  }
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
  var sender = oneLine(concl.authorName || '자비스');
  var dt = fmtDateTime(concl.time);
  var summary = oneLine(c.summary || '');
  var content = '[AI 워룸 회의] ' + topic + ' — ' + summary;
  var status = '완료';
  var link = '';
  var memoParts = ['4인방 회의'];
  if (meta.rounds) memoParts.push(meta.rounds + '라운드');
  memoParts.push('백엔드 연결');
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
    lines.push('- 진행: ' + (meta.rounds || '-') + '라운드 · 백엔드 연결');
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
  if (!row) { toast('아직 완성된 회의 결론이 없어요. 회의 모드를 켜고 회의를 끝내 주세요.'); return Promise.resolve(false); }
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
      rounds: state.settings.rounds,
      speed: state.settings.speed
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
  toast('JSON 백업을 내려받았어요.');
}

function handleImportFile(file) {
  var reader = new FileReader();
  reader.onload = function () {
    var obj = null;
    try { obj = JSON.parse(String(reader.result || '')); } catch (e) { toast('JSON 파일을 읽지 못했어요.'); return; }
    if (!obj || obj.app !== 'ai-war-room' || !Array.isArray(obj.rooms)) { toast('이 앱의 백업 파일이 아닙니다.'); return; }
    askConfirm('백업을 복원할까요?', '멤버·설정만 복원합니다. 대화는 서버 공용 기록이 원본이라 백업으로 덮어쓰지 않습니다.', '복원').then(function (ok) {
      if (!ok) return;
      if (rt.running) stopRunning(null);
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
        if ([1, 2, 3].indexOf(Number(obj.settings.rounds)) !== -1) state.settings.rounds = Number(obj.settings.rounds);
        if (obj.settings.speed === 'fast' || obj.settings.speed === 'normal') state.settings.speed = obj.settings.speed;
      }
      ui.meetingMode = false;
      saveState();
      renderAll();
      fetchSharedMessages(true);
      toast('멤버·설정을 복원했어요. 대화는 공용 기록 그대로예요.');
    });
  };
  reader.readAsText(file, 'utf-8');
}

/* ============================================================
 * 15-a. 자료함(톡서랍) — 링크 · 결과물 · 메모/링크 추가
 *   서버(ai-war-room-api)는 건드리지 않고 기존 대화 + 이 브라우저 localStorage만으로 동작합니다.
 * ============================================================ */

var URL_RE = /https?:\/\/[^\s<>"']+/g;

function extractUrls(text) {
  var out = [];
  String(text == null ? '' : text).replace(URL_RE, function (raw) {
    var t = trimUrlTail(raw);
    if (t[0]) out.push(t[0]);
    return raw;
  });
  return out;
}
function uniqueUrls(text) {
  var seen = {}, out = [];
  extractUrls(text).forEach(function (u) { if (!seen[u]) { seen[u] = 1; out.push(u); } });
  return out;
}
function domainOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) {
    var m = /^https?:\/\/([^\/?#]+)/i.exec(String(url || ''));
    return m ? m[1].replace(/^www\./, '') : '';
  }
}
function roomLabelOf(r) {
  if (!r) return '';
  if (r.results) return '결과물';
  if (r.shared) return 'AI 회의실';
  return (r.title || '주제 방');
}
function collectDrawerLinks(scope) {
  var rooms = scope === 'all' ? state.rooms : [currentRoom()];
  var list = [];
  rooms.forEach(function (r) {
    (r.messages || []).forEach(function (m) {
      if (!m || m.welcome) return;
      var text = m.type === 'conclusion' ? messageCopyText(m) : (m.text || '');
      if (!text) return;
      var urls = uniqueUrls(text);
      if (!urls.length) return;
      var who = m.type === 'user' ? (m.name || myName()) : (m.name || '멤버');
      urls.forEach(function (u) {
        list.push({ url: u, domain: domainOf(u), who: who, time: m.time || 0, roomId: r.id, roomLabel: roomLabelOf(r), snippet: clip(oneLine(text), 110), source: 'message' });
      });
    });
  });
  (state.memos || []).forEach(function (mm) {
    if (scope !== 'all' && mm.roomId !== state.currentRoomId) return;
    var urls = uniqueUrls((mm.title || '') + ' ' + (mm.text || ''));
    if (!urls.length) return;
    var owner = findRoom(mm.roomId);
    urls.forEach(function (u) {
      list.push({
        url: u, domain: domainOf(u), who: '메모' + (mm.title ? ' · ' + mm.title : ''), time: mm.createdAt || 0,
        roomId: mm.roomId, roomLabel: roomLabelOf(owner || { title: '자료함' }), snippet: clip(oneLine(mm.text || mm.title || ''), 110),
        source: 'memo', memoId: mm.id
      });
    });
  });
  /* 같은 URL은 최신 것만 남긴다 */
  list.sort(function (a, b) { return (b.time || 0) - (a.time || 0); });
  var seen = {}, out = [];
  list.forEach(function (it) { if (seen[it.url]) return; seen[it.url] = 1; out.push(it); });
  return out;
}

function collectDrawerResults() {
  var room = resultsRoom();
  var items = ((room && room.messages) || []).filter(function (m) {
    return m && (m.resultKind === 'result' || m.resultKind === 'pin' || m.resultKind === 'reply');
  });
  items.sort(function (a, b) { return (b.time || 0) - (a.time || 0); });
  return items;
}

function collectDrawerFiles(scope) {
  var rooms = scope === 'all' ? state.rooms : [currentRoom()];
  var list = [];
  rooms.forEach(function (r) {
    (r.messages || []).forEach(function (m) {
      if (!m || m.welcome) return;
      var text = m.type === 'conclusion' ? messageCopyText(m) : (m.text || '');
      var atts = findAttachments(text);
      if (!atts.length) return;
      var who = m.type === 'user' ? (m.name || myName()) : (m.name || '멤버');
      atts.forEach(function (a) {
        list.push({ name: betterAttachmentName(a), url: a.url, isImage: a.isImage, who: who, time: m.time || 0, roomId: r.id, roomLabel: roomLabelOf(r) });
      });
    });
  });
  (state.memos || []).forEach(function (mm) {
    if (scope !== 'all' && mm.roomId !== state.currentRoomId) return;
    findAttachments((mm.title || '') + ' ' + (mm.text || '')).forEach(function (a) {
      var owner = findRoom(mm.roomId);
      list.push({
        name: betterAttachmentName(a) || mm.title || '파일', url: a.url, isImage: a.isImage,
        who: '메모' + (mm.title ? ' · ' + mm.title : ''), time: mm.createdAt || 0,
        roomId: mm.roomId, roomLabel: roomLabelOf(owner || { title: '자료함' })
      });
    });
  });
  list.sort(function (a, b) { return (b.time || 0) - (a.time || 0); });
  var seen = {}, out = [];
  list.forEach(function (it) { if (seen[it.url]) return; seen[it.url] = 1; out.push(it); });
  return out;
}

function downloadTextFile(text, filename, mime) {
  try {
    var blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast(filename + ' 파일을 저장했어요.');
  } catch (e) { toast('파일을 저장하지 못했어요.'); }
}
function stampNow() {
  var d = new Date();
  return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes());
}
function safeFileName(s) { return String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || 'item'; }
function resultItemMarkdown(m) {
  return '### ' + (m.name || '멤버') + ' · ' + fmtDateTime(m.time) + (typeof m.seq === 'number' ? ' · seq ' + m.seq : '') + '\n\n' + String(messageCopyText(m) || '').trim() + '\n';
}
function resultsMarkdownAll(items) {
  var lines = ['# AI 팀 결과물', '', '- 내려받은 시각: ' + fmtDateTime(Date.now()), '- 항목: ' + items.length + '개', '', '---', ''];
  items.forEach(function (m) { lines.push(resultItemMarkdown(m)); });
  return lines.join('\n');
}
function resultsTxtAll(items) {
  return 'AI 팀 결과물 (' + items.length + '개)\n' + fmtDateTime(Date.now()) + '\n\n' + items.map(function (m) {
    return '■ ' + (m.name || '멤버') + ' · ' + fmtDateTime(m.time) + '\n' + String(messageCopyText(m) || '').trim();
  }).join('\n\n---\n\n') + '\n';
}

function openDrawer() {
  if (!drawerSheetEl) return;
  if (drawerSheetEl.classList.contains('open')) return;
  renderDrawer();
  drawerSheetEl.classList.add('open');
  drawerSheetEl.setAttribute('aria-hidden', 'false');
  drawerScrimEl.classList.add('show');
  navPushLayer('overlay:drawer');
}
function closeDrawer(fromHistory) {
  if (!drawerSheetEl) return;
  if (!drawerSheetEl.classList.contains('open')) return;
  if (!fromHistory && navRequestBack('overlay:drawer')) return;
  drawerSheetEl.classList.remove('open');
  drawerSheetEl.setAttribute('aria-hidden', 'true');
  drawerScrimEl.classList.remove('show');
}

function renderDrawer() {
  var body = drawerBodyEl;
  if (!body) return;
  var tab = ui.drawer.tab || 'links';
  var scope = ui.drawer.scope === 'all' ? 'all' : 'room';
  var tabs = document.querySelectorAll('[data-dtab]');
  for (var ti = 0; ti < tabs.length; ti++) {
    var on = tabs[ti].getAttribute('data-dtab') === tab;
    tabs[ti].classList.toggle('on', on);
    tabs[ti].setAttribute('aria-selected', on ? 'true' : 'false');
  }
  var scopeWrap = $('#drawerScope');
  if (scopeWrap) scopeWrap.hidden = (tab !== 'links' && tab !== 'files');
  var segBtns = document.querySelectorAll('#drawerScopeSeg [data-scope]');
  for (var si = 0; si < segBtns.length; si++) segBtns[si].classList.toggle('on', segBtns[si].getAttribute('data-scope') === scope);
  var note = $('#drawerScopeNote');
  if (note) note.textContent = scope === 'all' ? '모든 방의 메시지·메모에서 찾아요' : '지금 보고 있는 방에서 찾아요';

  if (tab === 'links') {
    var links = collectDrawerLinks(scope);
    var html = '<div class="drawer-sum"><span>링크 ' + links.length + '개</span><span class="grow"></span></div>';
    if (!links.length) html += '<div class="dempty">아직 공유된 링크가 없어요.<br>대화에 https:// 주소를 붙이면 여기에 자동으로 모여요.</div>';
    links.forEach(function (it) {
      html += '<div class="ditem">' +
        '<div class="ditem-top"><span class="dchip">' + esc(it.domain || 'link') + '</span>' +
        '<span class="dname">' + esc(it.who) + '</span>' +
        (scope === 'all' ? '<span class="dchip room">' + esc(it.roomLabel) + '</span>' : '') +
        '<span class="dtime">' + esc(fmtRoomListTime(it.time)) + '</span></div>' +
        '<a class="durl" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">' + esc(clip(it.url, 140)) + '</a>' +
        (it.snippet ? '<div class="dsnip">' + esc(it.snippet) + '</div>' : '') +
        '<div class="dactions">' +
        '<a class="dbtn y" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">열기</a>' +
        '<button type="button" class="dbtn" data-dact="copy-url" data-url="' + esc(it.url) + '">링크 복사</button>' +
        (!it.memoId && it.roomId !== state.currentRoomId ? '<button type="button" class="dbtn" data-dact="goto-room" data-room="' + esc(it.roomId) + '">방으로</button>' : '') +
        '</div></div>';
    });
    body.innerHTML = html;
    return;
  }

  if (tab === 'files') {
    var files = collectDrawerFiles(scope);
    var hf = '<div class="drawer-sum"><span>파일 ' + files.length + '개</span><span class="grow"></span><span class="dscope-note">한 파일 8MB</span></div>';
    if (!files.length) hf += '<div class="dempty">아직 공유된 파일이 없어요.<br>대화창 왼쪽 <b>＋</b> 버튼으로 사진·PDF·문서를 올리면 여기에도 모여요.</div>';
    files.forEach(function (it) {
      hf += '<div class="ditem dfitem">' +
        (it.isImage
          ? '<a class="dfthumb" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(it.url) + '" alt="' + esc(it.name || '이미지') + '" loading="lazy"></a>'
          : '<span class="dfico">' + fileIconFor(it.name || it.url) + '</span>') +
        '<div class="dfmain">' +
        '<div class="ditem-top"><span class="dname">' + esc(it.name || fileNameFromUrl(it.url)) + '</span>' +
        (scope === 'all' ? '<span class="dchip room">' + esc(it.roomLabel) + '</span>' : '') +
        '<span class="dtime">' + esc(fmtRoomListTime(it.time)) + '</span></div>' +
        '<div class="dsnip">' + esc(it.who) + ' · ' + esc((extOf(it.name || it.url) || 'file').toUpperCase()) + '</div>' +
        '<div class="dactions">' +
        '<a class="dbtn y" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">열기</a>' +
        '<button type="button" class="dbtn" data-dact="copy-url" data-url="' + esc(it.url) + '">링크 복사</button>' +
        (it.roomId && it.roomId !== state.currentRoomId ? '<button type="button" class="dbtn" data-dact="goto-room" data-room="' + esc(it.roomId) + '">방으로</button>' : '') +
        '</div></div></div>';
    });
    body.innerHTML = hf;
    return;
  }

  if (tab === 'results') {
    var items = collectDrawerResults();
    var html2 = '<div class="drawer-sum"><span>결과물 · ' + items.length + '개</span><span class="grow"></span>' +
      '<button type="button" class="dbtn" data-dact="dl-md-all"' + (items.length ? '' : ' disabled') + '>전체 .md</button>' +
      '<button type="button" class="dbtn" data-dact="dl-txt-all"' + (items.length ? '' : ' disabled') + '>전체 .txt</button></div>';
    if (!items.length) html2 += '<div class="dempty">아직 결과물이 없어요.<br>AI 회의실에서 글에 <b>결과물로 보내기</b>를 누르거나, 결과가 <b>[결과]</b> 태그로 오면 여기 모여요.</div>';
    items.forEach(function (m) {
      var isPin = m.resultKind === 'pin';
      var badge = isPin ? '찍어 둔 글' : (m.resultKind === 'result' ? '결과' : '답');
      html2 += '<div class="ditem">' +
        '<div class="ditem-top"><span class="dchip room">' + badge + '</span>' +
        '<span class="dname">' + esc(m.name || '멤버') + '</span>' +
        '<span class="dtime">' + esc(fmtKoreanTime(m.time)) + '</span></div>' +
        '<div class="dtxt">' + esc(clip(m.text || '', 280)) + '</div>' +
        '<div class="dactions">' +
        '<button type="button" class="dbtn" data-dact="copy-result" data-mid="' + esc(m.id || '') + '">복사</button>' +
        (typeof m.seq === 'number' ? '<button type="button" class="dbtn" data-dact="view-result" data-seq="' + m.seq + '">AI 회의실에서 보기</button>' : '') +
        '<button type="button" class="dbtn" data-dact="dl-md-one" data-mid="' + esc(m.id || '') + '">.md</button>' +
        '<button type="button" class="dbtn" data-dact="dl-txt-one" data-mid="' + esc(m.id || '') + '">.txt</button>' +
        '</div></div>';
    });
    body.innerHTML = html2;
    return;
  }

  /* 메모·링크 추가 탭 */
  var memos = (state.memos || []).slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  var html3 = '<div class="dform">' +
    '<label class="dlabel" for="memoTitle">제목 <span>(선택)</span></label>' +
    '<input type="text" id="memoTitle" class="dinput" maxlength="60" placeholder="메모 제목" autocomplete="off">' +
    '<label class="dlabel" for="memoText">링크(URL) 또는 메모</label>' +
    '<textarea id="memoText" class="dinput dtextarea" rows="3" placeholder="링크 또는 메모"></textarea>' +
    '<button type="button" class="dbtn y dsubmit" data-dact="memo-add">＋ 자료함에 저장</button>' +
    '<p class="dnote">메모·링크는 이 브라우저에만 저장돼요. 파일은 대화창 왼쪽 ＋ 버튼으로 올려 공유할 수 있어요(한 파일 8MB까지).</p>' +
    '</div>';
  html3 += '<div class="dsec-title">저장된 메모 · 링크 ' + memos.length + '개</div>';
  if (!memos.length) html3 += '<div class="dempty">아직 저장한 메모가 없어요.</div>';
  memos.forEach(function (mm) {
    var urls = uniqueUrls((mm.title || '') + ' ' + (mm.text || ''));
    var owner = findRoom(mm.roomId);
    html3 += '<div class="ditem">' +
      '<div class="ditem-top"><span class="dchip room">' + esc(roomLabelOf(owner || { title: '자료함' })) + '</span>' +
      '<span class="dname">' + esc(mm.title || '메모') + '</span>' +
      '<span class="dtime">' + esc(fmtRoomListTime(mm.createdAt)) + '</span></div>' +
      (mm.text ? '<div class="dtxt">' + esc(mm.text) + '</div>' : '') +
      '<div class="dactions">' +
      urls.map(function (u) { return '<a class="dbtn y" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">열기</a>'; }).join('') +
      '<button type="button" class="dbtn" data-dact="memo-copy" data-memo="' + esc(mm.id) + '">복사</button>' +
      '<button type="button" class="dbtn" data-dact="memo-del" data-memo="' + esc(mm.id) + '">삭제</button>' +
      '</div></div>';
  });
  body.innerHTML = html3;
}

function addMemoFromDrawer() {
  var titleEl = $('#memoTitle'), textEl = $('#memoText');
  var title = String((titleEl && titleEl.value) || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  var text = String((textEl && textEl.value) || '').trim().slice(0, 2000);
  if (!title && !text) { toast('제목이나 내용을 적어 주세요.'); if (textEl) textEl.focus(); return; }
  if (!state.memos) state.memos = [];
  state.memos.push({ id: uid(), roomId: state.currentRoomId, title: title, text: text, createdAt: Date.now() });
  saveState();
  renderDrawer();
  toast('자료함에 저장했어요.' + (uniqueUrls(title + ' ' + text).length ? ' 링크 탭에서도 볼 수 있어요.' : ''));
}
function handleDrawerAction(btn) {
  var act = btn.getAttribute('data-dact');
  if (act === 'copy-url') { copyText(btn.getAttribute('data-url') || '', '링크를 복사했어요.'); return; }
  if (act === 'goto-room') {
    var rid = btn.getAttribute('data-room');
    closeDrawer();
    switchRoom(rid);
    return;
  }
  if (act === 'memo-add') { addMemoFromDrawer(); return; }
  if (act === 'memo-del') {
    var mid0 = btn.getAttribute('data-memo');
    state.memos = (state.memos || []).filter(function (mm) { return mm.id !== mid0; });
    saveState(); renderDrawer(); toast('메모를 지웠어요.');
    return;
  }
  if (act === 'memo-copy') {
    var id0 = btn.getAttribute('data-memo');
    var memo = (state.memos || []).filter(function (mm) { return mm.id === id0; })[0];
    if (memo) copyText((memo.title ? memo.title + '\n' : '') + (memo.text || ''), '메모를 복사했어요.');
    return;
  }
  var items = collectDrawerResults();
  if (act === 'dl-md-all') { downloadTextFile(resultsMarkdownAll(items), 'ai-결과물-' + stampNow() + '.md', 'text/markdown'); return; }
  if (act === 'dl-txt-all') { downloadTextFile(resultsTxtAll(items), 'ai-결과물-' + stampNow() + '.txt', 'text/plain'); return; }
  if (act === 'view-result') { closeDrawer(); viewInShared(Number(btn.getAttribute('data-seq'))); return; }
  var mid = btn.getAttribute('data-mid');
  var msg = null;
  for (var i = 0; i < items.length; i++) { if (items[i].id === mid) { msg = items[i]; break; } }
  if (!msg) return;
  if (act === 'copy-result') { copyText(resultItemMarkdown(msg), '결과물을 복사했어요.'); return; }
  if (act === 'dl-md-one') { downloadTextFile('# 결과물\n\n' + resultItemMarkdown(msg), '결과물-' + safeFileName(msg.name || '멤버') + '-' + stampNow() + '.md', 'text/markdown'); return; }
  if (act === 'dl-txt-one') { downloadTextFile('■ ' + (msg.name || '멤버') + ' · ' + fmtDateTime(msg.time) + '\n\n' + String(messageCopyText(msg) || '').trim() + '\n', '결과물-' + safeFileName(msg.name || '멤버') + '-' + stampNow() + '.txt', 'text/plain'); return; }
}

/* ============================================================
 * 15-b. 파일 첨부 · 이미지 · 파일 카드 (POST /api/upload)
 *   - ＋ 버튼으로 사진·PDF·문서를 올리면 서버에 저장되고 공용 기록에 📎 파일명 + URL 행이 남는다.
 *   - 이미지 URL은 말풍선 안에 썸네일, 일반 파일은 파일 카드로 그린다.
 * ============================================================ */
var MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
var IMG_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif)(\?|#|$)/i;
var FILE_EXT_RE = /\.(pdf|docx?|hwp|hwpx|pptx?|xlsx?|zip|tar|gz|7z|rar|txt|md|csv|json|xml|mp4|mov|webm|mp3|wav|m4a)(\?|#|$)/i;

function extOf(nameOrUrl) {
  var s = String(nameOrUrl || '').split(/[?#]/)[0];
  var m = /\.([a-z0-9]{1,8})$/i.exec(s);
  return m ? m[1].toLowerCase() : '';
}
function fileNameFromUrl(url) {
  try {
    var p = new URL(url).pathname.split('/').filter(Boolean).pop() || 'file';
    return decodeURIComponent(p);
  } catch (e) { return 'file'; }
}
function mimeFromName(name) {
  var e = extOf(name);
  var map = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', heic: 'image/heic',
    pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', zip: 'application/zip',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    hwp: 'application/x-hwp', hwpx: 'application/hwp+zip', mp4: 'video/mp4', mp3: 'audio/mpeg'
  };
  return map[e] || 'application/octet-stream';
}
/* 메시지 글에서 첨부(📎 파일명 (크기) URL · 📎 파일명 + URL · 이미지/파일 확장자 URL)를 찾는다. */
function findAttachments(text) {
  text = String(text == null ? '' : text);
  var out = [];
  var used = {};
  var idx = text.indexOf('📎');
  var clipLen = '📎'.length; /* 서로게이트 페어 2코드 단위 */
  while (idx !== -1) {
    var nextIdx = text.indexOf('📎', idx + clipLen);
    var chunk = text.slice(idx + clipLen, nextIdx === -1 ? text.length : nextIdx);
    var chunkUrls = uniqueUrls(chunk);
    if (chunkUrls.length) {
      var u = chunkUrls[0];
      if (!used[u]) {
        used[u] = 1;
        var head = chunk.slice(0, chunk.indexOf(u));
        var nm = head.split('\n')[0].replace(/\+\s*$/, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
        out.push({ raw: u, name: nm || fileNameFromUrl(u), url: u, isImage: IMG_EXT_RE.test(nm) || IMG_EXT_RE.test(u) });
      }
    }
    idx = nextIdx;
  }
  uniqueUrls(text).forEach(function (u) {
    if (used[u]) return;
    if (IMG_EXT_RE.test(u) || FILE_EXT_RE.test(u)) {
      used[u] = 1;
      out.push({ raw: u, name: fileNameFromUrl(u), url: u, isImage: IMG_EXT_RE.test(u) });
    }
  });
  return out;
}
function fileIconFor(name) {
  var e = extOf(name);
  if (IMG_EXT_RE.test('.' + e)) return '🖼️';
  if (e === 'pdf') return '📕';
  if (e === 'zip' || e === 'tar' || e === 'gz' || e === '7z' || e === 'rar') return '🗜️';
  if (e === 'doc' || e === 'docx' || e === 'hwp' || e === 'hwpx') return '📄';
  if (e === 'xls' || e === 'xlsx' || e === 'csv') return '📊';
  if (e === 'ppt' || e === 'pptx') return '📽️';
  if (e === 'mp4' || e === 'mov' || e === 'webm') return '🎬';
  if (e === 'mp3' || e === 'wav' || e === 'm4a') return '🎵';
  return '📎';
}
/* ---------- v7.2: 깨진 파일 이름 표시 개선 ----------
   파일명이 밑줄만 길게 이어진 깨진 이름(예: __________________.pptx)이면
   ① 같은 파일 URL을 가진 다른 메시지(서버 기록·방 기록)의 읽기 좋은 이름 → ② URL 경로의 사람이 읽을 이름
   → ③ '첨부 파일 (.pptx)' 깔끔한 폴백 순으로 보여 준다. */
var BROKEN_FILE_NAME_RE = /_{4,}/;
var GENERATED_UPLOAD_NAME_RE = /^\d{10,}-[a-z0-9]{4,12}\.[a-z0-9]{1,8}$/i;
function isBrokenFileName(name) {
  return BROKEN_FILE_NAME_RE.test(String(name == null ? '' : name).trim());
}
function cleanAttachmentNameCandidate(raw) {
  var n = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
  if (!n) return '';
  n = n.replace(/\s*\([^)]*\)\s*$/, '').trim(); /* 크기 표기 제거 */
  if (!n || isBrokenFileName(n)) return '';
  if (!/\.[a-z0-9]{1,8}$/i.test(n)) return '';
  if (GENERATED_UPLOAD_NAME_RE.test(n)) return ''; /* 1798…-ab12cd 같은 자동 생성 이름은 안 쓴다 */
  return n;
}
function betterAttachmentName(a) {
  var name = String((a && a.name) || '').replace(/\s+/g, ' ').trim();
  var url = (a && a.url) || '';
  var ext = extOf(name || url);
  if (!isBrokenFileName(name)) return name || fileNameFromUrl(url);
  var best = '';
  function consider(text) {
    if (!text || text.indexOf(url) === -1) return;
    findAttachments(text).forEach(function (x) {
      if (!x || x.url !== url) return;
      var cand = cleanAttachmentNameCandidate(x.name);
      if (cand && (!best || cand.length > best.length)) best = cand;
    });
  }
  Object.keys(allServerRows).forEach(function (k) { consider(String((allServerRows[k] && allServerRows[k].text) || '')); });
  (state.rooms || []).forEach(function (r) {
    (r.messages || []).forEach(function (m) { if (m && typeof m.text === 'string') consider(m.text); });
  });
  if (best) return best;
  var fromUrl = fileNameFromUrl(url);
  if (fromUrl && !isBrokenFileName(fromUrl) && !GENERATED_UPLOAD_NAME_RE.test(fromUrl)) return fromUrl;
  return '첨부 파일' + (ext ? ' (.' + ext + ')' : '');
}
function attachmentHtml(a) {
  var shownName = betterAttachmentName(a);
  if (a.isImage) {
    return '<a class="att-img" href="' + esc(a.url) + '" target="_blank" rel="noopener noreferrer" title="크게 보기">' +
      '<img src="' + esc(a.url) + '" alt="' + esc(shownName || '이미지') + '" loading="lazy"></a>';
  }
  var e = extOf(a.name || a.url);
  return '<a class="att-file" href="' + esc(a.url) + '" target="_blank" rel="noopener noreferrer">' +
    '<span class="att-ico">' + fileIconFor(a.name || a.url) + '</span>' +
    '<span class="att-info"><span class="att-name">' + esc(shownName || fileNameFromUrl(a.url)) + '</span>' +
    '<span class="att-ext">' + esc((e || 'FILE').toUpperCase()) + ' · 열기</span></span>' +
    '<span class="att-open" aria-hidden="true">↗</span></a>';
}
function parseQuotedReply(text) {
  var s = String(text == null ? '' : text);
  var m = /^\[답장 \| ([^:\]\n]+): ([^\]\n]*)\]\s*\n?/.exec(s);
  if (!m) return null;
  return { to: m[1].trim(), snippet: m[2].trim(), rest: s.slice(m[0].length) };
}
function quoteBlockHtml(m, qr) {
  if (!qr) return '';
  return '<button type="button" class="quote-block" data-act="jumpquote" data-qmid="' + esc(m.id || '') + '" title="원본 메시지로 이동">' +
    '<span class="quote-to">' + esc(qr.to) + '에게 답장</span>' +
    '<span class="quote-snip">' + esc(clip(oneLine(qr.snippet), 60)) + '</span></button>';
}
function renderBubbleContent(m) {
  var text = String(m.text == null ? '' : m.text);
  var qr = m.type === 'welcome' ? null : parseQuotedReply(text);
  var quoteHtml = quoteBlockHtml(m, qr);
  if (qr) text = qr.rest;
  var atts = findAttachments(text);
  if (!atts.length) return quoteHtml + (text ? (m.type === 'user' ? esc(text) : renderRichText(text)) : '');
  var rest = text;
  atts.forEach(function (a) {
    rest = rest.split(a.url).join(' ');
    if (a.raw && a.raw !== a.url) rest = rest.split(a.raw).join(' ');
    if (a.name) rest = rest.split(a.name).join(' ');
  });
  rest = rest.replace(/📎/g, ' ').replace(/\([0-9.,]+\s*(B|KB|MB|GB)\)/gi, ' ').replace(/\s*\+\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^📎/.test(text.trim())) rest = '';
  var html = '';
  atts.forEach(function (a) { html += attachmentHtml(a); });
  if (rest) html += '<div class="att-text">' + (m.type === 'user' ? esc(rest) : renderRichText(rest)) + '</div>';
  return quoteHtml + html;
}

/* ---------- 답장(인용) 상태 · 컴포저 미리보기 바 ---------- */
var replyTarget = null;
function updateReplyBar() {
  if (!replyBarEl) return;
  if (!replyTarget) { replyBarEl.hidden = true; return; }
  if (replyToLabelEl) replyToLabelEl.textContent = replyTarget.name + '에게 답장';
  if (replySnipEl) replySnipEl.textContent = clip(oneLine(replyTarget.snippet), 70);
  replyBarEl.hidden = false;
}
function setReplyTarget(m) {
  if (!m) return;
  var who = m.name || (m.type === 'user' ? myName() : '멤버');
  var qr = parseQuotedReply(m.text);
  var raw = qr ? qr.rest : String(m.text || '');
  replyTarget = { mid: m.id || '', name: who, snippet: clip(oneLine(raw), 60) };
  updateReplyBar();
  closeMentionPopup();
  closePlusMenu();
  composerInput.focus();
}
function clearReply() {
  replyTarget = null;
  updateReplyBar();
}
function replyPrefixFor(target) {
  if (!target) return '';
  return '[답장 | ' + target.name + ': ' + target.snippet + ']\n';
}
function jumpToQuoted(msgId) {
  var room = currentRoom();
  var m = findMsgById(room, msgId);
  if (!m) return;
  var qr = parseQuotedReply(m.text);
  if (!qr) return;
  var ms = room.messages || [];
  var idx = ms.indexOf(m);
  var target = null;
  for (var i = (idx === -1 ? ms.length - 1 : idx - 1); i >= 0; i--) {
    var x = ms[i];
    if (!x || (x.type !== 'user' && x.type !== 'speech')) continue;
    var xn = x.name || (x.type === 'user' ? myName() : '');
    if (xn !== qr.to) continue;
    if (oneLine(x.text || '').indexOf(qr.snippet) !== -1) { target = x; break; }
  }
  if (!target) { toast('원본 메시지를 찾지 못했어요.'); return; }
  var sel = (window.CSS && CSS.escape) ? CSS.escape(target.id) : target.id;
  var el = streamInnerEl.querySelector('[data-mid="' + sel + '"]');
  if (!el) { toast('원본 메시지가 화면에 없어요.'); return; }
  try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
  el.classList.add('flash');
  setTimeout(function () { el.classList.remove('flash'); }, 2100);
}

function readFileBase64(file) {
  return new Promise(function (resolve, reject) {
    var fr = new FileReader();
    fr.onload = function () {
      var s = String(fr.result || '');
      var idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    fr.onerror = function () { reject(new Error('파일을 읽지 못했어요.')); };
    fr.readAsDataURL(file);
  });
}
function extractUploadRows(data) {
  var rows = [];
  if (!data || typeof data !== 'object') return rows;
  if (data.message && typeof data.message.seq === 'number') rows.push(data.message);
  if (data.row && typeof data.row.seq === 'number') rows.push(data.row);
  if (Array.isArray(data.messages)) data.messages.forEach(function (r) { if (r && typeof r.seq === 'number') rows.push(r); });
  return rows;
}
async function uploadSingleFile(file, room, opts) {
  opts = opts || {};
  var clientId = newClientId();
  var optimistic = null;
  if (room.results) {
    optimistic = { id: uid(), clientId: clientId, text: '📎 ' + file.name, name: myName(), time: Date.now(), seq: null };
    state.results.sent.push(optimistic);
    saveState();
    rebuildResultsRoom();
  } else {
    optimistic = addMessage(room, { type: 'user', text: '📎 ' + file.name + '\n올리는 중…', name: myName(), mine: true, clientId: clientId, uploading: true });
  }
  renderStream({ forceBottom: true });
  renderRooms();
  if (!opts.quiet) toast(file.name + ' 올리는 중…');
  try {
    var b64 = await readFileBase64(file);
    var mime = file.type || mimeFromName(file.name);
    /* v7.0: 주제 방·1:1 방에서 올리면 어느 방의 첨부인지 `room` 필드로도 함께 보낸다.
       (백엔드가 아직 무시해도 안전 · 본문 [단톡방 주제: …] 표시와 같은 이름) */
    var uploadPayload = { name: myName(), fileName: file.name, mime: mime, dataBase64: b64, clientId: clientId };
    if (room && room.title && !room.shared && !room.results) uploadPayload.room = String(room.title).slice(0, 60);
    var res = await fetch(API_BASE + '/api/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(uploadPayload)
    });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error((data && (data.error || data.message)) || ('HTTP ' + res.status));
    var rows = extractUploadRows(data);
    var shared = sharedRoom();
    if (rows.length) {
      if (room.results) {
        attachSentSeq(optimistic, rows);
        var row0 = rows[0];
        optimistic.text = stripTopicPrefix(row0.text || ('📎 ' + file.name));
        optimistic.name = row0.name || myName();
        saveState();
        mergeServerMessages(rows, shared);
      } else if (room.shared) {
        mergeServerMessages(rows, shared);
      } else {
        /* 주제 방: 이 방에 표시하고, 공용 회의실에는 섞이지 않게 topicRowSeqs로 묶는다 */
        mergeServerMessages(rows, room);
      }
      rebuildResultsRoom();
      saveState();
      renderStream(); renderRooms(); renderHeader();
      refreshPresenceUI(true);
      if (!opts.quiet) toast(file.name + ' 올렸어요.');
      return { url: String((data && data.url) || (rows[0] && uniqueUrls(rows[0].text)[0]) || ''), row: rows[0] || null };
    } else {
      /* 응답에 행이 없으면 공용 기록을 다시 받아 온다 */
      if (room.results) { optimistic.text = '📎 ' + file.name; saveState(); rebuildResultsRoom(); }
      setTimeout(function () { fetchSharedMessages(false); }, 600);
      if (!opts.quiet) toast(file.name + ' 올렸어요.');
      return { url: String((data && data.url) || ''), row: null };
    }
  } catch (err) {
    /* 실패: 올리는 중 표시를 되돌린다 */
    if (room.results) {
      state.results.sent = state.results.sent.filter(function (x) { return x !== optimistic; });
      saveState(); rebuildResultsRoom();
    } else {
      var idx = room.messages.indexOf(optimistic);
      if (idx !== -1) room.messages.splice(idx, 1);
      if (!room.shared) saveState();
    }
    renderStream(); renderRooms();
    toast('업로드 실패 — ' + (err && err.message ? err.message : String(err)));
    return null;
  }
}
async function handleAttachmentFiles(fileList) {
  var files = Array.prototype.slice.call(fileList || []);
  if (!files.length) return;
  var room = currentRoom();
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    if (f.size > MAX_UPLOAD_BYTES) {
      toast(f.name + ' — 한 파일당 8MB까지 올릴 수 있어요. (' + (f.size / (1024 * 1024)).toFixed(1) + 'MB)');
      continue;
    }
    await uploadSingleFile(f, room);
  }
}

/* ---------- v6.8: 보낼 첨부 미리 걸어 두기 (붙여넣기 · 드래그&드롭 · ＋) ----------
   사진/파일을 고르면 바로 올리지 않고 입력창 위에 미리보기 칩으로 걸어 둔다.
   메시지를 써서 한 번에 보내면 업로드한 파일 URL을 그 말(이름을 부른 AI)에게 함께 보낸다. */
var stagedFiles = [];   /* [{ id, file, previewUrl }] */
var stagedBusy = false; /* 업로드+전송 중 중복 전송 방지 */
var stagedSeq = 0;

function stageFiles(fileList) {
  var files = Array.prototype.slice.call(fileList || []);
  if (!files.length) return [];
  var added = [];
  files.forEach(function (f) {
    if (!f) return;
    if (typeof f.size === 'number' && f.size > MAX_UPLOAD_BYTES) {
      toast((f.name || '파일') + ' — 한 파일당 8MB까지 올릴 수 있어요. (' + (f.size / (1024 * 1024)).toFixed(1) + 'MB)');
      return;
    }
    var previewUrl = '';
    try {
      if (/^image\//i.test(f.type || '') || IMG_EXT_RE.test(f.name || '')) previewUrl = URL.createObjectURL(f);
    } catch (e) {}
    var item = { id: 'st' + (++stagedSeq), file: f, previewUrl: previewUrl };
    stagedFiles.push(item);
    added.push(item);
  });
  if (added.length) renderStagedAttachments();
  return added;
}
function removeStagedFile(id) {
  for (var i = 0; i < stagedFiles.length; i++) {
    if (stagedFiles[i].id === id) {
      try { if (stagedFiles[i].previewUrl) URL.revokeObjectURL(stagedFiles[i].previewUrl); } catch (e) {}
      stagedFiles.splice(i, 1);
      break;
    }
  }
  renderStagedAttachments();
}
function clearStagedFiles() {
  stagedFiles.forEach(function (s) { try { if (s.previewUrl) URL.revokeObjectURL(s.previewUrl); } catch (e) {} });
  stagedFiles = [];
  renderStagedAttachments();
}
function renderStagedAttachments() {
  var bar = $('#stagedBar');
  if (!bar) return;
  if (!stagedFiles.length) { bar.hidden = true; bar.innerHTML = ''; return; }
  bar.hidden = false;
  var html = '';
  stagedFiles.forEach(function (s) {
    var f = s.file;
    var name = f.name || '이미지';
    var th = s.previewUrl
      ? '<span class="staged-thumb"><img src="' + esc(s.previewUrl) + '" alt=""></span>'
      : '<span class="staged-thumb">' + fileIconFor(name) + '</span>';
    html += '<span class="staged-chip" data-staged-id="' + esc(s.id) + '">' + th +
      '<span class="staged-name">' + esc(name) + '</span>' +
      '<button type="button" class="staged-x" data-staged-rm="' + esc(s.id) + '" aria-label="' + esc(name) + ' 첨부 취소" title="첨부 취소">✕</button></span>';
  });
  bar.innerHTML = html;
}
function filesFromClipboard(cd) {
  if (!cd) return [];
  var out = [];
  var items = cd.items ? Array.prototype.slice.call(cd.items) : [];
  items.forEach(function (it) {
    if (!it || it.kind !== 'file') return;
    try { var f = it.getAsFile && it.getAsFile(); if (f) out.push(f); } catch (e) {}
  });
  if (!out.length && cd.files && cd.files.length) out = Array.prototype.slice.call(cd.files);
  return out;
}
function buildAttachNote(uploads) {
  if (!uploads || !uploads.length) return '';
  var lines = uploads.map(function (u) { return '- ' + (u.name || fileNameFromUrl(u.url)) + ': ' + u.url; });
  return '[첨부 파일]\n' + lines.join('\n');
}
/* 걸어 둔 첨부를 올리고, 메시지가 있으면 그 첨부 URL을 붙여 AI에게 보낸다.
   opts.uploadOnly = true 면 올리기만 하고 올린 목록([{name,url}])을 돌려준다(회의 모드용). */
async function flushStagedSend(text, opts) {
  opts = opts || {};
  if (stagedBusy) return null;
  var items = stagedFiles.slice();
  if (!items.length) { if (text && !opts.uploadOnly) sendChatMessage(text); return []; }
  var room = currentRoom();
  stagedBusy = true;
  clearStagedFiles();
  var uploads = [];
  try {
    for (var i = 0; i < items.length; i++) {
      var f = items[i].file;
      var up = await uploadSingleFile(f, room, { quiet: true });
      if (up && up.url) uploads.push({ name: f.name || fileNameFromUrl(up.url), url: up.url });
    }
    if (text && !opts.uploadOnly) sendChatMessage(text, buildAttachNote(uploads));
  } finally {
    stagedBusy = false;
  }
  return uploads;
}

/* ============================================================
 * 15. 설정 드로어
 * ============================================================ */

function openSettings() {
  if (settingsDrawerEl.classList.contains('open')) return;
  renderSettings();
  settingsDrawerEl.classList.add('open');
  settingsDrawerEl.setAttribute('aria-hidden', 'false');
  settingsScrimEl.classList.add('show');
  navPushLayer('overlay:settings');
}
function closeSettings(fromHistory) {
  if (!settingsDrawerEl.classList.contains('open')) return;
  if (!fromHistory && navRequestBack('overlay:settings')) return;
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
  var desc = $('#modeDesc');
  if (desc) {
    desc.textContent = state.members.map(function (m) {
      var pm = presenceMeta(m.id);
      return m.name + ' · ' + pm.label + (backendConfigured(m.id) ? '' : ' (서버 연결 전)');
    }).join('  /  ') + ' — 접속 표시는 실제 응답 중이거나 최근 10분 안에 활동이 확인된 멤버에게만 켜집니다. 키는 서버에만 있어 이 화면에 입력할 것이 없습니다.';
  }
  renderMemberEditor();
  var ver = $('#settingsVersion');
  if (ver) ver.textContent = '현재 버전 v' + APP_VERSION;
  renderRealtimeStatus();
}

function refreshMemberUI(id) {
  renderHeader();
  if (!currentRoom().messages.length) renderStream();
}

/* ============================================================
 * 16. 이벤트 연결
 * ============================================================ */

function bindEvents() {
  /* iOS Safari 는 touchstart 리스너가 있어야 :active(누르는 순간 피드백)를 보여 준다 */
  document.addEventListener('touchstart', function () {}, { passive: true });

  /* 설정 드로어 (사이드바 · 대화 헤더의 ⚙ 둘 다) */
  var gearBtns = document.querySelectorAll('[data-open-settings]');
  for (var gi = 0; gi < gearBtns.length; gi++) gearBtns[gi].addEventListener('click', function () { openSettings(); });
  $('#settingsClose').addEventListener('click', function () { closeSettings(); });
  settingsScrimEl.addEventListener('click', function () { closeSettings(); });

  /* 모바일 뒤로(‹) — 대화방 → 채팅 목록 (v7.4.0: history.back() 으로 브라우저 뒤로가기와 같은 길) */
  if (backBtnEl) backBtnEl.addEventListener('click', leaveRoomMobile);

  /* 헤더 🧹 — 현재 방 비우기 */
  if (headerClearBtnEl) headerClearBtnEl.addEventListener('click', resetRoom);

  /* 자료함 드로어 (☰) — 링크 · 파일 · 결과물 · 메모 */
  if (drawerBtnEl) drawerBtnEl.addEventListener('click', function () { openDrawer(); });
  var drawerCloseBtn = $('#drawerClose');
  if (drawerCloseBtn) drawerCloseBtn.addEventListener('click', function () { closeDrawer(); });
  if (drawerScrimEl) drawerScrimEl.addEventListener('click', function () { closeDrawer(); });
  if (drawerSheetEl) {
    drawerSheetEl.addEventListener('click', function (e) {
      var tabBtn = e.target.closest ? e.target.closest('[data-dtab]') : null;
      if (tabBtn) { ui.drawer.tab = tabBtn.getAttribute('data-dtab') || 'links'; renderDrawer(); return; }
      var scopeBtn = e.target.closest ? e.target.closest('#drawerScopeSeg [data-scope]') : null;
      if (scopeBtn) { ui.drawer.scope = scopeBtn.getAttribute('data-scope') === 'all' ? 'all' : 'room'; renderDrawer(); return; }
      var dactBtn = e.target.closest ? e.target.closest('[data-dact]') : null;
      if (dactBtn) { e.preventDefault(); handleDrawerAction(dactBtn); return; }
    });
  }

  /* 파일 첨부 (＋ 버튼) — v6.8: 바로 올리지 않고 입력창 위에 걸어 두고, 보낼 때 올린다 */
  if (attachBtnEl && attachInputEl) {
    attachBtnEl.addEventListener('click', function () { attachInputEl.click(); });
    attachInputEl.addEventListener('change', function (e) {
      var fs = e.target.files;
      if (fs && fs.length) stageFiles(fs);
      e.target.value = '';
    });
  }

  /* v6.8: 사진 붙여넣기( Ctrl/Cmd+V ) · 드래그&드롭으로도 첨부를 걸어 둔다 */
  if (composerInput) {
    composerInput.addEventListener('paste', function (e) {
      var files = filesFromClipboard(e.clipboardData);
      if (!files.length) return; /* 글 붙여넣기는 그대로 */
      e.preventDefault();
      stageFiles(files);
    });
  }
  document.addEventListener('paste', function (e) {
    if (e.defaultPrevented) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    var files = filesFromClipboard(e.clipboardData);
    if (!files.length) return;
    e.preventDefault();
    stageFiles(files);
  });
  var roomPaneEl = $('#roomPane');
  function dragHasFiles(e) {
    var dt = e && e.dataTransfer;
    if (!dt) return false;
    if (dt.types) {
      for (var di = 0; di < dt.types.length; di++) { if (dt.types[di] === 'Files') return true; }
    }
    return !!(dt.files && dt.files.length);
  }
  var dragDepth = 0;
  if (roomPaneEl) {
    roomPaneEl.addEventListener('dragenter', function (e) {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      dragDepth++;
      roomPaneEl.classList.add('dragging');
    });
    roomPaneEl.addEventListener('dragover', function (e) {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
    });
    roomPaneEl.addEventListener('dragleave', function (e) {
      if (!dragHasFiles(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) roomPaneEl.classList.remove('dragging');
    });
    roomPaneEl.addEventListener('drop', function (e) {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      roomPaneEl.classList.remove('dragging');
      var dropFiles = (e.dataTransfer && e.dataTransfer.files) ? Array.prototype.slice.call(e.dataTransfer.files) : [];
      if (dropFiles.length) stageFiles(dropFiles);
    });
  }
  /* 바깥 창에 파일을 놓았을 때 브라우저가 파일을 열지 않게 */
  document.addEventListener('dragover', function (e) { if (dragHasFiles(e)) e.preventDefault(); });
  document.addEventListener('drop', function (e) { if (dragHasFiles(e)) e.preventDefault(); });
  var stagedBarNode = $('#stagedBar');
  if (stagedBarNode) {
    stagedBarNode.addEventListener('click', function (e) {
      var x = e.target.closest ? e.target.closest('[data-staged-rm]') : null;
      if (x) { e.preventDefault(); removeStagedFile(x.getAttribute('data-staged-rm')); composerInput.focus(); }
    });
  }

  /* 방 관리 */
  $('#newRoomBtn').addEventListener('click', newRoom);
  $('#clearRoomBtn').addEventListener('click', resetRoom);
  roomListEl.addEventListener('click', function (e) {
    var ptgl = e.target.closest ? e.target.closest('#pairToggle') : null;
    if (ptgl) { ui.pairsOpen = !ui.pairsOpen; renderRooms(); return; }
    var edit = e.target.closest ? e.target.closest('.room-edit') : null;
    if (edit) {
      e.stopPropagation();
      var eitem = edit.closest('.room-item');
      if (eitem) openRoomModal('rename', eitem.getAttribute('data-room-id'));
      return;
    }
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

  /* 새 채팅방 모달 */
  if (newRoomScrimEl) {
    $('#newRoomOk').addEventListener('click', submitRoomModal);
    $('#newRoomCancel').addEventListener('click', function () { closeRoomModal(); });
    newRoomScrimEl.addEventListener('click', function (e) { if (e.target === newRoomScrimEl) closeRoomModal(); });
    $('#newRoomInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        submitRoomModal();
      }
    });
  }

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


  /* ＋ 메뉴 · @ 멘션 자동완성 · 회의 바 */
  if (attachBtnEl) attachBtnEl.addEventListener('click', function (e) { e.stopPropagation(); togglePlusMenu(); });
  if (plusFileBtnEl) plusFileBtnEl.addEventListener('click', function () { closePlusMenu(); if (attachInputEl) attachInputEl.click(); });
  if (plusMeetingBtnEl) plusMeetingBtnEl.addEventListener('click', function () {
    closePlusMenu();
    if (currentRoom().results) { toast('회의 모드는 AI 회의실이나 주제 방에서 써 주세요.'); return; }
    ui.meetingMode = true; renderComposerArea(); composerInput.focus();
  });
  if (mentionPopupEl) {
    mentionPopupEl.addEventListener('mousedown', function (e) { e.preventDefault(); });
    mentionPopupEl.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-mid]') : null;
      if (b) selectMentionById(b.getAttribute('data-mid'));
    });
  }
  document.addEventListener('click', function (e) {
    if (plusMenuEl && !plusMenuEl.hidden && !(e.target.closest && (e.target.closest('#plusMenu') || e.target.closest('#attachBtn')))) closePlusMenu();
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
  /* 스트림 내부: 메시지 동작(복사·결과물로 보내기·회의실로 보기·빼기) + 결론 카드 버튼 + 말풍선 탭 */
  streamInnerEl.addEventListener('click', function (e) {
    var actBtn = e.target.closest ? e.target.closest('[data-act]') : null;
    if (actBtn) { e.preventDefault(); handleStreamAction(actBtn); return; }
    var t = e.target.closest ? e.target.closest('[data-action]') : null;
    if (t) {
      var act = t.getAttribute('data-action');
      if (act === 'copy-board') copyBoardRow();
      else if (act === 'copy-md') copyMarkdown();
      else if (act === 'pin-msg') {
        var pm = findMsgById(currentRoom(), t.getAttribute('data-mid'));
        if (pm) {
          if (pinMessage(pm)) { rebuildResultsRoom(); renderRooms(); toast('📋 결과물 방에 찍어 뒀어요.'); }
          else toast('이미 결과물 방에 있어요.');
        }
      }
      return;
    }
    if (e.target.closest && e.target.closest('a')) return;
    var bubble = e.target.closest ? e.target.closest('.bubble') : null;
    if (bubble) {
      var line = bubble.closest('.bubble-line');
      if (!line) return;
      var wasOpen = line.classList.contains('open');
      var opens = streamInnerEl.querySelectorAll('.bubble-line.open');
      for (var oi = 0; oi < opens.length; oi++) opens[oi].classList.remove('open');
      if (!wasOpen) line.classList.add('open');
    }
  });
  /* 스트림 스크롤: 바닥 근처로 오면 ↓ 새 메시지 pill 숨김 */
  streamEl.addEventListener('scroll', function () { if (isNearBottom()) hideNewMsgPill(); });
  if (newMsgPillEl) newMsgPillEl.addEventListener('click', function () { scrollToBottom(true); });

  /* 대화 내용 검색 (🔍) */
  if (searchBtnEl) searchBtnEl.addEventListener('click', function () { if (searchState.open) closeSearch(); else openSearch(); });
  var searchPrevBtn = $('#searchPrev'), searchNextBtn = $('#searchNext'), searchCloseBtn = $('#searchClose');
  if (searchPrevBtn) searchPrevBtn.addEventListener('click', function () { stepSearch(-1); });
  if (searchNextBtn) searchNextBtn.addEventListener('click', function () { stepSearch(1); });
  if (searchCloseBtn) searchCloseBtn.addEventListener('click', function () { closeSearch(); });
  if (searchInputEl) {
    searchInputEl.addEventListener('input', onSearchInput);
    searchInputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); if (!searchState.query) onSearchInput(); else stepSearch(e.shiftKey ? -1 : 1); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSearch(); return; }
    });
  }
  var replyCloseBtn = $('#replyClose');
  if (replyCloseBtn) replyCloseBtn.addEventListener('click', function () { clearReply(); composerInput.focus(); });
  /* 채팅 목록 검색 */
  if (sideSearchInputEl) sideSearchInputEl.addEventListener('input', function () { ui.sideQuery = sideSearchInputEl.value || ''; renderRooms(); });

  /* 컴포저 */
  sendBtnEl.addEventListener('click', primaryAction);
  composerInput.addEventListener('input', function () { autosize(); updateMentionPopup(); });
  composerInput.addEventListener('click', function () { updateMentionPopup(); });
  composerInput.addEventListener('blur', function () { setTimeout(function () { closeMentionPopup(); }, 150); });
  composerInput.addEventListener('keydown', function (e) {
    if (mentionState.open) {
      var cands = mentionCandidates(mentionState.query);
      if (e.key === 'ArrowDown') { e.preventDefault(); mentionState.index = (mentionState.index + 1) % Math.max(1, cands.length); renderMentionPopup(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); mentionState.index = (mentionState.index - 1 + cands.length) % Math.max(1, cands.length); renderMentionPopup(); return; }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (cands[mentionState.index]) selectMentionById(cands[mentionState.index].id); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeMentionPopup(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      primaryAction();
    }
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
    askConfirm('기본값으로 되돌릴까요?', '멤버 이름·역할·프롬프트가 처음 값으로 돌아갑니다. 방 기록은 그대로 남습니다.', '되돌리기').then(function (ok) {
      if (!ok) return;
      state.members = DEFAULT_MEMBERS.map(function (d) {
        return { id: d.id, name: d.name, tag: d.tag, color: d.color, active: true, prompt: d.prompt, desc: d.desc };
      });
      state.settings.rounds = 2;
      state.settings.speed = 'normal';
      saveState();
      renderSettings();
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
      if (newRoomScrimEl && !newRoomScrimEl.hidden) { closeRoomModal(); return; }
      if (confirmIsOpen()) { closeConfirm(false); return; }
      if (drawerSheetEl && drawerSheetEl.classList.contains('open')) { closeDrawer(); return; }
      if (settingsDrawerEl.classList.contains('open')) { closeSettings(); return; }
      if (replyTarget) { clearReply(); return; }
      if (isMobileView() && document.body.classList.contains('room-open')) { leaveRoomMobile(); return; }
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

/* v7.4.0: 모바일 글래스 헤더 뒤로 말풍선이 지나갈 수 있게, 헤더 실측 높이를 --hdr-h 에 넣는다
 *  (safe-area-inset-top·360px 좁은 화면의 헤더 높이 변화까지 ResizeObserver 로 따라간다). */
function initHeaderVar() {
  var hd = document.querySelector('.app-header');
  var rootEl = document.documentElement;
  if (!hd) return;
  function sync() {
    var h = Math.round(hd.getBoundingClientRect().height);
    if (h > 0) rootEl.style.setProperty('--hdr-h', h + 'px');
  }
  sync();
  if (window.ResizeObserver) {
    try { new ResizeObserver(sync).observe(hd); } catch (e) {}
  }
  window.addEventListener('resize', function () { setTimeout(sync, 80); });
  window.addEventListener('orientationchange', function () { setTimeout(sync, 320); });
}

/* ============================================================
 * 8-a. 뒤로가기 · 브라우저 Back 내비게이션 (v7.4.0)
 *  - history.state.layers 로 '지금 열려 있는 화면 층'을 기록한다.
 *      예) ['room'] → ['room', 'overlay:settings'] → ['room', 'overlay:settings', 'modal:confirm']
 *  - 브라우저 Back(popstate): 맨 위 층부터 하나씩 닫는다.
 *      모달/드로어/검색 닫기 → 모바일 대화방이면 채팅 목록 → 그 다음에야 사이트를 떠난다.
 *  - 화면의 ✕ · ← 버튼도 history.back() 으로 같은 길을 걷는다(유령 히스토리 항목 없음).
 *  - 모바일 첫 화면은 항상 채팅 목록(list). 방에 들어가면 ['room'] 이 쌓여
 *    ← 버튼이든 브라우저 Back 이든 항상 목록으로 돌아온다.
 * ============================================================ */
var navGuard = { applyingFromPop: false, backing: false, seq: 0 };

function navStateObj() {
  var st = null;
  try { st = history.state; } catch (e) { st = null; }
  return (st && typeof st === 'object' && Array.isArray(st.layers)) ? st : null;
}
function navCurrentLayers() {
  var st = navStateObj();
  return st ? st.layers.slice() : [];
}
function navTopLayer() {
  var l = navCurrentLayers();
  return l.length ? l[l.length - 1] : '';
}
function navWriteState(layers, view) {
  try {
    history.replaceState({
      aiw: ++navGuard.seq,
      view: view || (layers.indexOf('room') !== -1 ? 'room' : 'list'),
      layer: layers.length ? layers[layers.length - 1] : '',
      layers: layers
    }, '', location.href);
  } catch (e) {}
}
function navInit() {
  /* 새로고침으로 들어오면 화면은 기본(목록) 상태 — 기록도 기본 상태(list)로 맞춘다.
     무엇을 누르든 Back 은 '목록' → (그 다음에야) 사이트 이탈 순서가 된다. */
  navWriteState([], 'list');
}
function navPushLayer(layer) {
  if (navGuard.applyingFromPop) return;
  var layers = navCurrentLayers();
  if (layers.indexOf(layer) !== -1) return;
  layers.push(layer);
  try {
    history.pushState({
      aiw: ++navGuard.seq,
      view: layer === 'room' ? 'room' : 'overlay',
      layer: layer,
      layers: layers
    }, '', location.href);
  } catch (e) {}
}
function navReplaceTopLayer(layer) {
  if (navGuard.applyingFromPop) return;
  var layers = navCurrentLayers();
  if (!layers.length) { navPushLayer(layer); return; }
  layers[layers.length - 1] = layer;
  navWriteState(layers, layer === 'room' ? 'room' : 'list');
}
/* 화면의 ✕/← 버튼이 층을 닫을 때: 그 층이 기록에 있으면 history.back() 으로 깔끔히 지운다.
   true 를 돌려주면 "popstate 가 실제 닫기를 맡는다"는 뜻 — 호출자는 UI 를 그 자리에서 닫지 않고 기다린다. */
function navRequestBack(layer) {
  if (navGuard.applyingFromPop) return false;
  if (navGuard.backing) return true;
  var layers = navCurrentLayers();
  if (layers.indexOf(layer) === -1) return false;
  if (layers[layers.length - 1] === layer) {
    navGuard.backing = true;
    try { history.back(); } catch (e) { navGuard.backing = false; return false; }
    setTimeout(function () { navGuard.backing = false; }, 600);
    return true;
  }
  /* 맨 위가 아닐 때(드묾)는 현재 항목에서 이 층만 빼고 다시 쓴다 */
  var next = layers.filter(function (l) { return l !== layer; });
  navWriteState(next);
  return false;
}
function confirmIsOpen() { return confirmResolve !== null; }

function navApplyFromHistory() {
  var layers = navCurrentLayers();
  function has(l) { return layers.indexOf(l) !== -1; }
  /* 모달 → 드로어 → 검색 순으로 닫는다 (바깥 층이 남아 있으면 그대로 둔다) */
  if (confirmIsOpen() && !has('modal:confirm')) closeConfirm(false, true);
  if (newRoomScrimEl && !newRoomScrimEl.hidden && !has('modal:newroom')) closeRoomModal(true);
  if (searchState.open && !has('overlay:search')) closeSearch(true);
  if (drawerSheetEl && drawerSheetEl.classList.contains('open') && !has('overlay:drawer')) closeDrawer(true);
  if (settingsDrawerEl && settingsDrawerEl.classList.contains('open') && !has('overlay:settings')) closeSettings(true);
  /* 모바일 대화방 ↔ 목록 (Back 뿐 아니라 Forward 로 기록에 다시 들어온 경우도 맞춘다) */
  if (isMobileView()) {
    var roomOpen = document.body.classList.contains('room-open');
    if (has('room') && !roomOpen) document.body.classList.add('room-open');
    else if (!has('room') && roomOpen) document.body.classList.remove('room-open');
  }
}
function onPopState() {
  navGuard.backing = false;
  navGuard.applyingFromPop = true;
  try { navApplyFromHistory(); } finally { navGuard.applyingFromPop = false; }
}
/* 모바일 헤더 ‹ 버튼 · Esc: 대화방 → 채팅 목록 */
function leaveRoomMobile() {
  if (!document.body.classList.contains('room-open')) return;
  if (!navGuard.applyingFromPop && navRequestBack('room')) return;
  document.body.classList.remove('room-open');
}

/* ============================================================
 * 8-b. 모바일 가상 키보드 대응 (v7.4.0)
 *  - Android Chrome(interactive-widget=resizes-content / 기본 resizes-visual 모두)과 iOS Safari
 *  - visualViewport.height → --app-h, visualViewport.offsetTop → --vv-top 으로
 *    html/body 앱 셸을 '지금 실제로 보이는 영역'에 정확히 맞춘다.
 *    → 헤더는 항상 보이는 영역 맨 위, 컴포저는 키보드 바로 위 8px 여백과 함께 전부 보인다.
 *  - 키보드가 열리거나 닫힐 때, 맨 아래를 보고 있었다면 최신 말풍선이 입력창 위로 오게 부드럽게 내린다.
 * ============================================================ */
var viewportState = { h: 0, top: 0, fullH: 0, kbOpen: false, lastW: 0 };

function initViewport() {
  var vv = window.visualViewport || null;
  var rootEl = document.documentElement;
  var vs = viewportState;
  vs.lastW = window.innerWidth || 0;
  vs.fullH = Math.max(window.innerHeight || 0, vv ? vv.height : 0);

  function editableFocused() {
    var a = document.activeElement;
    if (!a || a === document.body) return false;
    var tag = String(a.tagName || '').toLowerCase();
    return tag === 'textarea' || tag === 'input' || a.isContentEditable === true;
  }
  function resetWindowScroll() {
    try { if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0); } catch (e) {}
  }

  function layout() {
    var w = window.innerWidth || 0;
    var h = vv ? vv.height : window.innerHeight;
    var top = vv ? vv.offsetTop : 0;
    if (!h || !isFinite(h)) return;
    if (vv && vv.scale && Math.abs(vv.scale - 1) > 0.02) return; /* 핀치 줌 중에는 건드리지 않는다 */
    var rotated = Math.abs(w - vs.lastW) > 2;
    if (rotated) { vs.lastW = w; vs.fullH = Math.max(window.innerHeight || 0, h); }
    /* 키보드가 닫혀 있을 때의 기준 높이 */
    if (!editableFocused()) { if (h > vs.fullH || rotated) vs.fullH = Math.max(h, window.innerHeight || 0); }
    else if (h > vs.fullH) vs.fullH = h;

    var kb = editableFocused() && (vs.fullH - h) > 100;
    /* 레이아웃을 줄이기 전에 '맨 아래 근처'였는지 먼저 잰다 */
    var near = streamEl ? isNearBottom() : true;
    var wasKb = vs.kbOpen;
    vs.h = h; vs.top = top; vs.kbOpen = kb;
    rootEl.style.setProperty('--app-h', Math.round(h) + 'px');
    rootEl.style.setProperty('--vv-top', Math.round(Math.max(0, top)) + 'px');
    rootEl.classList.toggle('kb-open', kb);
    resetWindowScroll();

    if (kb !== wasKb && near) {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          scrollToBottom(true);
          setTimeout(function () { if (isNearBottom()) scrollToBottom(false); }, 280);
        });
      });
    }
  }

  var raf = 0;
  function schedule() {
    if (raf) return;
    raf = requestAnimationFrame(function () { raf = 0; layout(); });
  }
  if (vv) {
    vv.addEventListener('resize', schedule);
    vv.addEventListener('scroll', schedule);
  }
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', function () {
    setTimeout(function () { vs.fullH = 0; vs.lastW = 0; layout(); }, 250);
  });
  document.addEventListener('focusin', function () { setTimeout(schedule, 60); setTimeout(schedule, 300); });
  document.addEventListener('focusout', function () { setTimeout(schedule, 60); setTimeout(schedule, 300); });
  layout();
  /* iOS Safari 는 키보드 애니메이션이 끝난 뒤에 값이 확정된다 */
  setTimeout(layout, 300);
  setTimeout(layout, 800);
}

function init() {
  cacheEls();
  navInit();
  window.addEventListener('popstate', onPopState);
  initViewport();
  initHeaderVar();
  sharedRoom();
  resultsRoom();
  currentRoom();
  if (!state.lastReadAt) state.lastReadAt = {};
  state.lastReadAt[state.currentRoomId] = Date.now();
  saveState();
  if (isMobileView()) document.body.classList.remove('room-open');

  bindEvents();
  rebuildResultsRoom();
  renderAll();
  refreshPresenceUI(true);
  fetchBackendStatus();
  fetchSharedMessages(true);
  pollPendingAnswers();
  scheduleSharedPoll(); /* v7.3: 웹소켓 연결 시 30초 안전망, 끊기면 10초 폴링 */
  initRealtime();
  setInterval(function () { fetchBackendStatus(); }, 60000);
  setInterval(function () { refreshPresenceUI(false); }, 20000);
  registerSW();

  window.__aiWarRoom = {
    version: APP_VERSION,
    viewportState: viewportState,
    navGuard: navGuard,
    navLayers: navCurrentLayers,
    navTopLayer: navTopLayer,
    leaveRoomMobile: leaveRoomMobile,
    state: state,
    rt: rt,
    ui: ui,
    isResultServerRow: isResultServerRow,
    rebuildResultsRoom: rebuildResultsRoom,
    resultsRoom: resultsRoom,
    allServerRows: allServerRows,
    pinMessage: pinMessage,
    unpinMessage: unpinMessage,
    unreadCount: unreadCount,
    viewInShared: viewInShared,
    handleStreamAction: handleStreamAction,
    isMobileView: isMobileView,
    handleAttachmentFiles: handleAttachmentFiles,
    uploadSingleFile: uploadSingleFile,
    findAttachments: findAttachments,
    renderBubbleContent: renderBubbleContent,
    collectDrawerLinks: collectDrawerLinks,
    collectDrawerFiles: collectDrawerFiles,
    collectDrawerResults: collectDrawerResults,
    renderDrawer: renderDrawer,
    openDrawer: openDrawer,
    closeDrawer: closeDrawer,
    addMemoFromDrawer: addMemoFromDrawer,
    downloadTextFile: downloadTextFile,
    resetRoom: resetRoom,
    startMeeting: startMeeting,
    sendChatMessage: sendChatMessage,
    sendFromResults: sendFromResults,
    askBackend: askBackend,
    fetchBackendStatus: fetchBackendStatus,
    memberStatus: memberStatus,
    presenceOf: presenceOf,
    presenceMeta: presenceMeta,
    noteActivity: noteActivity,
    refreshPresenceUI: refreshPresenceUI,
    sharedRoom: sharedRoom,
    findRoom: findRoom,
    currentRoom: currentRoom,
    makeTopicRoom: makeTopicRoom,
    openTopicRoom: openTopicRoom,
    openRoomModal: openRoomModal,
    switchRoom: switchRoom,
    deleteRoom: deleteRoom,
    newRoom: newRoom,
    parseMentions: parseMentions,
    hasMeetingCall: hasMeetingCall,
    LEAD_MEMBER_ID: LEAD_MEMBER_ID,
    stripMentions: stripMentions,
    pairRoomIdFromLabel: pairRoomIdFromLabel,
    pairRoomIdOfRow: pairRoomIdOfRow,
    stripRoutingPrefixes: stripRoutingPrefixes,
    reservedRoomKind: reservedRoomKind,
    explicitRoomLabel: explicitRoomLabel,
    resolveRoomDestination: resolveRoomDestination,
    buildQuestionRoomContext: buildQuestionRoomContext,
    isBrokenFileName: isBrokenFileName,
    betterAttachmentName: betterAttachmentName,
    stageFiles: stageFiles,
    removeStagedFile: removeStagedFile,
    clearStagedFiles: clearStagedFiles,
    renderStagedAttachments: renderStagedAttachments,
    flushStagedSend: flushStagedSend,
    buildAttachNote: buildAttachNote,
    primaryAction: primaryAction,
    buildBoardRow: buildBoardRow,
    buildMarkdown: buildMarkdown,
    buildBackup: buildBackup,
    copyBoardRow: copyBoardRow,
    copyMarkdown: copyMarkdown,
    mergeServerMessages: mergeServerMessages,
    fetchSharedMessages: fetchSharedMessages,
    postSharedMessage: postSharedMessage,
    realtime: REALTIME,
    realtimeLabel: realtimeLabel,
    renderRealtimeStatus: renderRealtimeStatus,
    connectRealtime: connectRealtime,
    disconnectRealtime: disconnectRealtime,
    scheduleSharedPoll: scheduleSharedPoll,
    stopRunning: stopRunning,
    insertMentionById: insertMentionById,
    selectMentionById: selectMentionById,
    mentionCandidates: mentionCandidates,
    togglePlusMenu: togglePlusMenu,
    closePlusMenu: closePlusMenu,
    openSearch: openSearch,
    closeSearch: closeSearch,
    onSearchInput: onSearchInput,
    stepSearch: stepSearch,
    searchState: searchState,
    setReplyTarget: setReplyTarget,
    clearReply: clearReply,
    parseQuotedReply: parseQuotedReply,
    jumpToQuoted: jumpToQuoted,
    PAIR_ROOM_DEFS: PAIR_ROOM_DEFS
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
