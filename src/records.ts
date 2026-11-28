export const facilities = {
  basin: {
    space: '욕실',
    name: '세면대',
    tint: '#DDEADD',
    guide: [
      ['세면대 전경', '세면대와 주변이 한 장에 보이도록 정면에서 찍어 주세요.'],
      ['하부 배관 연결부', '열 수 있는 하부장이 있다면 연결부와 배수관이 함께 보이도록 찍어 주세요.'],
      ['하부 바닥', '물기나 변색이 있다면 위치가 보이는 사진과 가까운 사진을 남겨 주세요.'],
    ],
  },
  window: {
    space: '방',
    name: '창틀',
    tint: '#D9E9D3',
    guide: [
      ['창틀 전경', '창 전체와 벽면 경계가 한 장에 보이도록 찍어 주세요.'],
      ['모서리와 실리콘', '변색이나 벌어짐이 보이면 모서리와 주변을 함께 찍어 주세요.'],
      ['하단 레일', '레일과 아래쪽 창틀에 물기나 이물질이 있는지 남겨 주세요.'],
    ],
  },
} as const;

export type FacilityId = keyof typeof facilities;

export const recordTypes = {
  arrival: '입주 점검',
  living: '거주 중 점검',
  departure: '퇴실 점검',
  issue: '하자 기록',
  action: '조치 기록',
} as const;

export type RecordType = keyof typeof recordTypes;
export const standardTypes = ['arrival', 'living', 'departure', 'issue'] as const;

export type DraftPhoto = { uri: string; extension: string };
export type Draft = {
  facilityId: FacilityId;
  type: RecordType;
  date: string;
  note: string;
  photos: DraftPhoto[];
  unchecked: string[];
  issueId?: string;
};
export type Inspection = Omit<Draft, 'photos'> & {
  id: string;
  createdAt: string;
  photoNames: string[];
};

export function localDate(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return [date.getFullYear(), month, day].join('-');
}

export function createDraft(facilityId: FacilityId, issueId?: string): Draft {
  return {
    facilityId,
    type: issueId ? 'action' : 'arrival',
    issueId,
    date: localDate(),
    note: '',
    photos: [],
    unchecked: [],
  };
}

export function validateDraft(draft: Draft, records: Inspection[]) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) {
    return '날짜를 YYYY-MM-DD 형식으로 입력해 주세요.';
  }
  const date = new Date(draft.date + 'T00:00:00Z');
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== draft.date) {
    return '달력에 있는 날짜를 입력해 주세요.';
  }
  if (draft.type === 'arrival' && draft.photos.length === 0) {
    return '입주 점검은 시설 사진을 한 장 이상 추가해 주세요.';
  }
  if (
    draft.type === 'action' &&
    !records.some((record) => record.id === draft.issueId && record.type === 'issue' &&
      record.facilityId === draft.facilityId)
  ) {
    return '이 시설의 하자 기록에서 조치를 추가해 주세요.';
  }
  if (!draft.photos.length && !draft.note.trim()) {
    return '사진이나 메모를 추가해 주세요.';
  }
  return undefined;
}

export function timeline(records: Inspection[], facilityId?: FacilityId) {
  return records.filter((record) => !facilityId || record.facilityId === facilityId).sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
}

export function makeId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}
