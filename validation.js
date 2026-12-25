export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function check(condition, message, status = 400) {
  if (!condition) throw new ApiError(status, message);
}

function text(value, label, min, max) {
  check(typeof value === 'string', `${label} 항목을 확인해 주세요.`);
  const normalized = value.trim().normalize('NFC');
  check(
    normalized.isWellFormed() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(normalized),
    `${label}에 사용할 수 없는 문자가 있습니다.`,
  );
  const length = [...normalized].length;
  check(
    length >= min && length <= max,
    `${label} 항목은 ${min ? min + '~' + max + '자' : max + '자 이내'}로 입력해 주세요.`,
  );
  return normalized;
}

export function nickname(value) {
  const name = text(value, '닉네임', 2, 16);
  check(
    /^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9_]+$/u.test(name),
    '닉네임에는 한글, 영문, 숫자, 밑줄만 쓸 수 있어요.',
  );
  return name;
}

export function credentials(input) {
  const name = nickname(input.name);
  const { password } = input;
  check(
    typeof password === 'string' &&
      password.isWellFormed() &&
      password.trim() &&
      [...password].length >= 8 &&
      [...password].length <= 128,
    '비밀번호는 8~128자로 입력해 주세요.',
  );
  return { name, password };
}

const types = ['made', 'test', 'need', 'free'];

export function feedFilters(params) {
  const type = params.get('type') ?? '';
  const scope = params.get('scope') ?? 'all';
  const sort = params.get('sort') ?? 'latest';
  const page = params.get('page') ?? '1';
  const q = text(params.get('q') ?? '', '검색어', 0, 100);
  check(!type || types.includes(type), '글 유형을 확인해 주세요.');
  check(['all', 'mine', 'saved'].includes(scope), '목록을 확인해 주세요.');
  check(['comments', 'latest', 'popular'].includes(sort), '정렬 기준을 확인해 주세요.');
  check(/^[1-9]\d{0,8}$/.test(page), '페이지 번호를 확인해 주세요.');
  return { type, scope, sort, page: Number(page), q };
}

export function postFields(input) {
  const { type, tags = [] } = input;
  check(types.includes(type), '글 유형을 선택해 주세요.');
  const title = text(input.title, '제목', 2, 100);
  const body = text(input.body, '내용', 2, 5000);
  const feedback = text(input.feedback ?? '', '피드백 요청', type === 'test' ? 1 : 0, 300);
  const url = text(input.url ?? '', '서비스 주소', 0, 2048);
  check(url || !['made', 'test'].includes(type), '서비스 주소를 입력해 주세요.');
  if (url) {
    check(
      /^https?:\/\/[^/]/i.test(url) && !/[\s\\]/u.test(url) && URL.canParse(url),
      'http 또는 https로 시작하는 올바른 주소를 입력해 주세요.',
    );
    const parsed = new URL(url);
    check(
      parsed.hostname && !parsed.username && !parsed.password,
      '로그인 정보가 없는 주소를 입력해 주세요.',
    );
  }
  check(Array.isArray(tags) && tags.length <= 4, '태그는 최대 4개까지 넣을 수 있어요.');
  const labels = tags.map((value) => {
    const tag = text(value, '태그', 1, 16);
    check(
      /^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9_+.\-]+$/u.test(tag),
      '태그에는 한글, 영문, 숫자, _, +, ., -만 쓸 수 있어요.',
    );
    return tag;
  });
  return { type, title, body, url, feedback, tags: JSON.stringify([...new Set(labels)]) };
}

export function commentFields(input) {
  const { parentId = null } = input;
  check(
    parentId === null || (Number.isSafeInteger(parentId) && parentId > 0),
    '답글을 남길 댓글을 확인해 주세요.',
  );
  return { body: text(input.body, '댓글', 1, 1000), parentId };
}
