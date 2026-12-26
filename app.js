'use strict';

/* ============================================================
 * AI 팀 단톡방 — 백엔드 연결 · 주제별 단톡방 버전 (v5)
 *  - 작성자 판별: 서버 행은 sender뿐 아니라 name(이름)까지 보고 말풍선을 정한다.
 *    /api/messages(POST)는 작성자와 무관하게 sender:'user'로 기록하므로
 *    name이 자비스·Gemini·프라이데이·피클이면 그 멤버의 흰 말풍선, 병찬이면 노란 말풍선으로 그립니다.
 *  - 공개 방·주제 방·@멘션·폴링 답·로컬 숨기기·회의 모드는 그대로 유지합니다.
 *  - 답은 https://ai-war-room-api.vercel.app 백엔드만 호출합니다.
 *  - 기본 '공용 단톡방'은 서버 공용 기록(/api/messages)을 그대로 비춥니다(Muse 공간과 연동).
 *  - 새로 만든 '주제별 단톡방'은 이 브라우저(localStorage)에 방마다 대화를 따로 저장하고,
 *    AI 호출 때 방 주제를 메시지 앞에 붙여 그 주제 맥락으로 답하게 합니다.
 *    주제 방에서 생긴 서버 기록 행(seq)은 공용 방에 섞이지 않게 걸러 냅니다.
 *  - 접속 표시는 실제 응답 중이거나 최근 10분 안에 응답/활동이 확인된 멤버에게만 켜집니다.
 *  - API 키·토큰은 화면 코드와 브라우저 저장소에 두지 않습니다.
 * ============================================================ */

var LS_KEY = 'ai-war-room:v1';
var APP_VERSION = '5.1.0';
var API_BASE = 'https://ai-war-room-api.vercel.app';

var ORDER1 = ['jarvis', 'gemini', 'friday', 'pickle'];
var ORDER2 = ['gemini', 'friday', 'pickle', 'jarvis'];
var ORDER3 = ['jarvis', 'gemini', 'friday', 'pickle'];

var ROUND_LABELS = { 1: '의견 개진', 2: '반박 · 검증', 3: '실행 순서 확정' };

var SHARED_ROOM_ID = 'shared';
var SHARED_ROOM_TITLE = '공용 단톡방';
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

