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
  kitchen_sink: {
    space: '주방',
    name: '싱크대',
    tint: '#DFEBE6',
    guide: [
      ['싱크대 전경', '상판과 싱크볼이 함께 보이도록 찍어 주세요.'],
      ['수전과 배수구', '물때나 파손이 있다면 위치와 상태가 함께 보이도록 찍어 주세요.'],
      ['싱크대 아래 배관', '하부장을 열 수 있다면 배관 주변의 물기나 변색을 기록해 주세요.'],
    ],
  },
  toilet: {
    space: '욕실',
    name: '변기',
    tint: '#E5EDE9',
    guide: [
      ['변기 전경', '변기와 바닥이 함께 보이도록 찍어 주세요.'],
      ['시트와 바닥 접합부', '깨짐이나 물기가 있는 부분을 가까이에서 찍어 주세요.'],
    ],
  },
  shower: {
    space: '욕실',
    name: '샤워기',
    tint: '#DEEBEF',
    guide: [
      ['샤워기 전경', '샤워기 헤드, 호스, 수전이 함께 보이도록 찍어 주세요.'],
      ['호스와 수전 연결부', '물이 새거나 부식된 연결부가 있다면 가까이에서 찍어 주세요.'],
    ],
  },
  entrance_door: {
    space: '현관',
    name: '현관문',
    tint: '#E9E7DE',
    guide: [
      ['현관문 전경', '문과 문틀이 함께 보이도록 찍어 주세요.'],
      ['손잡이와 문틀', '손잡이나 문틀에 헐거움, 긁힘, 틈이 있다면 기록해 주세요.'],
    ],
  },
  wall_ceiling: {
    space: '실내',
    name: '벽·천장',
    tint: '#E9E9E1',
    guide: [
      ['벽과 천장 전경', '어느 방의 어느 벽인지 알아볼 수 있도록 주변과 함께 찍어 주세요.'],
      ['변색이나 손상 부위', '얼룩, 균열, 벽지 들뜸이 있다면 가까이에서 찍어 주세요.'],
    ],
  },
  floor: {
    space: '실내',
    name: '바닥',
    tint: '#ECE7E1',
    guide: [
      ['바닥 전경', '방 안의 위치를 알아볼 수 있도록 바닥과 주변을 함께 찍어 주세요.'],
      ['찍힘이나 들뜸 부위', '마감재의 찍힘, 긁힘, 들뜸이 있다면 가까이에서 찍어 주세요.'],
    ],
  },
} as const;

export type BuiltInFacilityId = keyof typeof facilities;
export type CustomFacilityId = `custom-${string}`;
export type FacilityId = BuiltInFacilityId | CustomFacilityId;
export type CustomFacility = { id: CustomFacilityId; space: string; name: string; deleted?: boolean };
export type Facility = { space: string; name: string; tint: string; guide: readonly (readonly [string, string])[] };
export const builtInFacilityIds = Object.keys(facilities) as BuiltInFacilityId[];

const customFacilityGuide = [
  ['시설 전경', '시설과 주변 위치가 함께 보이도록 찍어 주세요.'],
  ['문제 부위', '흠집이나 손상이 있다면 가까이에서 상태가 잘 보이도록 찍어 주세요.'],
] as const;

export function isCustomFacilityId(id: unknown): id is CustomFacilityId {
  return typeof id === 'string' && id.length <= 64 && /^custom-[a-z0-9]+-[a-z0-9]+$/.test(id);
}

export function sameFacilityLabel(a: { space: string; name: string }, b: { space: string; name: string }) {
  return a.space.toLowerCase() === b.space.toLowerCase() && a.name.toLowerCase() === b.name.toLowerCase();
}

export function facilityCatalog(customFacilities: CustomFacility[]): Record<FacilityId, Facility> {
  return {
    ...facilities,
    ...Object.fromEntries(customFacilities.map((facility) => [facility.id, {
      ...facility,
      name: facility.deleted ? facility.name + ' (삭제된 시설)' :
        Object.values(facilities).some((preset) => sameFacilityLabel(preset, facility))
          ? facility.name + ' (직접 추가)' : facility.name,
      tint: '#DFEBE6', guide: customFacilityGuide,
    }])),
  };
}

export const recordTypes = {
  arrival: '입주 점검',
  living: '거주 중 점검',
  departure: '퇴실 점검',
  issue: '하자 기록',
  action: '조치 기록',
} as const;

export type RecordType = keyof typeof recordTypes;
export const standardTypes = ['arrival', 'living', 'departure', 'issue'] as const;

export type DraftPhoto = { uri: string } & ({ extension: string } | { savedName: string });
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
  updatedAt?: string;
  deletedAt?: string;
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

export function validateDraft(draft: Draft, records: Inspection[], editing = false) {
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
    !editing &&
    !records.some((record) => !record.deletedAt && record.id === draft.issueId && record.type === 'issue' &&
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