/* 놀이터 캐릭터 말풍선 (답변이 아닌 장식) */
var CHAR_LINES = {
  jarvis: ['불렀어요?', '네, 팀장입니다!', '부르셨나요?'],
  gemini: ['불렀어요?', '하이! 뭐 볼까요?', '부르셨나요?'],
  friday: ['불렀어요?', '여기 있어요!', '확인하러 왔어요!'],
  pickle: ['불렀어요?', '왔어요!', '네! 불렀어요?']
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
  if (typeof renderPlayground === 'function') renderPlayground();
}
function myName() {
  return (state && state.profileName) ? state.profileName : '병찬';
}
function askBackend(message, targets, history, opts) {
  opts = opts || {};
  var body = { message: message, targets: targets, history: history || [], name: myName() };
  if (opts.clientId) body.clientId = opts.clientId;
  if (opts.logText !== undefined) body.logText = opts.logText;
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
    if (r.shared) continue;
    if (normAuthorName(r.title || r.topic || '') === t) return r.id;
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
/* 서버 행들을 지정한 방에 seq 기준으로 병합한다. pending 행은 같은 seq를 교체하고,
   낙관적 말풍선은 client_id가 같은 서버 행으로 교체해 중복을 막는다.
   - room.shared : 공용 방. 주제별 방에 매핑된 seq(topicRowSeqs)와 주제 접두어가 붙은 행(과 그 답)은 섞이지 않게 건넌다.
   - 그 외(주제별 방) : 이 방의 서버 행 seq 를 topicRowSeqs 에 등록해 공용 방에 안 보이게 한다. */
function mergeServerMessages(rows, room) {
  if (!Array.isArray(rows) || !rows.length) return false;
  room = room || currentRoom();
  if (!Array.isArray(room.messages)) room.messages = [];
  if (!state.topicRowSeqs) state.topicRowSeqs = {};
  var changed = false;
  var ordered = rows.slice().sort(function (a, b) { return ((a && a.seq) || 0) - ((b && b.seq) || 0); });
  ordered.forEach(function (row) {
    if (!row || typeof row.seq !== 'number') return;
    if (row.seq > lastSeq) lastSeq = row.seq;
    var key = String(row.seq);
    var author = rowAuthor(row);
    var isTopicUserRow = false;
    var topicRoomId = '';
    if (author.kind === 'user') {
      var pt = topicPrefixTitle(row.text);
      if (pt) {
        isTopicUserRow = true;
        topicRoomId = findTopicRoomIdByTitle(pt) || TOPIC_HIDDEN_ROOM;
        topicAnchor = { seq: row.seq, roomId: topicRoomId };
      } else {
        topicAnchor = null; /* 공용 대화의 사용자 발화 이후 */
      }
    } else if (author.viaUserName) {
      topicAnchor = null; /* 공간 등에서 이름으로 올린 멤버 발화(공용 대화) 이후 */
    }
    var mapped = state.topicRowSeqs[key];
    if (room.shared) {
      if (mapped) return; /* 주제별 방에서 생긴 서버 행은 공용 방에 섞지 않는다 */
      if (isTopicUserRow) {
        state.topicRowSeqs[key] = topicRoomId;
        changed = true; /* 이 브라우저에 그 주제 방이 있으면 그 방 소유로, 없으면 숨김 처리 */
        return;
      }
      /* 주제 방 질문 뒤에 이어지는 멤버 답(같은 묶음)도 공용 방에 넣지 않는다. */
      if (topicAnchor && author.kind === 'member' && !author.viaUserName && row.seq > topicAnchor.seq) {
        state.topicRowSeqs[key] = topicAnchor.roomId || TOPIC_HIDDEN_ROOM;
        changed = true;
        return;
      }
      if (row.seq <= (state.clearedBeforeSeq || 0)) return; /* 내 화면에서 숨긴 구간 */
    } else {
      if (mapped && mapped !== room.id && mapped !== TOPIC_HIDDEN_ROOM) return;
      if (mapped !== room.id) { state.topicRowSeqs[key] = room.id; changed = true; }
      if (isTopicUserRow) topicAnchor = { seq: row.seq, roomId: room.id };
    }
    var msg = serverRowToMessage(row);
    /* 서버 기록에는 주제 맥락 앞문장이 붙어 있으니 말풍선에는 알맹이만 보여준다. */
    if (msg.type === 'user') msg.text = stripTopicPrefix(msg.text);
    var idx = -1;
    for (var i = 0; i < room.messages.length; i++) {
      var m = room.messages[i];
      if (m.seq === row.seq || (row.client_id && m.clientId === row.client_id && !m.seq)) { idx = i; break; }
    }
    if (idx !== -1) {
      var prev = room.messages[idx];
      /* 답을 기다리던 pending 행이 실제 답(sent)으로 바뀌는 순간 = 멤버가 방금 활동한 증거 */
      if (msg.type === 'speech' && row.status === 'sent' && prev && prev.pendingQuestionId && !msg.pendingQuestionId) {
        noteActivity(msg.memberId, Date.now());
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
  room.messages.sort(function (a, b) {
    var ka = typeof a.seq === 'number' ? a.seq : (typeof a.afterSeq === 'number' ? a.afterSeq + 0.5 : 0);
    var kb = typeof b.seq === 'number' ? b.seq : (typeof b.afterSeq === 'number' ? b.afterSeq + 0.5 : 0);
    return ka - kb;
  });
  if (changed) room.updatedAt = Date.now();
  return changed;
}
var sharedFetchBusy = false;
var sharedLastSeq = 0;
function fetchSharedMessages(initial) {
  if (sharedFetchBusy) return Promise.resolve(false);
  sharedFetchBusy = true;
  var after = initial ? 0 : sharedLastSeq;
  return fetch(API_BASE + '/api/messages?after=' + after).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }).then(function (data) {
    var nearBottom = !streamEl || (streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight < 240);
    var rows = (data && data.messages) || [];
    rows.forEach(function (r) { if (r && typeof r.seq === 'number' && r.seq > sharedLastSeq) sharedLastSeq = r.seq; });
    var changed = mergeServerMessages(rows, sharedRoom());
    if (changed) {
      saveState();
      renderStream(); renderRooms(); renderHeader();
      if (initial || nearBottom) scrollToBottom();
    }
    refreshPresenceUI(false);
    return changed;
  }).catch(function () { return false; /* 다음 주기에 다시 확인 */ })
    .then(function (v) { sharedFetchBusy = false; return v; });
}
/* 멘션 없는 메시지를 공용 기록에 넣는다. 낙관적 말풍선을 먼저 띄우고 서버 행으로 교체한다. */
function postSharedMessage(text) {
  var room = currentRoom();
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
          m.text = a.reply; m.source = 'api'; delete m.pendingQuestionId; changed = true;
          noteActivity(m.memberId, Date.now());
        }
      });
    });
    if (changed) {
      saveState();
      renderStream(); renderRooms(); renderHeader();
      refreshPresenceUI(true);
    }
  }).catch(function () { /* 다음 주기에 다시 확인 */ });
}
setInterval(pollPendingAnswers, 15000);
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
var ui = { meetingMode: false };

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
  var settings = {
    rounds: [1, 2, 3].indexOf(Number(st.rounds)) !== -1 ? Number(st.rounds) : 2,
    speed: st.speed === 'fast' ? 'fast' : 'normal',
    playgroundOpen: st.playgroundOpen !== false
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
  savedRooms.forEach(function (r) {
    if (r.id === SHARED_ROOM_ID) return;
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
  var rooms = [sharedRoom].concat(localRooms);

  var cur = SHARED_ROOM_ID;
  if (typeof s.currentRoomId === 'string') {
    for (var ci = 0; ci < rooms.length; ci++) { if (rooms[ci].id === s.currentRoomId) cur = s.currentRoomId; }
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

  return {
    version: 4, rooms: rooms, currentRoomId: cur, members: members, settings: settings,
    clearedBeforeSeq: (typeof s.clearedBeforeSeq === 'number' && s.clearedBeforeSeq > 0) ? Math.floor(s.clearedBeforeSeq) : 0,
    profileName: profileName, lastActivity: lastActivity, topicRowSeqs: topicRowSeqs
  };
}

function saveState() {
  /* 공용 방 대화는 서버 공용 기록이 원본이라 저장하지 않는다.
     주제별 단톡방 대화는 이 브라우저에만 저장한다. */
  try {
    var copy = {
      version: 4,
      rooms: state.rooms.map(function (r) {
        return {
          id: r.id, title: r.title, topic: r.topic, shared: !!r.shared,
          createdAt: r.createdAt, updatedAt: r.updatedAt,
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
      topicRowSeqs: state.topicRowSeqs || {}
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

function currentRoom() {
  for (var i = 0; i < state.rooms.length; i++) {
    if (state.rooms[i].id === state.currentRoomId) return state.rooms[i];
  }
  var r = sharedRoom();
  state.currentRoomId = r.id;
  return r;
}

function makeTopicRoom(title) {
  title = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 40) || '새 단톡방';
  var room = { id: uid(), title: title, topic: title, shared: false, createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
  state.rooms.splice(1, 0, room); /* 공용 방은 항상 맨 앞 */
  return room;
}
function makeRoom(title) { return makeTopicRoom(title); }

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

var playgroundEl, playgroundWrapEl, pgOpenEl, streamEl, streamInnerEl, composerInput, sendBtnEl, mentionBarEl, meetingBarEl, composerHintEl;
var statusLineEl, avatarStackEl, memberCountEl, roomListEl, roomBarEl, roomHeadingTextEl, roomsDrawerEl, roomsScrimEl, settingsDrawerEl, settingsScrimEl;
var newRoomScrimEl, toastEl, modalScrimEl, day;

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
  composerHintEl = $('#composerHint');
  statusLineEl = $('#statusLine');
  avatarStackEl = $('#avatarStack');
  memberCountEl = $('#memberCount');
  roomHeadingTextEl = $('#roomHeadingText');
  roomBarEl = $('#roomBar');
  roomListEl = $('#roomList');
  roomsDrawerEl = $('#roomsDrawer');
  roomsScrimEl = $('#roomsScrim');
  settingsDrawerEl = $('#settingsDrawer');
  settingsScrimEl = $('#settingsScrim');
  newRoomScrimEl = $('#newRoomScrim');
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
  var room = currentRoom();
  if (roomHeadingTextEl) roomHeadingTextEl.textContent = (room && room.title) ? room.title : '새 단톡방';
  statusLineEl.innerHTML = state.members.map(function (m) {
    var pm = presenceMeta(m.id);
    return '<span class="st st-' + pm.cls + '" data-presence="' + presenceOf(m.id) + '">' + esc(m.name) + ' · ' + pm.label + '</span>';
  }).join('');
  avatarStackEl.innerHTML = state.members.map(function (m) {
    var pm = presenceMeta(m.id);
    return '<span class="stack-ava' + (pm.awake ? '' : ' off') + '" style="background:' + hexToRgba(m.color, 0.22) + ';color:' + m.color + ';" title="' + esc(m.name + ' · ' + pm.label) + '">' + esc(initial(m.name)) + '</span>';
  }).join('') + '<span class="stack-ava me" title="나">나</span>';
  document.title = ((room && room.title) || '새 단톡방') + ' · AI 팀 단톡방';
}

function renderPlayground() {
  if (!playgroundEl) return;
  var charsHtml = state.members.map(function (m) {
    var awake = presenceMeta(m.id).awake;
    return '<button type="button" class="char char-' + m.id + (awake ? '' : ' off') + '" data-member="' + m.id + '" aria-label="' + esc(m.name) + ' 부르기">' +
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
    '<div class="pg-hint">자는 친구를 누르면 깨워서 @로 불러요</div>' +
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
    var id = chars[i].getAttribute('data-member');
    var typing = isRespondingNow(id) || presenceOf(id) === 'pending';
    chars[i].classList.toggle('typing', typing);
    chars[i].classList.toggle('off', !presenceMeta(id).awake);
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
  return (backendReachable && backendConfigured(m.id))
    ? '필요할 때 @' + m.name + ' 로 불러 주세요. 지금은 쉬고 있어요.'
    : '지금은 연결 전이에요. 연결되면 여기서 답할게요.';
}

function welcomeHtml() {
  var room = currentRoom();
  var html = '<div class="date-pill">' + fmtDateKorean(room.createdAt) + '</div>';
  state.members.forEach(function (m) {
    if (!m.active) return;
    html += speechHtml({ memberId: m.id, name: m.name, tag: m.tag, color: m.color, text: welcomeText(m), source: (backendReachable && backendConfigured(m.id)) ? 'api' : 'offline', time: room.createdAt, welcome: true });
  });
  if (room.shared) {
    html += '<div class="room-intro"><b>공용 단톡방</b> · Muse 공간과 같은 서버 공용 기록을 함께 보고 있어요. 새 주제로 이야기하려면 위의 <b>＋ 새 단톡방</b>을 눌러 주세요.</div>';
  } else {
    html += '<div class="room-intro topic"><b>주제 · ' + esc(room.title || '') + '</b><br>이 방에서는 이 주제 맥락으로 AI가 답해요. 그냥 쓰면 모두에게 물어봐요.</div>';
  }
  return html;
}

function speechHtml(m) {
  var color = m.color || '#6B7A89';
  var isApi = m.source === 'api';
  var label = m.welcome ? '안내' : (m.pendingQuestionId ? '답 대기 중' : (isApi ? '응답' : '연결 전'));
  var labelCls = (isApi || m.welcome) ? 'lbl' : 'lbl demo';
  return '<div class="msg ai" data-member="' + esc(m.memberId) + '">' +
    '<div class="avatar-sq" style="background:' + hexToRgba(color, 0.16) + ';color:' + color + ';border-color:' + hexToRgba(color, 0.42) + '">' + esc(initial(m.name)) + '</div>' +
    '<div class="msg-body">' +
    '<div class="msg-head"><span class="msg-name">' + esc(m.name) + '</span><span class="' + labelCls + '">' + label + '</span>' +
    (m.tag ? '<span class="msg-tag">' + esc(m.tag) + '</span>' : '') + '</div>' +
    '<div class="bubble-row"><div class="bubble ai-bubble">' + renderRichText(m.text) + '</div><span class="msg-time">' + fmtKoreanTime(m.time) + '</span></div>' +
    '</div></div>';
}

function userMessageHtml(m) {
  var label = m.name || '병찬';
  return '<div class="msg me" data-member="user">' +
    '<div class="msg-body">' +
    '<div class="msg-head me-head"><span class="msg-name user-name">' + esc(label) + '</span>' + (m.mine ? '<span class="me-tag">나</span>' : '') + '</div>' +
    '<div class="bubble-row">' +
    '<span class="msg-time">' + fmtKoreanTime(m.time) + '</span>' +
    '<div class="bubble me-bubble">' + esc(m.text) + '</div></div></div></div>';
}

function typingHtml(member) {
  var color = member.color || '#6B7A89';
  var pm = presenceMeta(member.id);
  var labelCls = (pm.cls === 'busy' || pm.cls === 'ok') ? 'lbl' : 'lbl demo';
  return '<div class="msg ai typing" data-member="' + esc(member.id) + '">' +
    '<div class="avatar-sq" style="background:' + hexToRgba(color, 0.16) + ';color:' + color + ';border-color:' + hexToRgba(color, 0.42) + '">' + esc(initial(member.name)) + '</div>' +
    '<div class="msg-body"><div class="msg-head"><span class="msg-name">' + esc(member.name) + '</span><span class="' + labelCls + '">' + (pm.awake ? pm.label : '응답 준비 중') + '</span>' +
    (member.tag ? '<span class="msg-tag">' + esc(member.tag) + '</span>' : '') + '</div>' +
    '<div class="bubble-row"><div class="bubble ai-bubble typing-bubble"><span class="tdots"><i></i><i></i><i></i></span></div></div></div></div>';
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
  var roomTitleShort = clip(currentRoom().title || '', 18);
  if (inMeeting) {
    mentionBarEl.hidden = true;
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
  } else {
    meetingBarEl.hidden = true;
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
    composerInput.placeholder = '회의 안건을 입력하세요 — Enter를 누르면 회의가 시작돼요';
    composerHintEl.textContent = '↑ 또는 Enter 를 누르면 4인방이 라운드별로 토론하고 프라이데이 결론 카드를 정리합니다';
    sendBtnEl.classList.remove('off');
  } else {
    composerInput.placeholder = currentRoom().shared
      ? '메시지를 입력하세요 (@로 부르기)'
      : '‘' + clip(roomTitleShort, 14) + '’ 주제로 메시지 입력';
    composerHintEl.textContent = currentRoom().shared
      ? '@자비스 · @Gemini · @프라이데이 · @피클 또는 @모두 를 붙여 보내 보세요 · Enter 전송'
      : '멘션 없이 보내면 모두에게 물어봐요 · @피클처럼 한 명만 부르기 · Enter 전송';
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

function renderRoomBar() {
  if (!roomBarEl) return;
  var html = '';
  state.rooms.forEach(function (r) {
    var active = r.id === state.currentRoomId;
    html += '<button type="button" class="room-chip' + (active ? ' active' : '') + '" data-room-id="' + esc(r.id) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
      '<span class="rc-ico" aria-hidden="true">' + (r.shared ? '📌' : '💬') + '</span>' +
      '<span class="rc-name">' + esc(r.title || '새 단톡방') + '</span></button>';
  });
  html += '<button type="button" class="room-chip add" id="roomAddBtn" aria-label="새 단톡방 만들기">＋ 새 단톡방</button>';
  roomBarEl.innerHTML = html;
  var act = roomBarEl.querySelector ? roomBarEl.querySelector('.room-chip.active') : null;
  if (act && act.scrollIntoView) {
    try { act.scrollIntoView({ inline: 'nearest', block: 'nearest' }); } catch (e) {}
  }
}

function renderRooms() {
  renderRoomBar();
  if (!roomListEl) return;
  var html = '';
  state.rooms.forEach(function (r) {
    var active = r.id === state.currentRoomId ? ' active' : '';
    var preview = r.shared ? ('공용 · ' + lastPreviewText(r)) : lastPreviewText(r);
    html += '<div class="room-item' + active + '" role="button" tabindex="0" data-room-id="' + esc(r.id) + '">' +
      '<span class="room-thumb">' + (r.shared ? '📌' : (lastConclusion(r) ? '📋' : '💬')) + '</span>' +
      '<span class="room-info"><span class="room-name">' + esc(r.title || '새 단톡방') + '</span>' +
      '<span class="room-sub">' + esc(clip(preview, 44)) + '</span></span>' +
      (r.shared ? '<span class="room-badge">공용</span>' :
        '<button type="button" class="room-edit" aria-label="' + esc((r.title || '방') + ' 이름 바꾸기') + '" title="이름 바꾸기">✎</button>' +
        '<button type="button" class="room-del" aria-label="' + esc((r.title || '방') + ' 삭제') + '" title="삭제">✕</button>') +
      '</div>';
  });
  roomListEl.innerHTML = html;
  var clearBtn = $('#clearRoomBtn');
  if (clearBtn) {
    var room = currentRoom();
    clearBtn.disabled = !(room.messages.length > 0) && !rt.running;
    if (room.shared) {
      clearBtn.textContent = '🧹 내 화면에서만 공용 대화 숨기기';
      clearBtn.title = '공용 기록은 지워지지 않고 이 브라우저 화면에서만 숨겨집니다';
    } else {
      clearBtn.textContent = '🧹 이 방 대화 지우기';
      clearBtn.title = '이 주제 방의 대화만 이 브라우저에서 지웁니다';
    }
  }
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

/* 주제별 방에서 AI(서버)에 넘길 주제 맥락 앞문장. 공용 방은 빈 문자열. */
function roomTopicPrefix(room) {
  if (!room || room.shared) return '';
  var t = oneLine(room.title || room.topic || '').slice(0, 60);
  return t ? '[단톡방 주제: ' + t + ']' : '';
}
function stripTopicPrefix(text) {
  return String(text == null ? '' : text).replace(/^\[단톡방 주제: [^\]]*\]\s*/, '');
}

function sendChatMessage(text) {
  var room = currentRoom();
  var pm = parseMentions(text);
  /* 멘션이 없으면 AI를 부르지 않는다.
     공용 방은 서버 공용 기록에 남기고(공간에도 그대로 보인다), 주제별 방은 이 브라우저에만 저장한다. */
  if (!pm.all && !pm.matched.length) {
    if (room.shared) {
      postSharedMessage(text);
      return;
    }
    /* 주제 방에서는 멘션이 없어도 방 전체(@모두)에게 묻는 것으로 본다. */
    pm.all = true;
  }
  var clientId = newClientId();
  addMessage(room, { type: 'user', text: text, name: myName(), mine: true, clientId: clientId });
  room.updatedAt = Date.now();
  if (room.shared) saveSoon();
  renderStream();
  renderRooms();
  renderHeader();
  scrollToBottom();

  var activeIds = state.members.filter(function (m) { return m.active; }).map(function (m) { return m.id; });
  var targets = [];
  if (pm.all) {
    targets = activeIds.slice();
  } else {
    targets = pm.matched.filter(function (id) { return activeIds.indexOf(id) !== -1; });
    if (!targets.length && pm.matched.length) {
      var offNames = pm.matched.map(function (id) { var mm = memberById(id); return mm ? mm.name : id; }).join(', ');
      addMessage(room, { type: 'system', text: offNames + ' — 지금은 꺼져 있어요. 설정(⚙)에서 켜면 부를 수 있어요.' });
      saveState();
      renderStream();
      scrollToBottom();
      toast('부른 친구가 꺼져 있어요. 설정에서 켤 수 있어요.');
      /* 공용 방이면 부른 말 자체는 공용 기록에 남긴다(낙관적 말풍선은 서버 행으로 교체됨). */
      if (room.shared) {
        fetch(API_BASE + '/api/messages', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: myName(), text: text, clientId: clientId })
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
  runChatReplies(text, targets, clientId);
}

async function runChatReplies(rawText, targets, clientId) {
  var room = currentRoom();
  var runId = ++rt.runId;
  rt.running = true;
  rt.kind = 'chat';
  rt.paused = false;
  rt.queuedNotes = [];
  rt.typingMember = null;
  rt.inflight = targets.slice();
  var clean = stripMentions(rawText) || rawText;
  var history = roomHistory(room).slice(0, -1); /* 방금 보낸 내 메시지 제외 */
  var prefix = roomTopicPrefix(room);
  var askMessage = prefix ? prefix + '\n' + clean : clean;
  /* 주제별 방의 서버 기록에는 주제를 앞에 붙여 남긴다(공용 방에는 seq 매핑으로 안 보이고, 공간에는 맥락이 보임). */
  var logText = prefix ? (prefix + ' ' + rawText) : rawText;
  renderComposerArea();
  try {
    var first = memberById(targets[0]);
    if (first) showTyping(first.id);
    refreshPresenceUI(true);
    var data = await askBackend(askMessage, targets.length >= 4 ? ['all'] : targets, history,
      { clientId: clientId, logText: logText });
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
  updatePlaygroundTyping();
  refreshPresenceUI(true);
}

function startMeeting(topic) {
  if (rt.running) return;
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
  if (room.shared) postSharedMessage('🎙 회의 안건: ' + topic); /* 안건은 공용 기록에도 남긴다 */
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
  var descEl = $('#newRoomDesc');
  var okBtn = $('#newRoomOk');
  if (!newRoomScrimEl || !input) return;
  if (roomModalMode === 'rename') {
    var r = findRoom(roomId);
    if (!r || r.shared) return;
    titleEl.textContent = '단톡방 이름 바꾸기';
    descEl.textContent = '새 주제(이름)를 입력해 주세요. 이 방의 AI들은 바뀐 주제를 기억해요.';
    okBtn.textContent = '저장';
    input.value = r.title || '';
  } else {
    titleEl.textContent = '새 단톡방 만들기';
    descEl.textContent = '이 방에서 다룰 주제를 적어 주세요. 이 방의 AI들은 이 주제 맥락으로 답해요.';
    okBtn.textContent = '만들기';
    input.value = '';
  }
  newRoomScrimEl.hidden = false;
  requestAnimationFrame(function () {
    newRoomScrimEl.classList.add('show');
    setTimeout(function () { try { input.focus(); } catch (e) {} }, 60);
  });
}

function closeRoomModal() {
  if (!newRoomScrimEl) return;
  newRoomScrimEl.classList.remove('show');
  setTimeout(function () { newRoomScrimEl.hidden = true; }, 160);
}

function submitRoomModal() {
  var input = $('#newRoomInput');
  var val = String((input && input.value) || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!val) { toast('주제를 입력해 주세요.'); if (input) input.focus(); return; }
  if (roomModalMode === 'rename') {
    var r = findRoom(roomModalTargetId);
    if (r && !r.shared) {
      r.title = val; r.topic = val; r.updatedAt = Date.now();
      saveState();
      renderAll(); refreshPresenceUI(true);
      toast('이름을 바꿨어요.');
    }
    closeRoomModal();
    return;
  }
  closeRoomModal();
  openTopicRoom(val);
}

function openTopicRoom(title) {
  if (rt.running) { toast('답을 준비하고 있어요. 끝난 뒤에 새 방을 만들 수 있어요.'); return null; }
  var room = makeTopicRoom(title);
  state.currentRoomId = room.id;
  ui.meetingMode = false;
  saveState();
  closeRooms();
  renderAll(); refreshPresenceUI(true);
  composerInput.focus();
  toast('‘' + room.title + '’ 단톡방을 만들었어요 — 이 주제로 대화를 시작해 보세요.');
  return room;
}

function newRoom() {
  openRoomModal('new');
}

function switchRoom(id) {
  var r = findRoom(id);
  if (!r) return;
  if (id === state.currentRoomId) { closeRooms(); return; }
  if (rt.running) { toast('답을 준비하고 있어요. 끝난 뒤에 방을 옮길 수 있어요.'); return; }
  state.currentRoomId = id;
  ui.meetingMode = false;
  saveState();
  closeRooms();
  renderAll(); refreshPresenceUI(true);
}

function deleteRoom(id) {
  var r = findRoom(id);
  if (!r) return;
  if (r.shared) { toast('공용 단톡방은 삭제할 수 없어요. 대화만 화면에서 숨기려면 대화 숨기기를 써 주세요.'); return; }
  if (rt.running) { toast('답을 준비하고 있어요. 끝난 뒤에 삭제할 수 있어요.'); return; }
  askConfirm('단톡방을 삭제할까요?', '‘' + r.title + '’ 방과 이 방의 대화 기록이 이 브라우저에서 지워집니다.', '삭제').then(function (ok) {
    if (!ok) return;
    var idx = state.rooms.indexOf(r);
    if (idx !== -1) state.rooms.splice(idx, 1);
    if (state.currentRoomId === r.id) state.currentRoomId = SHARED_ROOM_ID;
    saveState();
    renderAll(); refreshPresenceUI(true);
    toast('‘' + r.title + '’ 방을 삭제했어요.');
  });
}

function resetRoom() {
  var room = currentRoom();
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
    ui.meetingMode = false;
    saveState();
    renderAll(); refreshPresenceUI(true);
    toast('이 방의 대화를 지웠어요.');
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
        if (typeof obj.settings.playgroundOpen === 'boolean') state.settings.playgroundOpen = obj.settings.playgroundOpen;
      }
      ui.meetingMode = false;
      saveState();
      renderPlayground();
      renderAll();
      fetchSharedMessages(true);
      toast('멤버·설정을 복원했어요. 대화는 공용 기록 그대로예요.');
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
  var desc = $('#modeDesc');
  if (desc) {
    desc.textContent = state.members.map(function (m) {
      var pm = presenceMeta(m.id);
      return m.name + ' · ' + pm.label + (backendConfigured(m.id) ? '' : ' (서버 연결 전)');
    }).join('  /  ') + ' — 접속 표시는 실제 응답 중이거나 최근 10분 안에 활동이 확인된 멤버에게만 켜집니다. 키는 서버에만 있어 이 화면에 입력할 것이 없습니다.';
  }
  renderMemberEditor();
}

function refreshMemberUI(id) {
  renderHeader();
  if (!mentionBarEl.hidden) renderMentionBar();
  if (!currentRoom().messages.length) renderStream();
  var m = memberById(id);
  var ch = playgroundEl ? playgroundEl.querySelector('.char[data-member="' + id + '"]') : null;
  if (ch && m) {
    ch.classList.toggle('off', !presenceMeta(id).awake);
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
  roomBarEl.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (!b) return;
    if (b.id === 'roomAddBtn') { openRoomModal('new'); return; }
    var id = b.getAttribute('data-room-id');
    if (id) switchRoom(id);
  });
  roomListEl.addEventListener('click', function (e) {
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

  /* 새 단톡방 모달 */
  if (newRoomScrimEl) {
    $('#newRoomOk').addEventListener('click', submitRoomModal);
    $('#newRoomCancel').addEventListener('click', closeRoomModal);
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

  /* 멘션 바 · 회의 바 */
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
  /* 스트림 내부 버튼 (복사) */
  streamInnerEl.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!t) return;
    var act = t.getAttribute('data-action');
    if (act === 'copy-board') copyBoardRow();
    else if (act === 'copy-md') copyMarkdown();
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
      if (newRoomScrimEl && !newRoomScrimEl.hidden) { closeRoomModal(); return; }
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
  sharedRoom();
  currentRoom();
  saveState();

  bindEvents();
  renderPlayground();
  renderAll();
  refreshPresenceUI(true);
  fetchBackendStatus();
  fetchSharedMessages(true);
  pollPendingAnswers();
  setInterval(function () { fetchSharedMessages(false); }, 10000);
  setInterval(function () { fetchBackendStatus(); }, 60000);
  setInterval(function () { refreshPresenceUI(false); }, 20000);
  registerSW();

  window.__aiWarRoom = {
    version: APP_VERSION,
    state: state,
    rt: rt,
    ui: ui,
    startMeeting: startMeeting,
    sendChatMessage: sendChatMessage,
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
    stripMentions: stripMentions,
    buildBoardRow: buildBoardRow,
    buildMarkdown: buildMarkdown,
    buildBackup: buildBackup,
    copyBoardRow: copyBoardRow,
    copyMarkdown: copyMarkdown,
    resetRoom: resetRoom,
    mergeServerMessages: mergeServerMessages,
    fetchSharedMessages: fetchSharedMessages,
    postSharedMessage: postSharedMessage,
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
