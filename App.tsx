import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ComponentRef, ReactNode } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Alert as NativeAlert, AppState, BackHandler, Image, Keyboard, Platform, Pressable, ScrollView, Share, StatusBar,
  StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import type { PressableProps, TextInputProps } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import type { User } from '@supabase/supabase-js';
import {
  builtInFacilityIds, createDraft, facilities, facilityCatalog, isCustomFacilityId, recordTypes, standardTypes, timeline, validateDraft,
} from './src/records';
import type { BuiltInFacilityId, CustomFacility, Draft, Facility, FacilityId, Inspection } from './src/records';
import { addFacility, deleteDiary, deleteFacility, guestDiaryCounts, loadDiary, moveGuestDiary, photoFile, saveDiary, updateDiary } from './src/storage';
import type { Diary } from './src/storage';
import { localPhotoPreview } from './src/photo-files';
import { cloud, restoreDiary, uploadDiary } from './src/cloud';
import type { SocialProvider } from './src/cloud';
import { signInWithSocialProvider } from './src/social-auth';
import {
  acceptInvite, accountRoleLabels, addBuilding, addUnit, changeRepair, createInvite, endTenancy, getAccountRole,
  loadManagement, loadOwnerHistoryDirectory, loadOwnerPendingRepairs, loadUnitRepairHistory, previousManagementRoles, publishNotice, repairStatuses,
  requestId, saveAccountRole, saveUnit, sendRepair, unitStatuses, viewRepairPhoto,
} from './src/management';
import type { AccountRole, ManagementData, Notice, OwnerHistoryDirectory, OwnerPendingRepair, Repair, RepairHistoryCursor, Unit, UnitStatus } from './src/management';

const palette = {
  canvas: '#F2F5F2', paper: '#FFFFFF', pearl: '#F8FAF8',
  ink: '#192620', muted: '#52615A', line: '#DCE4DE',
  green: '#224B3B', focus: '#397657', onDark: '#DEEFE1', mint: '#E1EEE2',
  dark: '#193E31', warning: '#A13127',
};

const Alert: Pick<typeof NativeAlert, 'alert'> = Platform.OS !== 'web' ? NativeAlert : {
  alert(title, message, buttons) {
    const prompt = [title, message].filter(Boolean).join('\n\n');
    if (!buttons?.length) {
      window.alert(prompt);
      return;
    }
    const action = buttons.find((button) => button.style !== 'cancel');
    const confirmed = window.confirm(prompt);
    (confirmed ? action : buttons.find((button) => button.style === 'cancel'))?.onPress?.();
  },
};

type RepairTarget = { buildingId: string; unitId: string; repairId: string };
type TabScreen = { name: 'home' | 'archive' | 'management'; facilityId?: FacilityId; personalArchive?: boolean; repairTarget?: RepairTarget };
type Screen = TabScreen
  | { name: 'cloud'; from: TabScreen }
  | { name: 'facility'; from: TabScreen }
  | { name: 'detail'; id: string; facilityId: FacilityId }
  | { name: 'editor'; facilityId: FacilityId; issueId?: string; recordId?: string; from?: TabScreen };

const icons = {
  home: { ios: 'house', android: 'home' },
  archive: { ios: 'folder', android: 'folder_open' },
  management: { ios: 'building.2', android: 'apartment' },
  account: { ios: 'person.crop.circle', android: 'account_circle' },
  add: { ios: 'plus', android: 'add' },
  back: { ios: 'chevron.left', android: 'chevron_left' },
  next: { ios: 'chevron.right', android: 'chevron_right' },
  expand: { ios: 'chevron.down', android: 'expand_more' },
  collapse: { ios: 'chevron.up', android: 'expand_less' },
  basin: { ios: 'drop', android: 'water_drop' },
  window: { ios: 'window.vertical.closed', android: 'window' },
  kitchen_sink: { ios: 'spigot', android: 'countertops' },
  toilet: { ios: 'toilet', android: 'wc' },
  shower: { ios: 'shower', android: 'shower' },
  entrance_door: { ios: 'door.left.hand.closed', android: 'door_front' },
  wall_ceiling: { ios: 'square.split.2x1', android: 'wallpaper' },
  floor: { ios: 'square.grid.3x3', android: 'grid_on' },
  facility: { ios: 'square.grid.2x2', android: 'widgets' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh' },
} satisfies Record<string, SymbolViewProps['name']>;

function Icon({ name, size = 21, color = palette.green }: {
  name: keyof typeof icons; size?: number; color?: string;
}) {
  const symbol = icons[name];
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SymbolView name={{ ...symbol, web: symbol.android }} size={size} tintColor={color} />
    </View>
  );
}

const UseGlass = createContext(false);

function GlassBackground() {
  const useGlass = useContext(UseGlass);
  return useGlass
    ? <GlassView pointerEvents="none" glassEffectStyle="regular" style={styles.glassBackground} />
    : <View pointerEvents="none" style={[styles.glassBackground, styles.glassFallback,
        Platform.OS === 'web' && styles.glassWeb]} />;
}

function Control({ style, disabled, darkSurface = false, ...props }: PressableProps & { darkSurface?: boolean }) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={(state) => [
        typeof style === 'function' ? style(state) : style,
        focused && !disabled && styles.focusRing,
        focused && !disabled && darkSurface && styles.focusRingOnDark,
        state.pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    />
  );
}

function Button({
  title, onPress, secondary = false, disabled = false,
}: { title: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return (
    <Control accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={[styles.button, secondary && styles.secondary]}>
      <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{title}</Text>
    </Control>
  );
}

const socialButtons = [
  { provider: 'google', title: 'Google로 계속하기', icon: require('./assets/google-sign-in.png') },
  { provider: 'kakao', title: '카카오 로그인', icon: require('./assets/kakao-sign-in.png') },
] as const;

function SocialAuthButtons({ disabled, onSelect }: {
  disabled: boolean; onSelect: (provider: SocialProvider) => void;
}) {
  return (
    <View style={[styles.guide, styles.socialButtons]}>
      {socialButtons.map(({ provider, title, icon }) => (
        <Control key={provider} disabled={disabled} accessibilityState={{ disabled }}
          accessibilityLabel={title} onPress={() => onSelect(provider)}
          style={[styles.socialButton, provider === 'kakao' && styles.kakaoButton]}>
          <Image source={icon} accessible={false} style={styles.socialIcon} resizeMode="contain" />
          <Text style={[styles.socialLabel, provider === 'kakao' && styles.kakaoLabel]}>{title}</Text>
        </Control>
      ))}
    </View>
  );
}

function Chip({ title, selected, onPress, disabled = false }: {
  title: string; selected: boolean; onPress: () => void; disabled?: boolean;
}) {
  return (
    <Control accessibilityState={{ selected, disabled }} disabled={disabled}
      onPress={onPress} style={[styles.chip, selected && styles.chipActive]}>
      <Text style={[styles.chipText, selected && styles.chipTextActive]}>{title}</Text>
    </Control>
  );
}

const accountRoles: AccountRole[] = ['owner', 'tenant'];

function AccountRolePicker({ value, disabled, onSelect }: {
  value?: AccountRole; disabled: boolean; onSelect: (role: AccountRole) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="계정 유형" style={styles.segmentGroup}>
      {accountRoles.map((role) => (
        <Control key={role} accessibilityRole="radio" accessibilityState={{ checked: value === role, disabled }}
          disabled={disabled} onPress={() => onSelect(role)} style={[styles.segment, value === role && styles.segmentSelected]}>
          <Text style={[styles.segmentLabel, value === role && styles.tabLabelSelected]}>{accountRoleLabels[role]}</Text>
        </Control>
      ))}
    </View>
  );
}

type FieldRef = ComponentRef<typeof TextInput>;
const RevealField = createContext<(input: FieldRef) => void>(() => {});

function FormScrollView({ children, tabClearance = 0 }: { children: ReactNode; tabClearance?: number }) {
  const scrollView = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const activeInput = useRef<FieldRef | null>(null);

  const reveal = useCallback((input: FieldRef) => {
    activeInput.current = input;
    const keyboard = Keyboard.metrics();
    if (Platform.OS !== 'ios' || !keyboard) return;
    input.measureInWindow((_x, y, _width, height) => {
      if (!input.isFocused()) return;
      const overlap = y + height + 12 - keyboard.screenY;
      if (overlap > 0) scrollView.current?.scrollTo({ y: offset.current + overlap, animated: true });
    });
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const subscription = Keyboard.addListener('keyboardDidShow', () => {
      if (activeInput.current?.isFocused()) reveal(activeInput.current);
    });
    return () => subscription.remove();
  }, [reveal]);

  return (
    <RevealField.Provider value={reveal}>
      <ScrollView ref={scrollView} contentContainerStyle={[styles.content, tabClearance > 0 && { paddingBottom: tabClearance }]}
        automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="always" keyboardDismissMode="none"
        onScroll={(event) => { offset.current = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}>
        {children}
      </ScrollView>
    </RevealField.Provider>
  );
}

function Field({ style, onFocus, onBlur, ...props }: TextInputProps) {
  const [focused, setFocused] = useState(false);
  const input = useRef<FieldRef>(null);
  const reveal = useContext(RevealField);
  return (
    <TextInput {...props} ref={input} placeholderTextColor={palette.muted} selectionColor={palette.focus}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
        if (input.current) reveal(input.current);
      }}
      onBlur={(event) => { setFocused(false); onBlur?.(event); }}
      style={[styles.input, style, focused && styles.inputFocused]} />
  );
}

function PageHeading({ title, children, large = false }: { title: string; children?: ReactNode; large?: boolean }) {
  return (
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={[styles.headingText, large && styles.largeHeading]}>{title}</Text>
      {children}
    </View>
  );
}

function Photo({ uri, description }: { uri: string; description: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <View style={[styles.photo, styles.photoFallback]}><Text style={styles.muted}>사진을 열 수 없어요.</Text></View>
  ) : (
    <Image accessibilityLabel={description} accessible source={{ uri }} style={styles.photo}
      resizeMode="contain" onError={() => setFailed(true)} />
  );
}

function SavedPhoto({ ownerId, name, description, thumbnail = false }: {
  ownerId: string | null; name: string; description: string; thumbnail?: boolean;
}) {
  const [preview, setPreview] = useState<{ name: string; ownerId: string | null; uri: string | null }>();
  useEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | undefined;
    void localPhotoPreview(photoFile(ownerId, name)).then((photo) => {
      if (cancelled) {
        photo.dispose();
        return;
      }
      dispose = photo.dispose;
      setPreview({ ownerId, name, uri: photo.uri });
    }, () => {
      if (!cancelled) setPreview({ ownerId, name, uri: null });
    });
    return () => { cancelled = true; dispose?.(); };
  }, [ownerId, name]);

  if (preview?.ownerId !== ownerId || preview.name !== name) return <ActivityIndicator color={palette.green} />;
  if (!preview.uri) return <Text style={styles.muted}>사진을 열 수 없어요.</Text>;
  if (thumbnail) return <Image accessible accessibilityLabel={description} source={{ uri: preview.uri }} style={styles.thumbnail} />;
  return <Photo key={preview.uri} uri={preview.uri} description={description} />;
}

function photosFromAssets(assets: ImagePicker.ImagePickerAsset[]) {
  return assets.map((asset) => {
    const extension = asset.uri.split(/[?#]/)[0]?.match(/\.(jpg|jpeg|png|webp|heic|heif|gif|avif|bmp)$/i)?.[1];
    const mimeExtension = asset.mimeType?.match(/^image\/(jpeg|png|webp|heic|heif|gif|avif|bmp)$/i)?.[1];
    const nameExtension = asset.fileName?.match(/\.(jpg|jpeg|png|webp|heic|heif|gif|avif|bmp)$/i)?.[1];
    return { uri: asset.uri, extension: (extension ?? mimeExtension ?? nameExtension ?? 'jpg').toLowerCase() };
  });
}

async function pickPhotos(source: 'camera' | 'library', limit?: number) {
  if (source === 'camera' && Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new Error('설정에서 카메라 접근을 허용하거나 앨범의 사진을 추가해 주세요.');
  }
  const result = await (source === 'camera'
    ? ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
    : ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: limit, quality: 1 }))
    .catch(() => { throw new Error('사진을 가져오지 못했어요. 다시 시도해 주세요.'); });
  return result.canceled ? [] : photosFromAssets(result.assets).slice(0, limit);
}

function RecordEditor({
  initialFacility, issueId, savedRecord, ownerId, records, catalog, facilityIds, onCancel, onSave,
}: {
  initialFacility: FacilityId; issueId?: string; savedRecord?: Inspection; ownerId: string | null; records: Inspection[];
  catalog: Record<FacilityId, Facility>; facilityIds: FacilityId[];
  onCancel: () => void; onSave: (record: Inspection) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => savedRecord ? {
    facilityId: savedRecord.facilityId, type: savedRecord.type, issueId: savedRecord.issueId,
    date: savedRecord.date, note: savedRecord.note, unchecked: savedRecord.unchecked,
    photos: savedRecord.photoNames.map((savedName) => ({ savedName, uri: savedName })),
  } : createDraft(initialFacility, issueId));
  const [dirty, setDirty] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string>();
  const lock = useRef(false);
  const pickerLock = useRef(false);
  const facility = catalog[draft.facilityId];

  function update(patch: Partial<Draft>) {
    setError(undefined);
    setDirty(true);
    setDraft((current) => ({ ...current, ...patch }));
  }

  const goBack = useCallback(() => {
    if (lock.current || pickerLock.current) return;
    if (reviewing) {
      setReviewing(false);
      return;
    }
    if (dirty) {
      Alert.alert(savedRecord ? '수정을 취소할까요?' : '작성을 취소할까요?', '지금 입력한 내용은 저장되지 않아요.', [
        { text: '계속하기', style: 'cancel' },
        { text: '취소하고 나가기', style: 'destructive', onPress: onCancel },
      ]);
      return;
    }
    onCancel();
  }, [dirty, onCancel, reviewing, savedRecord]);

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => listener.remove();
  }, [goBack]);

  async function addPhoto(source: 'camera' | 'library') {
    if (lock.current || pickerLock.current) return;
    pickerLock.current = true;
    setPicking(true);
    setError(undefined);
    try {
      const additions = await pickPhotos(source);
      if (additions.length) {
        setDirty(true);
        setDraft((current) => ({ ...current, photos: [...current.photos, ...additions] }));
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : '사진을 가져오지 못했어요. 다시 시도해 주세요.');
    } finally {
      setPicking(false);
      pickerLock.current = false;
    }
  }

  function checkDraft() {
    if (lock.current || pickerLock.current) return;
    const problem = validateDraft(draft, records, !!savedRecord);
    setError(problem);
    if (!problem) setReviewing(true);
  }

  async function save() {
    if (lock.current || pickerLock.current) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const entry = savedRecord ? await updateDiary(ownerId, savedRecord, draft) : await saveDiary(ownerId, draft);
      setBusy(false);
      onSave(entry);
    } catch (saveError) {
      setError(saveError instanceof Error && saveError.message === '기록이 변경됐어요. 시설 이력에서 다시 열어 주세요.'
        ? saveError.message : '저장하지 못했어요. 입력한 내용과 사진은 이 화면에 남아 있어요.');
      setBusy(false);
    } finally {
      lock.current = false;
    }
  }

  return (
    <>
      <TopBack onPress={goBack} label={reviewing ? (savedRecord ? '수정으로' : '작성으로') : '뒤로'} />
      <FormScrollView key={reviewing ? 'review' : 'edit'}>
        <PageHeading title={reviewing ? '기록 검토' : savedRecord ? '점검 기록 수정' : issueId ? '조치 기록 추가' : '새 기록'} />
        {reviewing ? (
          <View style={styles.panel}>
            <Text style={styles.label}>{facility.space} · {facility.name}</Text>
            <Text style={styles.title}>{recordTypes[draft.type]}</Text>
            <Text style={styles.muted}>{draft.date}</Text>
            {!!draft.note.trim() && <Text style={styles.body}>{draft.note.trim()}</Text>}
            {!!draft.unchecked.length && <Text style={styles.muted}>미확인 · {draft.unchecked.join(', ')}</Text>}
          </View>
        ) : (
          <>
            {savedRecord ? (
              <View style={styles.panel}>
                <Text style={styles.label}>{facility.space} · {facility.name}</Text>
                <Text style={styles.title}>{recordTypes[draft.type]}</Text>
              </View>
            ) : <View style={styles.panel}>
              <Text style={styles.title}>공간과 시설</Text>
              <View style={styles.wrap}>
                {(issueId ? [draft.facilityId] : facilityIds).map((id) => (
                  <Chip key={id} title={catalog[id].space + ' · ' + catalog[id].name}
                    selected={id === draft.facilityId}
                    onPress={() => {
                      if (!issueId && id !== draft.facilityId) {
                        if (draft.photos.length || draft.unchecked.length || draft.note.trim()) {
                          Alert.alert('시설을 바꿀까요?', '다른 시설을 선택하면 현재 사진, 메모, 미확인 표시가 지워져요.', [
                            { text: '취소', style: 'cancel' },
                            { text: '시설 변경', onPress: () => update({ facilityId: id, unchecked: [], photos: [], note: '' }) },
                          ]);
                        } else update({ facilityId: id });
                      }
                    }} />
                ))}
              </View>
              {!issueId && (
                <>
                  <Text style={styles.title}>기록 유형</Text>
                  <View style={styles.wrap}>
                    {standardTypes.map((type) => <Chip key={type} title={recordTypes[type]}
                      selected={type === draft.type} onPress={() => update({ type })} />)}
                  </View>
                </>
              )}
            </View>}
            <View style={styles.panel}>
              <Text style={styles.title}>촬영 안내</Text>
              <Text style={styles.muted}>접근하기 어렵거나 사진으로 확인하지 못한 부위는 미확인으로 표시하세요.</Text>
              {facility.guide.map(([part, guide]) => (
                <View key={part} style={styles.guide}>
                  <Text style={styles.label}>{part}</Text>
                  <Text style={styles.muted}>{guide}</Text>
                  <View style={styles.wrap}>
                    <Chip title="미확인" selected={draft.unchecked.includes(part)} onPress={() => {
                      update({ unchecked: draft.unchecked.includes(part)
                        ? draft.unchecked.filter((name) => name !== part) : [...draft.unchecked, part] });
                    }} />
                  </View>
                </View>
              ))}
            </View>
            <View style={styles.panel}>
              <Text style={styles.title}>날짜와 메모</Text>
              <Text style={styles.label}>점검 날짜</Text>
              <Field accessibilityLabel="점검 날짜" value={draft.date}
                placeholder="YYYY-MM-DD" autoCapitalize="none"
                maxLength={10} onChangeText={(date) => update({ date: date.trim() })} />
              <Text style={styles.label}>시설 상태 메모</Text>
              <Field accessibilityLabel="시설 상태 메모" value={draft.note}
                placeholder="예: 배수관 아래에 물기가 보여요."
                multiline maxLength={1600} style={styles.multiline}
                onChangeText={(note) => update({ note })} />
            </View>
          </>
        )}
        <View style={styles.panel}>
          <Text style={styles.title}>사진 {draft.photos.length}장</Text>
          {!reviewing && (
            <View style={styles.wrap}>
              {Platform.OS !== 'web' && <Button title="카메라 촬영" secondary disabled={picking} onPress={() => void addPhoto('camera')} />}
              <Button title={Platform.OS === 'web' ? '사진 파일 추가' : '앨범에서 추가'} secondary disabled={picking} onPress={() => void addPhoto('library')} />
            </View>
          )}
          {draft.photos.map((photo, index) => (
            <View key={photo.uri + '-' + index} style={styles.guide}>
              {'savedName' in photo
                ? <SavedPhoto ownerId={ownerId} name={photo.savedName} description={'기록 사진 ' + (index + 1)} />
                : <Photo uri={photo.uri} description={'기록 사진 ' + (index + 1)} />}
              {!reviewing && <Button title={'사진 ' + (index + 1) + ' 제거'} secondary
                onPress={() => update({ photos: draft.photos.filter((_, i) => i !== index) })} />}
            </View>
          ))}
        </View>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <Button title={reviewing ? (busy ? '저장 중…' : savedRecord ? '수정 내용 저장' : '개인 기록 저장') : '기록 검토'}
          disabled={busy || picking} onPress={reviewing ? () => void save() : checkDraft} />
      </FormScrollView>
    </>
  );
}

function FacilityEditor({ ownerId, onBack, onSave }: {
  ownerId: string | null; onBack: () => void; onSave: (facility: CustomFacility) => void;
}) {
  const [space, setSpace] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const goBack = () => { if (!lock.current) onBack(); };

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);

  async function save() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    Keyboard.dismiss();
    try {
      onSave(await addFacility(ownerId, space, name));
    } catch (error) {
      setError(error instanceof Error ? error.message : '시설을 추가하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  return (
    <>
      <TopBack label="뒤로" onPress={goBack} />
      <FormScrollView>
        <PageHeading title="시설 추가" large />
        <View style={styles.panel}>
          <Text style={styles.label}>공간 이름</Text>
          <Field accessibilityLabel="공간 이름" placeholder="예: 주방" value={space}
            onChangeText={setSpace} maxLength={40} editable={!busy} />
          <Text style={styles.label}>시설 이름</Text>
          <Field accessibilityLabel="시설 이름" placeholder="예: 싱크대" value={name}
            onChangeText={setName} maxLength={40} editable={!busy} />
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          <Button title={busy ? '저장 중…' : '시설 저장'} disabled={busy || !space.trim() || !name.trim()}
            onPress={() => void save()} />
        </View>
      </FormScrollView>
    </>
  );
}

function TopBack({ onPress, label }: { onPress: () => void; label: string }) {
  return (
    <View style={styles.topBar}>
      <Control onPress={onPress} style={styles.backButton}>
        <GlassBackground />
        <Icon name="back" size={17} />
        <Text style={styles.backText}>{label}</Text>
      </Control>
    </View>
  );
}

const tabs = [
  { name: 'home', label: '우리 집' },
  { name: 'archive', label: '시설 이력' },
  { name: 'management', label: '공동 관리' },
] as const;

function RootHeader({ onAccount, keyboardVisible }: { onAccount: () => void; keyboardVisible: boolean }) {
  return (
    <View style={styles.topBar}>
      <View style={styles.wordmark}>
        <View style={styles.brandMark}><View style={styles.brandDoor} /></View>
        <Text style={styles.brand}>
          {Platform.OS === 'web'
            ? createElement('span', { translate: 'no', className: 'notranslate' }, 'ROOMORY')
            : 'ROOMORY'}
        </Text>
      </View>
      {keyboardVisible ? (
        <Control onPress={Keyboard.dismiss} style={styles.backButton}>
          <Text style={styles.backText}>키보드 닫기</Text>
        </Control>
      ) : (
        <Control accessibilityLabel="계정" onPress={onAccount} style={styles.accountButton}>
          <GlassBackground />
          <Icon name="account" size={25} />
        </Control>
      )}
    </View>
  );
}

function TabBar({ selected, homeLabel, onTab, onHeight }: {
  selected: TabScreen['name']; homeLabel: string; onTab: (name: TabScreen['name']) => void; onHeight: (height: number) => void;
}) {
  return (
    <View pointerEvents="box-none" style={styles.tabPosition}>
      <View accessibilityRole="tablist" style={styles.tabBar} onLayout={(event) => onHeight(event.nativeEvent.layout.height)}>
        <GlassBackground />
        {tabs.map(({ name, label: defaultLabel }) => {
          const label = name === 'home' ? homeLabel : defaultLabel;
          return (
            <Control key={name} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: selected === name }}
              onPress={() => onTab(name)} style={[styles.tab, selected === name && styles.tabSelected]}>
              <Icon name={name} size={22} color={selected === name ? palette.green : palette.muted} />
              <Text style={[styles.tabLabel, selected === name && styles.tabLabelSelected]}>{label}</Text>
            </Control>
          );
        })}
      </View>
    </View>
  );
}

function RecordRow({ item, facility, onPress }: { item: Inspection; facility: Facility; onPress: () => void }) {
  return (
    <Control onPress={onPress} style={styles.recordRow}>
      <View style={[styles.recordDot, { backgroundColor: facility.tint }]} />
      <View style={styles.rowText}>
        <Text style={styles.label}>{facility.name} · {recordTypes[item.type]}</Text>
        <Text style={styles.muted}>{item.date} · 사진 {item.photoNames.length}장</Text>
      </View>
      <Icon name="next" size={14} color={palette.muted} />
    </Control>
  );
}

function CloudScreen({ account, diary, onDiary, onOpenPersonalArchive, onBack, backLabel, management = false, tabClearance, repairTarget }: {
  account: User | null; diary: Diary; onDiary: (diary: Diary) => void;
  onOpenPersonalArchive?: () => void;
  onBack: () => void; backLabel?: string; management?: boolean; tabClearance?: number; repairTarget?: RepairTarget;
}) {
  const { records, customFacilities } = diary;
  const client = cloud;
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'confirmation'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [signupRole, setSignupRole] = useState<AccountRole>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [guestCounts, setGuestCounts] = useState({ records: 0, facilities: 0 });
  const lock = useRef(false);
  const ownerId = account?.id;
  const signingUp = authMode === 'signup';
  const accountRole = getAccountRole(account);
  const emailAddress = email.trim();

  useEffect(() => {
    if (!ownerId || management) return;
    let live = true;
    void guestDiaryCounts(ownerId).then((counts) => {
      if (live) setGuestCounts(counts);
    }).catch(() => {
      if (live) setMessage('이 기기의 로그인 전 기록을 확인하지 못했어요.');
    });
    return () => { live = false; };
  }, [ownerId, management]);

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!lock.current) onBack();
      return true;
    });
    return () => listener.remove();
  }, [onBack]);

  async function run(operation: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await operation();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '작업을 완료하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  function changeAuthMode(nextMode: typeof authMode) {
    setAuthMode(nextMode);
    setPassword('');
    setConfirmPassword('');
    setSignupRole(undefined);
    setMessage('');
  }

  function submitCredentials() {
    if (!client) return;
    Keyboard.dismiss();
    void run(async () => {
      if (!signingUp) {
        const { error } = await client.auth.signInWithPassword({ email: emailAddress, password });
        if (error?.code === 'email_not_confirmed') {
          changeAuthMode('confirmation');
          return;
        }
        if (error?.code === 'invalid_credentials') throw new Error('이메일과 비밀번호를 확인해 주세요.');
        if (error) throw new Error('로그인하지 못했어요. 잠시 후 다시 시도해 주세요.');
        setPassword('');
        return;
      }

      if (!signupRole) throw new Error('임대인 또는 임차인을 선택해 주세요.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress)) throw new Error('이메일 주소를 확인해 주세요.');
      if (password.length < 8) throw new Error('비밀번호를 8자 이상 입력해 주세요.');
      if (password !== confirmPassword) throw new Error('비밀번호와 비밀번호 확인이 일치하지 않아요.');

      const { data, error } = await client.auth.signUp({
        email: emailAddress, password, options: { data: { roomory_role: signupRole } },
      });
      if (error?.code === 'weak_password') throw new Error('더 강한 비밀번호를 입력해 주세요.');
      if (error?.code === 'over_email_send_rate_limit' || error?.code === 'over_request_rate_limit') {
        throw new Error('요청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
      }
      if (error) throw new Error('가입을 완료하지 못했어요. 이미 계정이 있다면 로그인해 주세요.');
      changeAuthMode(data.session ? 'login' : 'confirmation');
    });
  }

  function submitSocialCredentials(provider: SocialProvider) {
    const chosenRole = signingUp ? signupRole : undefined;
    Keyboard.dismiss();
    void run(async () => {
      const user = await signInWithSocialProvider(provider);
      if (!user || !chosenRole || getAccountRole(user)) return;
      const prior = await loadManagement();
      if (prior.userId === user.id && !prior.accountRole && !previousManagementRoles(prior).length) {
        await saveAccountRole(user.id, chosenRole);
      }
    });
  }

  return (
    <>
      {backLabel && <TopBack label={backLabel} onPress={() => { if (!lock.current) onBack(); }} />}
      <FormScrollView tabClearance={tabClearance}>
        {(!management || !account) && <PageHeading title={management ? '공동 관리' : '계정'} large />}
        {(!management || !account) && <View style={styles.panel}>
          {!client ? (
            <Text style={styles.body}>Supabase 연결 설정이 필요해요. README의 DB 연결 단계를 확인해 주세요.</Text>
          ) : account ? (
            <>
              <Text style={styles.label}>{account.email ?? '룸모리 계정'}</Text>
              {accountRole && <Text style={styles.muted}>{accountRoleLabels[accountRole]} 계정</Text>}
              <View style={styles.guide}>
                <Text accessibilityRole="header" style={styles.title}>개인 기록 백업 및 복원</Text>
                <Text style={styles.body}>직접 추가한 시설 {customFacilities.filter((facility) => !facility.deleted).length}개와 점검 기록 {records.length}건, 첨부 사진을 백업할 수 있어요.</Text>
              </View>
              <Button title="기록과 사진 백업" disabled={busy}
                onPress={() => void run(async () => {
                  const counts = await uploadDiary(account.id);
                  const messages = [];
                  if (counts.facilityCount) messages.push('시설 ' + counts.facilityCount + '개를 백업했어요.');
                  if (counts.deletedFacilityCount) messages.push('시설 삭제 ' + counts.deletedFacilityCount + '개를 백업에 반영했어요.');
                  if (counts.recordCount || counts.photoCount) messages.push('기록 ' + counts.recordCount + '건과 사진 ' + counts.photoCount + '장을 백업했어요.');
                  if (counts.deletedCount) messages.push('기록 삭제 ' + counts.deletedCount + '건을 백업에 반영했어요.');
                  if (counts.skippedCount) messages.push('서버에 있는 최신 기록 또는 삭제 상태 ' + counts.skippedCount + '건을 유지했어요.');
                  setMessage(messages.join(' ') || '백업할 기록이 없어요.');
                })} />
              <Button title="백업에서 복원" secondary disabled={busy}
                onPress={() => void run(async () => {
                  const restored = await restoreDiary(account.id);
                  onDiary(restored.diary);
                  const messages = [];
                  if (restored.backupCount || restored.facilityCount) {
                    messages.push('백업한 시설 ' + restored.facilityCount + '개와 기록 ' + restored.backupCount + '건을 확인해 기기에 반영했어요.');
                  }
                  if (restored.deletedFacilityCount) messages.push('백업에 있는 시설 삭제도 반영했어요.');
                  setMessage(messages.join(' ') || '백업을 확인했어요. 복원할 기록이 없어요.');
                })} />
              {onOpenPersonalArchive && (records.length > 0 || customFacilities.some((facility) => !facility.deleted)) && (
                <Button title="개인 점검 기록 보기" secondary disabled={busy} onPress={onOpenPersonalArchive} />
              )}
              {(guestCounts.records > 0 || guestCounts.facilities > 0) && <Button title="로그인 전 시설·기록 옮기기" secondary disabled={busy}
                onPress={() => Alert.alert('이 계정으로 시설과 기록을 옮길까요?',
                  '시설 ' + guestCounts.facilities + '개와 기록 ' + guestCounts.records + '건을 ' + (account.email ?? '현재 계정') +
                  '(으)로 옮겨요. 옮기면 이 계정으로 로그인해 볼 수 있어요.', [
                    { text: '취소', style: 'cancel' },
                    { text: '옮기기', onPress: () => void run(async () => {
                      onDiary(await moveGuestDiary(account.id));
                      setGuestCounts({ records: 0, facilities: 0 });
                      setMessage('기기 시설과 기록을 이 계정으로 옮겼어요. 새 기기에서도 보려면 백업해 주세요.');
                    }) },
                  ])} />}
              <Button title="로그아웃" secondary disabled={busy} onPress={() => void run(async () => {
                const { error } = await client.auth.signOut({ scope: 'local' });
                if (error) throw new Error('로그아웃하지 못했어요. 다시 시도해 주세요.');
              })} />
            </>
          ) : authMode === 'confirmation' ? (
            <>
              <Text accessibilityRole="header" style={styles.title}>이메일 인증</Text>
              <Text style={styles.body}>가입에 사용한 주소는 {emailAddress}예요. 받은 메일의 인증 링크를 누른 뒤 이 앱에서 로그인해 주세요.</Text>
              <Button title="로그인으로 돌아가기" disabled={busy} onPress={() => changeAuthMode('login')} />
              <Button title={busy ? '요청 중…' : '인증 메일 다시 보내기'} secondary disabled={busy}
                onPress={() => void run(async () => {
                  const { error } = await client.auth.resend({ type: 'signup', email: emailAddress });
                  if (error) throw new Error('인증 메일을 다시 요청하지 못했어요. 잠시 후 다시 시도해 주세요.');
                  setMessage('인증 메일을 다시 요청했어요. 받은편지함과 스팸함을 확인해 주세요.');
                })} />
            </>
          ) : (
            <>
              <Text accessibilityRole="header" style={styles.title}>{signingUp ? '룸모리 회원가입' : '룸모리 계정 로그인'}</Text>
              {signingUp && <>
                <Text style={styles.label}>계정 유형</Text>
                <AccountRolePicker value={signupRole} disabled={busy} onSelect={setSignupRole} />
              </>}
              <Field accessibilityLabel="이메일" value={email} onChangeText={setEmail}
                placeholder="이메일" autoCapitalize="none" autoComplete="email"
                autoCorrect={false} keyboardType="email-address" editable={!busy} />
              <Field accessibilityLabel="비밀번호" value={password} onChangeText={setPassword}
                placeholder={signingUp ? '비밀번호 (8자 이상)' : '비밀번호'}
                autoComplete={signingUp ? 'new-password' : 'current-password'} secureTextEntry editable={!busy} />
              {signingUp && <Field accessibilityLabel="비밀번호 확인" value={confirmPassword}
                onChangeText={setConfirmPassword} placeholder="비밀번호 확인"
                autoComplete="new-password" secureTextEntry editable={!busy} />}
              <Button title={signingUp ? (busy ? '가입 요청 중…' : '회원가입') : (busy ? '로그인 중…' : '로그인')}
                disabled={busy || !emailAddress || !password || (signingUp && (!confirmPassword || !signupRole))} onPress={submitCredentials} />
              <Button title={signingUp ? '로그인으로 돌아가기' : '회원가입'} secondary disabled={busy}
                onPress={() => changeAuthMode(signingUp ? 'login' : 'signup')} />
              {Platform.OS !== 'web' && <SocialAuthButtons disabled={busy || (signingUp && !signupRole)} onSelect={submitSocialCredentials} />}
            </>
          )}
          {busy && <ActivityIndicator color={palette.green} />}
          {!!message && <Text accessibilityRole="alert" style={styles.body}>{message}</Text>}
        </View>}
        {management && account && <ManagementHub account={account} diary={diary} repairTarget={repairTarget} />}
      </FormScrollView>
    </>
  );
}


type ManagementResult = { message: string; failed: boolean };
type ManagementFeedback = (result: ManagementResult) => void;
type ManagementActions = {
  busy: boolean;
  run: (action?: () => Promise<void>, success?: string, feedback?: ManagementFeedback) => void;
};

function ManagementMessage({ result }: { result?: ManagementResult }) {
  if (!result?.message) return null;
  return <Text accessibilityRole={result.failed ? 'alert' : undefined} accessibilityLiveRegion="polite"
    style={result.failed ? styles.error : styles.body}>{result.message}</Text>;
}

function Segment({ title, selected, disabled, onPress }: {
  title: string; selected: boolean; disabled: boolean; onPress: () => void;
}) {
  return (
    <Control accessibilityRole="tab" accessibilityState={{ selected }} disabled={disabled} onPress={onPress}
      style={[styles.segment, selected && styles.segmentSelected]}>
      <Text style={[styles.segmentLabel, selected && styles.tabLabelSelected]}>{title}</Text>
    </Control>
  );
}

function activeRepair(repair: Repair) {
  return repair.status === 'received' || repair.status === 'in_progress';
}

function repairFacilityName({ facility_id, facility_label }: Pick<Repair, 'facility_id' | 'facility_label'>) {
  return isCustomFacilityId(facility_id) ? facility_label ?? '직접 추가한 시설' : facilities[facility_id].name;
}

function OwnerHomeRepairs({ ownerId, onOpen }: { ownerId: string; onOpen: (target: RepairTarget) => void }) {
  const [repairs, setRepairs] = useState<OwnerPendingRepair[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let live = true;
    let inFlight = false;
    async function load() {
      if (inFlight) return;
      inFlight = true;
      setLoading(true);
      try {
        const pending = await loadOwnerPendingRepairs(ownerId);
        if (live) {
          setRepairs(pending);
          setError('');
        }
      } catch (failure) {
        if (live) setError(failure instanceof Error ? failure.message : '수리 요청을 불러오지 못했어요.');
      } finally {
        inFlight = false;
        if (live) setLoading(false);
      }
    }
    void load();
    const connection = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, 30_000);
    return () => {
      live = false;
      connection.remove();
      clearInterval(timer);
    };
  }, [ownerId, refresh]);

  return (
    <View style={styles.homeSection}>
      <View style={styles.sectionHeadingRow}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>진행 중인 수리 요청</Text>
        <Control accessibilityLabel="수리 요청 새로고침" accessibilityState={{ disabled: loading }}
          disabled={loading} onPress={() => setRefresh((current) => current + 1)} style={styles.refreshButton}>
          {loading ? <ActivityIndicator color={palette.green} /> : <Icon name="refresh" size={20} />}
        </Control>
      </View>
      <View style={styles.panel}>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        {!loading && !error && !repairs.length && <Text style={styles.muted}>진행 중인 수리 요청이 없어요.</Text>}
        {repairs.map((repair) => (
          <Control key={repair.id} style={styles.recordRow} onPress={() => onOpen({
            buildingId: repair.unit.building.id, unitId: repair.unit_id, repairId: repair.id,
          })}>
            <View style={styles.rowText}>
              <Text style={styles.muted}>{repair.unit.building.name} · {repair.unit.label}</Text>
              <Text style={styles.label}>{repairFacilityName(repair)}</Text>
              <Text style={styles.muted} numberOfLines={2}>{repair.description}</Text>
            </View>
            <Text style={[styles.statusBadge, styles.pendingBadge]}>{repairStatuses[repair.status]}</Text>
            <Icon name="next" size={15} color={palette.muted} />
          </Control>
        ))}
      </View>
    </View>
  );
}

function ManagementHub({ account, diary, repairTarget }: { account: User; diary: Diary; repairTarget?: RepairTarget }) {
  const [legacyRole, setLegacyRole] = useState<AccountRole | undefined>(repairTarget ? 'owner' : undefined);
  const [choosingLegacyRole, setChoosingLegacyRole] = useState(false);
  const [roleChoice, setRoleChoice] = useState<AccountRole>();
  const [data, setData] = useState<ManagementData>();
  const [busy, setBusy] = useState(true);
  const [result, setResult] = useState<ManagementResult>();
  const lock = useRef(false);
  const assignedRole = data?.accountRole ?? getAccountRole(account);
  const priorRoles = data ? previousManagementRoles(data) : [];
  const canChooseLegacyRole = !assignedRole && priorRoles.length > 1;
  const role = assignedRole ?? (legacyRole && priorRoles.includes(legacyRole) ? legacyRole : priorRoles[0]);
  const choosingRole = !!data && (!role || (canChooseLegacyRole && choosingLegacyRole));

  useEffect(() => {
    let live = true;
    void loadManagement(repairTarget?.repairId).then((next) => {
      if (live) setData(next);
    }).catch((error: Error) => {
      if (live) setResult({ message: error.message, failed: true });
    }).finally(() => {
      if (live) setBusy(false);
    });
    return () => { live = false; };
  }, [repairTarget?.repairId]);

  const run: ManagementActions['run'] = (action, success = '', feedback = setResult) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setResult(undefined);
    feedback({ message: '', failed: false });
    void (async () => {
      let saved = false;
      try {
        if (action) {
          await action();
          saved = true;
        }
        setData(await loadManagement(repairTarget?.repairId));
        feedback({ message: success, failed: false });
      } catch (error) {
        const message = saved
          ? success + ' 최신 정보를 불러오려면 새로고침해 주세요.'
          : error instanceof Error ? error.message : '공동 관리 작업을 완료하지 못했어요.';
        feedback({ message, failed: !saved });
      } finally {
        setBusy(false);
        lock.current = false;
      }
    })();
  };

  function continueWithRole() {
    if (!roleChoice || busy) return;
    if (canChooseLegacyRole) {
      setLegacyRole(roleChoice);
      setChoosingLegacyRole(false);
      return;
    }
    run(() => saveAccountRole(account.id, roleChoice), '계정 유형을 저장했어요.');
  }

  return (
    <>
      <View style={styles.sectionHeadingRow}>
        <View style={styles.rowText}><PageHeading title={role && !choosingRole ? accountRoleLabels[role] + ' 관리' : '공동 관리'} large /></View>
        <Control accessibilityLabel="새로고침" disabled={busy} onPress={() => run()} style={styles.refreshButton}>
          <Icon name="refresh" size={20} />
        </Control>
      </View>
      {busy && <ActivityIndicator color={palette.green} />}
      <ManagementMessage result={result} />
      {choosingRole ? (
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.title}>{canChooseLegacyRole ? '관리 화면 선택' : '계정 유형 선택'}</Text>
          <AccountRolePicker value={roleChoice} disabled={busy} onSelect={setRoleChoice} />
          <Button title={canChooseLegacyRole ? '화면 열기' : '계속'} disabled={busy || !roleChoice} onPress={continueWithRole} />
          {canChooseLegacyRole && <Button title="취소" secondary disabled={busy} onPress={() => setChoosingLegacyRole(false)} />}
        </View>
      ) : data && role && (
        <>
          {canChooseLegacyRole && <Button title="관리 화면 선택" secondary disabled={busy} onPress={() => {
            setRoleChoice(role);
            setChoosingLegacyRole(true);
          }} />}
          {role === 'owner' ? <OwnerManagement data={data} busy={busy} run={run} repairTarget={repairTarget} />
            : <TenantManagement data={data} diary={diary} busy={busy} run={run} />}
        </>
      )}
    </>
  );
}

function NoticeList({ notices }: { notices: Notice[] }) {
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>건물 공지</Text>
      {!notices.length && <Text style={styles.muted}>등록된 공지가 없어요.</Text>}
      {notices.map((notice) => (
        <View key={notice.id} style={styles.guide}>
          <Text style={styles.label}>{notice.title}</Text>
          <Text style={styles.muted}>{new Date(notice.created_at).toLocaleDateString('ko-KR')}</Text>
          <Text style={styles.body}>{notice.body}</Text>
        </View>
      ))}
    </View>
  );
}

function OwnerManagement({ data, busy, run, repairTarget }: { data: ManagementData; repairTarget?: RepairTarget } & ManagementActions) {
  const [buildingName, setBuildingName] = useState('');
  const [buildingId, setBuildingId] = useState(repairTarget?.buildingId ?? '');
  const [addingBuilding, setAddingBuilding] = useState(false);
  const buildings = data.buildings.filter((building) => building.owner_id === data.userId);
  const building = buildings.find((item) => item.id === buildingId) ?? buildings[0];

  function closeRegistration() {
    Keyboard.dismiss();
    setBuildingName('');
    setAddingBuilding(false);
  }

  return (
    <>
      {building && <View style={styles.sectionHeadingRow}>
        <View style={styles.rowText}><PageHeading title={building.name} /></View>
        {!addingBuilding && <Button title="건물 추가" secondary disabled={busy} onPress={() => setAddingBuilding(true)} />}
      </View>}
      {(!building || addingBuilding) && <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.title}>{building ? '새 건물 등록' : '건물 등록'}</Text>
        <Field accessibilityLabel="건물 이름" placeholder="건물 이름" value={buildingName} onChangeText={setBuildingName} maxLength={80} editable={!busy} />
        <View style={styles.wrap}>
          <Button title="건물 등록" disabled={busy || !buildingName.trim()} onPress={() => run(async () => {
            Keyboard.dismiss();
            setBuildingId(await addBuilding(buildingName.trim()));
            closeRegistration();
          }, '건물을 등록했어요.')} />
          {building && <Button title="취소" secondary disabled={busy} onPress={closeRegistration} />}
        </View>
      </View>}
      {building && <>
        {buildings.length > 1 && <View style={styles.wrap}>
          {buildings.map((item) => <Chip key={item.id} title={item.name}
            selected={building.id === item.id} disabled={busy} onPress={() => setBuildingId(item.id)} />)}
        </View>}
        <OwnerBuilding key={building.id} buildingId={building.id} data={data} busy={busy} run={run}
          repairTarget={repairTarget?.buildingId === building.id ? repairTarget : undefined} />
      </>}
    </>
  );
}

function OwnerBuilding({ buildingId, data, busy, run, repairTarget }: {
  buildingId: string; data: ManagementData; repairTarget?: RepairTarget;
} & ManagementActions) {
  const [view, setView] = useState<'units' | 'notices'>('units');
  const [unitLabel, setUnitLabel] = useState('');
  const [unitId, setUnitId] = useState(repairTarget?.unitId ?? '');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [noticeResult, setNoticeResult] = useState<ManagementResult>();
  const units = data.units.filter((item) => item.building_id === buildingId);
  const unit = units.find((item) => item.id === unitId) ?? units[0];
  return (
    <>
      <View accessibilityRole="tablist" style={styles.segmentGroup}>
        <Segment title="호실 관리" selected={view === 'units'} disabled={busy} onPress={() => setView('units')} />
        <Segment title="건물 공지" selected={view === 'notices'} disabled={busy} onPress={() => setView('notices')} />
      </View>
      {view === 'notices' ? <>
        <View style={styles.panel}>
          <Text style={styles.title}>건물 전체 공지 작성</Text>
          <Text style={styles.muted}>이 건물에 연결된 임차인이 볼 수 있어요.</Text>
          <Field accessibilityLabel="공지 제목" placeholder="공지 제목" value={title} onChangeText={setTitle} maxLength={100} editable={!busy} />
          <Field accessibilityLabel="공지 내용" placeholder="예: 금요일 공용 수도 점검" value={body} onChangeText={setBody}
            multiline style={styles.multiline} maxLength={1600} editable={!busy} />
          <Button title="건물 공지 게시" disabled={busy || !title.trim() || !body.trim()} onPress={() => run(async () => {
            await publishNotice(buildingId, title.trim(), body.trim());
            setTitle('');
            setBody('');
          }, '건물 전체에 공지를 게시했어요.', setNoticeResult)} />
          <ManagementMessage result={noticeResult} />
        </View>
        <NoticeList notices={data.notices.filter((notice) => notice.building_id === buildingId)} />
      </> : <>
        {units.length > 1 && <View style={styles.wrap}>
          {units.map((item) => {
            const current = data.management.find((entry) => entry.unit_id === item.id);
            const pending = data.repairs.filter((repair) => repair.unit_id === item.id && activeRepair(repair)).length;
            return <Chip key={item.id} title={item.label + ' · ' + unitStatuses[current?.status ?? 'normal']
              + (pending ? ' · 수리 ' + pending + '건' : '')}
              selected={unit?.id === item.id} disabled={busy} onPress={() => setUnitId(item.id)} />;
          })}
        </View>}
        {unit && <OwnerUnit key={unit.id} unit={unit} data={data} busy={busy} run={run}
          repairId={repairTarget?.unitId === unit.id ? repairTarget.repairId : undefined} />}
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.title}>새 호실</Text>
          <Field accessibilityLabel="호실 이름" placeholder="예: 201호" value={unitLabel} onChangeText={setUnitLabel} maxLength={40} editable={!busy} />
          <Button title="호실 등록" secondary disabled={busy || !unitLabel.trim()} onPress={() => run(async () => {
            await addUnit(buildingId, unitLabel.trim());
            setUnitLabel('');
          }, '호실을 등록했어요.')} />
        </View>
      </>}
    </>
  );
}

function OwnerUnit({ unit, data, busy, run, repairId }: { unit: Unit; data: ManagementData; repairId?: string } & ManagementActions) {
  const entry = data.management.find((item) => item.unit_id === unit.id);
  const [status, setStatus] = useState<UnitStatus>(entry?.status ?? 'normal');
  const [note, setNote] = useState(entry?.note ?? '');
  const [result, setResult] = useState<ManagementResult>();
  const [code, setCode] = useState('');
  const [tenancyResult, setTenancyResult] = useState<ManagementResult>();
  const [repairResult, setRepairResult] = useState<ManagementResult>();
  const tenantId = unit.tenant_id;
  const repairs = data.repairs.filter((repair) => repair.unit_id === unit.id);
  const pending = repairs.filter(activeRepair).sort((first, second) =>
    Number(second.id === repairId) - Number(first.id === repairId));
  const completed = repairs.filter((repair) => !activeRepair(repair));
  useEffect(() => {
    setStatus(entry?.status ?? 'normal');
    setNote(entry?.note ?? '');
  }, [entry?.status, entry?.note]);
  useEffect(() => {
    if (tenantId) setCode('');
  }, [tenantId]);
  return [
    <View key="unit-summary" style={styles.unitSummary}>
      <View style={styles.unitSummaryIcon}><Icon name="management" size={24} /></View>
      <View style={styles.rowText}>
        <Text accessibilityRole="header" style={styles.unitName}>{unit.label}</Text>
        <Text style={styles.muted}>{unit.tenant_id ? '임차인 연결됨' : '연결된 임차인 없음'}</Text>
      </View>
      <Text style={styles.statusBadge}>{unitStatuses[entry?.status ?? 'normal']}</Text>
    </View>,
    pending.length > 0 && <PageHeading key="pending-heading" title={'진행 중인 수리 ' + pending.length + '건'} />,
    ...pending.map((repair) => (
      <RepairCard key={repair.id} repair={repair} owner busy={busy} run={run} transitionFeedback={setRepairResult} />
    )),
    <ManagementMessage key="repair-result" result={repairResult} />,
    <View key="unit-form" style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>호실 관리 정보</Text>
      {!unit.tenant_id && <Button title="임차인 초대 코드 만들기" secondary disabled={busy} onPress={() => run(async () => {
        setCode(await createInvite(unit.id));
      }, '초대 코드를 만들었어요.')} />}
      {!unit.tenant_id && !!code && <>
        <Text selectable style={styles.label}>{code}</Text>
        <Text style={styles.muted}>7일 동안 한 번 사용할 수 있어요.</Text>
        <Button title={Platform.OS === 'web' ? '초대 코드 복사' : '초대 코드 공유'} secondary onPress={() => {
          if (Platform.OS === 'web') {
            if (navigator.clipboard) {
              void navigator.clipboard.writeText(code).catch(() => Alert.alert('위 코드를 선택해서 복사해 주세요.'));
            } else {
              Alert.alert('위 코드를 선택해서 복사해 주세요.');
            }
            return;
          }
          void Share.share({ message: 'ROOMORY ' + unit.label + ' 호실 초대 코드\n' + code }).catch(() => {
            Alert.alert('초대 코드를 공유하지 못했어요.', '위 코드를 복사해 전달해 주세요.');
          });
        }} />
      </>}
      {tenantId && <Button title="퇴실 처리" secondary disabled={busy}
        onPress={() => Alert.alert(unit.label + ' 퇴실을 처리할까요?',
          '현재 임차인의 호실 연결과 기존 초대 코드를 종료해요. 수리 이력은 보관되며 새 임차인에게는 보이지 않아요.', [
            { text: '취소', style: 'cancel' },
            { text: '퇴실 처리', style: 'destructive', onPress: () => run(async () => {
              await endTenancy(unit.id, tenantId);
              setCode('');
            }, '퇴실을 처리했어요. 같은 호실에 새 임차인을 초대할 수 있어요.', setTenancyResult) },
          ])} />}
      <ManagementMessage result={tenancyResult} />
      <Text style={styles.label}>관리 상태</Text>
      <View style={styles.wrap}>
        {(Object.keys(unitStatuses) as UnitStatus[]).map((value) => <Chip key={value} title={unitStatuses[value]}
          selected={status === value} disabled={busy} onPress={() => setStatus(value)} />)}
      </View>
      <Field accessibilityLabel="임대인용 특이사항" placeholder="호실 특이사항 (임대인만 열람)"
        value={note} onChangeText={setNote} multiline style={styles.multiline} maxLength={1600} editable={!busy} />
      <Button title="호실 관리 정보 저장" disabled={busy} onPress={() => run(
        () => saveUnit(unit.id, status, note.trim()), '호실 관리 정보를 저장했어요.', setResult,
      )} />
      <ManagementMessage result={result} />
    </View>,
    <RepairHistoryGroup key="completed" title="완료된 수리 요청" repairs={completed} />,
  ];
}

function TenantManagement({ data, diary, busy, run }: { data: ManagementData; diary: Diary } & ManagementActions) {
  const [view, setView] = useState<'repairs' | 'notices'>('repairs');
  const [invite, setInvite] = useState('');
  const [inviteResult, setInviteResult] = useState<ManagementResult>();
  const [repairResult, setRepairResult] = useState<{ unitId: string; result: ManagementResult }>();
  const [unitId, setUnitId] = useState('');
  const units = data.units.filter((unit) => unit.tenant_id === data.userId);
  const unit = units.find((item) => item.id === unitId) ?? units[0];
  const building = data.buildings.find((item) => item.id === unit?.building_id);
  const repairs = data.repairs.filter((repair) => repair.unit_id === unit?.id && repair.tenant_id === data.userId);
  const current = repairs.filter(activeRepair);
  const completed = [...repairs.filter((repair) => repair.status === 'done'), ...repairs.filter((repair) => repair.status === 'confirmed')];
  const connectedUnits = new Set(units.map(({ id }) => id));
  const past = data.repairs.filter((repair) => repair.tenant_id === data.userId && !connectedUnits.has(repair.unit_id));
  const showRepairs = view === 'repairs';
  return (
    <>
      {units.length > 1 && <View style={styles.wrap}>
        {units.map((item) => <Chip key={item.id}
          title={(data.buildings.find((candidate) => candidate.id === item.building_id)?.name ?? '') + ' ' + item.label}
          selected={unit?.id === item.id} disabled={busy} onPress={() => setUnitId(item.id)} />)}
      </View>}
      {unit && <View style={styles.unitSummary}>
        <View style={styles.unitSummaryIcon}><Icon name="home" size={24} /></View>
        <View style={styles.rowText}>
          <Text style={styles.muted}>{building ? building.name + ' · 내 호실' : '내 호실'}</Text>
          <Text accessibilityRole="header" style={styles.unitName}>{unit.label}</Text>
        </View>
        <Text style={styles.statusBadge}>연결됨</Text>
      </View>}
      <View style={styles.segmentGroup}>
        <Segment title="수리 요청" selected={showRepairs} disabled={false} onPress={() => setView('repairs')} />
        <Segment title="건물 공지" selected={!showRepairs} disabled={false} onPress={() => {
          Keyboard.dismiss();
          setView('notices');
        }} />
      </View>
      <View style={[styles.sectionStack, !showRepairs && styles.hidden]} accessibilityElementsHidden={!showRepairs}
        importantForAccessibility={showRepairs ? 'auto' : 'no-hide-descendants'}>
        {current.length > 0 && <PageHeading title="나의 수리 요청" />}
        {current.map((repair) => <RepairCard key={repair.id} repair={repair} busy={busy} run={run} />)}
        {unit && (
          <>
            <ManagementMessage result={repairResult?.unitId === unit.id ? repairResult.result : undefined} />
            <RepairHistoryGroup key={unit.id} title="완료된 수리 요청" repairs={completed} busy={busy} run={run}
              transitionFeedback={(result) => setRepairResult({ unitId: unit.id, result })} />
          </>
        )}
        {unit && <RepairForm key={unit.id} unit={unit} diary={diary} busy={busy} run={run} />}
        <RepairHistoryGroup title="이전 호실 수리 이력" repairs={past} />
      </View>
      {!showRepairs && (building
        ? <NoticeList notices={data.notices.filter((notice) => notice.building_id === building.id)} />
        : <View style={styles.panel}><Text style={styles.muted}>호실을 연결하면 건물 공지를 볼 수 있어요.</Text></View>)}
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.title}>{unit ? '다른 호실 연결' : '내 호실 연결'}</Text>
        {!unit && <Text style={styles.muted}>임대인에게 받은 초대 코드를 입력해 주세요.</Text>}
        <Field accessibilityLabel="호실 초대 코드" placeholder="호실 초대 코드 또는 초대 메시지" value={invite}
          onChangeText={(value) => { setInvite(value); setInviteResult(undefined); }}
          multiline style={styles.inviteInput} autoCapitalize="none" autoCorrect={false} editable={!busy} />
        <Button title="호실 연결" secondary disabled={busy} onPress={() => {
          Keyboard.dismiss();
          setInviteResult(undefined);
          run(async () => {
            setUnitId(await acceptInvite(invite));
            setInvite('');
          }, '호실에 연결했어요.', setInviteResult);
        }} />
        <ManagementMessage result={inviteResult} />
      </View>
    </>
  );
}

function RepairForm({ unit, diary, busy, run }: { unit: Unit; diary: Diary } & ManagementActions) {
  const [facilityId, setFacilityId] = useState<FacilityId>('basin');
  const [description, setDescription] = useState('');
  const [recordId, setRecordId] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [pickedPhotos, setPickedPhotos] = useState<Awaited<ReturnType<typeof pickPhotos>>>([]);
  const [picking, setPicking] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [result, setResult] = useState<ManagementResult>();
  const pickerLock = useRef(false);
  const retry = useRef<{ key: string; id: string } | undefined>(undefined);
  const customFacilities = diary.customFacilities.filter((facility) => !facility.deleted);
  const custom = customFacilities.find((facility) => facility.id === facilityId);
  const facilityLabel = custom ? custom.space + ' · ' + custom.name : undefined;
  const facilityAvailable = !isCustomFacilityId(facilityId) || !!custom;
  const available = facilityAvailable ? timeline(diary.records, facilityId).filter((item) => item.photoNames.length) : [];
  const record = available.find((item) => item.id === recordId);
  const selectedPhotos = photos.filter((name) => record?.photoNames.includes(name));
  const totalPhotos = selectedPhotos.length + pickedPhotos.length;
  const photoLimit = 12;
  const disabled = busy || picking;

  async function addPhoto(source: 'camera' | 'library') {
    if (busy || pickerLock.current || totalPhotos >= photoLimit) return;
    pickerLock.current = true;
    Keyboard.dismiss();
    setPicking(true);
    setPhotoError('');
    try {
      const remaining = photoLimit - totalPhotos;
      const additions = await pickPhotos(source, remaining);
      setPickedPhotos((current) => [...current, ...additions.slice(0, remaining)]);
      if (additions.length > remaining) setPhotoError('사진은 최대 12장까지 첨부할 수 있어요.');
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : '사진을 가져오지 못했어요. 다시 시도해 주세요.');
    } finally {
      pickerLock.current = false;
      setPicking(false);
    }
  }

  function selectFacility(id: FacilityId) {
    if (id === facilityId) return;
    setFacilityId(id);
    setRecordId('');
    setPhotos([]);
  }

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>새 수리 요청</Text>
      <View style={styles.wrap}>
        {builtInFacilityIds.map((id) => <Chip key={id} title={facilities[id].name} selected={facilityId === id}
          disabled={disabled} onPress={() => selectFacility(id)} />)}
        {customFacilities.map(({ id, name, space }) => <Chip key={id} title={space + ' · ' + name}
          selected={facilityId === id} disabled={disabled} onPress={() => selectFacility(id)} />)}
      </View>
      {!facilityAvailable && <Text style={styles.muted}>선택한 시설이 삭제됐어요. 다른 시설을 선택해 주세요.</Text>}
      <Field accessibilityLabel="수리 요청 내용" placeholder="어떤 문제가 있나요?" value={description} onChangeText={setDescription}
        multiline style={styles.multiline} maxLength={1600} editable={!disabled} />
      <Text style={styles.label}>사진 첨부</Text>
      <View style={styles.wrap}>
        {Platform.OS !== 'web' && <Button title="카메라로 찍기" secondary disabled={disabled || totalPhotos >= photoLimit}
          onPress={() => void addPhoto('camera')} />}
        <Button title={Platform.OS === 'web' ? '사진 파일 추가' : '앨범에서 추가'} secondary disabled={disabled || totalPhotos >= photoLimit}
          onPress={() => void addPhoto('library')} />
      </View>
      {pickedPhotos.map((photo, index) => (
        <View key={index + ':' + photo.uri} style={styles.photoOption}>
          <Image accessible accessibilityLabel={'첨부 사진 ' + (index + 1)}
            source={{ uri: photo.uri }} style={styles.thumbnail} />
          <Button title={'첨부 사진 ' + (index + 1) + ' 제거'} secondary disabled={disabled} onPress={() => {
            setPickedPhotos((current) => current.filter((_, position) => position !== index));
            setPhotoError('');
          }} />
        </View>
      ))}
      {!!photoError && <Text accessibilityRole="alert" style={styles.error}>{photoError}</Text>}
      {!!available.length && <>
        <Text style={styles.label}>첨부할 점검 사진 선택</Text>
        <View style={styles.wrap}>
          {available.map((item) => <Chip key={item.id} title={item.date + ' · ' + recordTypes[item.type]}
            selected={recordId === item.id} disabled={disabled} onPress={() => {
              if (recordId !== item.id) { setRecordId(item.id); setPhotos([]); }
            }} />)}
        </View>
        {record?.photoNames.map((name, index) => (
          <View key={name} style={styles.photoOption}>
            <SavedPhoto ownerId={unit.tenant_id} name={name} description={'점검 사진 ' + (index + 1)} thumbnail />
            <Chip title={'사진 ' + (index + 1) + (photos.includes(name) ? ' 공유 선택됨' : ' 공유')}
              selected={photos.includes(name)} disabled={disabled || (!photos.includes(name) && totalPhotos >= photoLimit)}
              onPress={() => setPhotos(selectedPhotos.includes(name)
                ? selectedPhotos.filter((photo) => photo !== name) : [...selectedPhotos, name])} />
          </View>
        ))}
      </>}
      <Text style={styles.muted}>첨부 {totalPhotos} / {photoLimit}장 · 선택한 사진만 임대인에게 공유돼요.</Text>
      <Button title="임대인에게 수리 요청 보내기" disabled={disabled || !facilityAvailable || !description.trim()} onPress={() => {
        if (pickerLock.current) return;
        run(async () => {
          const details = description.trim();
          const key = JSON.stringify([unit.id, facilityId, facilityLabel, details, selectedPhotos, pickedPhotos]);
          if (retry.current?.key !== key) retry.current = { key, id: requestId() };
          await sendRepair({ id: retry.current.id, unit, facilityId, facilityLabel, description: details,
            photoNames: selectedPhotos, pickedPhotos });
          retry.current = undefined;
          setDescription('');
          setRecordId('');
          setPhotos([]);
          setPickedPhotos([]);
          setPhotoError('');
        }, '임대인에게 수리 요청을 보냈어요.', setResult);
      }} />
      <ManagementMessage result={result} />
    </View>
  );
}

function parseVisit(value: string) {
  const input = value.trim();
  if (!input) return null;
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(input)) throw new Error('방문 일정을 YYYY-MM-DD HH:mm 형식으로 입력해 주세요.');
  const parsed = new Date(input.replace(' ', 'T') + ':00');
  if (Number.isNaN(parsed.getTime()) || localVisit(parsed.toISOString()) !== input) {
    throw new Error('존재하는 날짜와 시간으로 입력해 주세요.');
  }
  return parsed.toISOString();
}

function localVisit(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function RepairCard({ repair, owner = false, readOnly = false, busy = false, run, transitionFeedback }: {
  repair: Repair; owner?: boolean; readOnly?: boolean; transitionFeedback?: ManagementFeedback;
} & Partial<ManagementActions>) {
  const [visit, setVisit] = useState(localVisit(repair.visit_at));
  const [note, setNote] = useState(repair.action_note);
  const [result, setResult] = useState<ManagementResult>();
  const [shownPhoto, setShownPhoto] = useState<string>();
  const [photoError, setPhotoError] = useState('');
  const [loadingPhoto, setLoadingPhoto] = useState(false);
  useEffect(() => {
    setVisit(localVisit(repair.visit_at));
    setNote(repair.action_note);
  }, [repair.visit_at, repair.action_note]);
  const ownerAction = owner && !readOnly && activeRepair(repair) && run;

  function reportTransition(next: ManagementResult) {
    setResult(next.failed || !transitionFeedback ? next : undefined);
    transitionFeedback?.(next.failed ? { message: '', failed: false } : next);
  }

  return (
    <View style={styles.panel}>
      <View style={styles.repairTitleRow}>
        <Text accessibilityRole="header" style={[styles.title, styles.rowText]}>{repairFacilityName(repair)} 수리</Text>
        <Text style={[styles.statusBadge, activeRepair(repair) && styles.pendingBadge]}>{repairStatuses[repair.status]}</Text>
      </View>
      <Text style={styles.muted}>{new Date(repair.created_at).toLocaleDateString('ko-KR')}</Text>
      <Text style={styles.body}>{repair.description}</Text>
      {!ownerAction && !!repair.visit_at && <Text style={styles.label}>방문 일정 {localVisit(repair.visit_at)}</Text>}
      {!ownerAction && !!repair.action_note && <Text style={styles.body}>조치 내용 · {repair.action_note}</Text>}
      {!!repair.photos.length && <View style={styles.wrap}>
        {repair.photos.map((path, index) => <Button key={path} title={'공유 사진 ' + (index + 1)} secondary disabled={loadingPhoto}
          onPress={() => {
            setPhotoError('');
            setLoadingPhoto(true);
            void viewRepairPhoto(path).then(setShownPhoto)
              .catch((error: Error) => setPhotoError(error.message)).finally(() => setLoadingPhoto(false));
          }} />)}
      </View>}
      {!!photoError && <Text accessibilityRole="alert" style={styles.error}>{photoError}</Text>}
      {shownPhoto && <Photo key={shownPhoto} uri={shownPhoto} description="수리 요청 공유 사진" />}
      {ownerAction && <>
        <Field accessibilityLabel="수리 방문 일정" placeholder="방문 일정 YYYY-MM-DD HH:mm" value={visit} onChangeText={setVisit}
          autoCapitalize="none" maxLength={16} editable={!busy} />
        <Field accessibilityLabel="수리 조치 내용" placeholder="조치 내용" value={note} onChangeText={setNote}
          multiline style={styles.multiline} maxLength={1600} editable={!busy} />
        <View style={styles.wrap}>
          <Button title="처리 중으로 저장" secondary disabled={busy} onPress={() => ownerAction(
            () => changeRepair(repair.id, 'in_progress', parseVisit(visit), note.trim()), '수리 계획을 저장했어요.', setResult,
          )} />
          <Button title="조치 완료" disabled={busy || !note.trim()} onPress={() => ownerAction(
            () => changeRepair(repair.id, 'done', parseVisit(visit), note.trim()), '조치 완료로 등록했어요.', reportTransition,
          )} />
        </View>
      </>}
      {!owner && !readOnly && run && repair.status === 'done' && <View style={styles.wrap}>
        <Button title="수리 결과 확인" disabled={busy} onPress={() => run(
          () => changeRepair(repair.id, 'confirmed'), '수리 결과를 확인했어요.', reportTransition,
        )} />
        <Button title="미해결 · 다시 요청" secondary disabled={busy} onPress={() => run(
          () => changeRepair(repair.id, 'received'), '다시 접수했어요.', reportTransition,
        )} />
      </View>}
      <ManagementMessage result={result} />
    </View>
  );
}

function RepairHistoryGroup({ title, repairs, busy = false, run, transitionFeedback }: {
  title: string; repairs: Repair[]; transitionFeedback?: ManagementFeedback;
} & Partial<ManagementActions>) {
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState(0);
  if (!repairs.length) return null;

  const pageSize = 3;
  const totalPages = Math.ceil(repairs.length / pageSize);
  const currentPage = Math.min(page, totalPages - 1);
  const first = currentPage * pageSize;
  const waiting = run ? repairs.filter((repair) => repair.status === 'done').length : 0;

  return (
    <View style={styles.sectionStack}>
      <Control accessibilityLabel={title + ' ' + repairs.length + '건' + (waiting ? ', 확인 대기 ' + waiting + '건' : '')}
        accessibilityState={{ expanded, disabled: busy }} disabled={busy} style={[styles.panel, styles.historyToggle]}
        onPress={() => {
          setExpanded(!expanded);
          setPage(0);
        }}>
        <View style={styles.rowText}>
          <Text style={styles.title}>{title} {repairs.length}건</Text>
          {waiting > 0 && <Text style={styles.muted}>확인 대기 {waiting}건</Text>}
        </View>
        <Icon name={expanded ? 'collapse' : 'expand'} size={18} />
      </Control>
      {expanded && (
        <>
          {totalPages > 1 && (
            <View style={styles.sectionHeadingRow}>
              <Button title="이전" secondary disabled={busy || currentPage === 0} onPress={() => setPage(currentPage - 1)} />
              <Text style={styles.muted} accessibilityLiveRegion="polite">{currentPage + 1} / {totalPages} 페이지</Text>
              <Button title="다음" secondary disabled={busy || currentPage >= totalPages - 1} onPress={() => setPage(currentPage + 1)} />
            </View>
          )}
          {repairs.slice(first, first + pageSize).map((repair) => (
            <RepairCard key={repair.id} repair={repair} readOnly={!run} busy={busy} run={run}
              transitionFeedback={transitionFeedback} />
          ))}
        </>
      )}
    </View>
  );
}

function UnitRepairHistory({ unitId }: { unitId: string }) {
  const [request, setRequest] = useState<{ after?: RepairHistoryCursor }>({});
  const [repairs, setRepairs] = useState<Repair[]>([]);
  const [next, setNext] = useState<RepairHistoryCursor>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setBusy(true);
    setError('');
    void loadUnitRepairHistory(unitId, request.after).then((page) => {
      if (!live) return;
      setRepairs((current) => request.after ? [...current, ...page.repairs] : page.repairs);
      setNext(page.next);
    }).catch((failure: Error) => {
      if (live) setError(failure.message);
    }).finally(() => {
      if (live) setBusy(false);
    });
    return () => { live = false; };
  }, [unitId, request]);

  return (
    <>
      {repairs.map((repair) => <RepairCard key={repair.id} repair={repair} readOnly />)}
      {busy && <ActivityIndicator accessibilityLabel="수리 이력 불러오는 중" color={palette.green} />}
      {error ? (
        <View style={styles.panel}>
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          <Button title="다시 시도" secondary disabled={busy} onPress={() => setRequest({ ...request })} />
        </View>
      ) : next ? (
        <Button title="수리 이력 더보기" secondary disabled={busy} onPress={() => setRequest({ after: next })} />
      ) : !busy && !repairs.length ? (
        <View style={styles.panel}><Text style={styles.muted}>이 호실에 등록된 수리 이력이 없어요.</Text></View>
      ) : null}
    </>
  );
}

function FacilityArchive({ account, personal, children }: {
  account: User | null; personal: boolean; children: ReactNode;
}) {
  const role = getAccountRole(account);
  const ownerId = personal || role === 'tenant' ? undefined : account?.id;
  const [directory, setDirectory] = useState<OwnerHistoryDirectory>();
  const [buildingId, setBuildingId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(!!ownerId);
  const [error, setError] = useState('');
  const showUnits = !!ownerId && (role === 'owner' || !!directory?.length);
  const building = directory?.find((item) => item.id === buildingId) ?? directory?.[0];
  const unit = building?.units.find((item) => item.id === unitId) ?? building?.units[0];

  useEffect(() => {
    if (!ownerId) return;
    let live = true;
    setLoading(true);
    setError('');
    void loadOwnerHistoryDirectory(ownerId).then((buildings) => {
      if (live) setDirectory(buildings);
    }).catch((failure: Error) => {
      if (live) setError(failure.message);
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => { live = false; };
  }, [ownerId, revision]);

  return (
    <>
      <PageHeading title="시설 이력" large />
      {showUnits ? (
        <>
          <View style={styles.sectionHeadingRow}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>호실 선택</Text>
            <Button title="새로고침" secondary disabled={loading} onPress={() => setRevision((current) => current + 1)} />
          </View>
          {loading ? <ActivityIndicator accessibilityLabel="호실 목록 불러오는 중" color={palette.green} /> : error ? (
            <View style={styles.panel}><Text accessibilityRole="alert" style={styles.error}>{error}</Text></View>
          ) : building ? (
            <>
              <View style={styles.panel}>
                <Text style={styles.label}>건물</Text>
                <View style={styles.wrap}>
                  {directory?.map((item) => <Chip key={item.id} title={item.name} selected={item.id === building.id}
                    onPress={() => { setBuildingId(item.id); setUnitId(''); }} />)}
                </View>
                <Text style={styles.label}>호실</Text>
                {building.units.length ? (
                  <View style={styles.wrap}>
                    {building.units.map((item) => <Chip key={item.id} title={item.label} selected={item.id === unit?.id}
                      onPress={() => setUnitId(item.id)} />)}
                  </View>
                ) : <Text style={styles.muted}>이 건물에 등록된 호실이 없어요.</Text>}
              </View>
              {unit && (
                <>
                  <View style={styles.unitSummary}>
                    <View style={styles.unitSummaryIcon}><Icon name="home" size={24} /></View>
                    <View style={styles.rowText}>
                      <Text style={styles.muted}>{building.name}</Text>
                      <Text accessibilityRole="header" style={styles.unitName}>{unit.label} 수리 이력</Text>
                    </View>
                    <Text style={styles.statusBadge}>{unit.tenant_id ? '임차인 연결됨' : '연결된 임차인 없음'}</Text>
                  </View>
                  <UnitRepairHistory key={unit.id} unitId={unit.id} />
                </>
              )}
            </>
          ) : (
            <View style={styles.panel}><Text style={styles.muted}>공동 관리에서 건물과 호실을 등록해 주세요.</Text></View>
          )}
        </>
      ) : (
        <>
          {ownerId && !role && error && (
            <View style={styles.panel}>
              <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
              <Button title="다시 시도" secondary onPress={() => setRevision((current) => current + 1)} />
            </View>
          )}
          {ownerId && loading
            ? <ActivityIndicator accessibilityLabel="호실 목록 확인 중" color={palette.green} />
            : children}
        </>
      )}
    </>
  );
}

function Roomory() {
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [account, setAccount] = useState<User | null | undefined>(cloud ? undefined : null);
  const activeOwner = useRef<string | null | undefined>(cloud ? undefined : null);

  useEffect(() => {
    const client = cloud;
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      const user = session?.user ?? null;
      const ownerId = user?.id ?? null;
      if (activeOwner.current !== ownerId) {
        activeOwner.current = ownerId;
        setScreen((current) => current.name === 'editor' || current.name === 'detail' || current.name === 'facility'
          ? { name: 'home' } : current);
      }
      setAccount(user);
    });
    if (AppState.currentState === 'active') void client.auth.startAutoRefresh();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    });
    return () => {
      listener.remove();
      data.subscription.unsubscribe();
      void client.auth.stopAutoRefresh();
    };
  }, []);

  if (account === undefined) {
    return <View style={styles.center}><ActivityIndicator color={palette.green} /></View>;
  }
  const ownerId = account?.id ?? null;
  return <RoomorySession key={ownerId ?? 'guest'} account={account} screen={screen} setScreen={(next) => {
    if (activeOwner.current === ownerId) setScreen(next);
  }} />;
}

function RoomorySession({ account, screen, setScreen }: {
  account: User | null; screen: Screen; setScreen: (screen: Screen) => void;
}) {
  const ownerId = account?.id ?? null;
  const role = getAccountRole(account);
  const [legacyOwner, setLegacyOwner] = useState(false);
  const isOwner = role === 'owner' || (!role && legacyOwner);
  const homeLabel = isOwner ? '건물 관리' : '우리 집';
  const [diary, setDiary] = useState<Diary>({ records: [], customFacilities: [] });
  const { records, customFacilities } = diary;
  const catalog = facilityCatalog(customFacilities);
  const activeCustomFacilities = customFacilities.filter((entry) => !entry.deleted);
  const facilityIds = [...builtInFacilityIds, ...activeCustomFacilities.map((entry) => entry.id)];
  const facilitiesWithRecords = new Set(records.map((record) => record.facilityId));
  const historyFacilityIds = [...facilityIds, ...customFacilities.filter((entry) =>
    entry.deleted && facilitiesWithRecords.has(entry.id)).map((entry) => entry.id)];
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [tabHeight, setTabHeight] = useState(70);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [showAllHomeFacilities, setShowAllHomeFacilities] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteLock = useRef(false);

  async function loadRecords() {
    setLoadState('loading');
    try {
      setDiary(await loadDiary(ownerId));
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }

  useEffect(() => { void loadRecords(); }, []);

  const needsOwnerLookup = !role && !!ownerId && screen.name === 'home';
  useEffect(() => {
    if (!needsOwnerLookup || !ownerId) return;
    let live = true;
    void loadOwnerHistoryDirectory(ownerId).then((buildings) => {
      if (live) setLegacyOwner(buildings.length > 0);
    }).catch(() => {});
    return () => { live = false; };
  }, [ownerId, needsOwnerLookup]);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => {
      setKeyboardVisible(true);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  useEffect(() => {
    if (screen.name === 'home' || screen.name === 'editor' || screen.name === 'facility' || screen.name === 'cloud' || screen.name === 'management') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (deleteLock.current) return true;
      setScreen(screen.name === 'detail'
        ? { name: 'archive', facilityId: screen.facilityId } : { name: 'home' });
      return true;
    });
    return () => subscription.remove();
  }, [screen]);

  function openRecord(record: Inspection) {
    setScreen({ name: 'detail', id: record.id, facilityId: record.facilityId });
  }

  function confirmDelete(record: Inspection) {
    if (deleteLock.current) return;
    const message = [
      '이 점검 기록과 첨부 사진이 시설 이력에서 삭제돼요.',
      records.some((item) => item.issueId === record.id) && '연결된 조치 기록은 시설 이력에서 계속 볼 수 있어요.',
      ownerId && '다른 기기의 백업에도 반영하려면 계정에서 백업을 실행해 주세요.',
    ].filter(Boolean).join(' ');
    Alert.alert('점검 기록을 삭제할까요?', message, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => {
        if (deleteLock.current) return;
        deleteLock.current = true;
        setDeleting(true);
        void deleteDiary(ownerId, record).then((next) => {
          setDiary((current) => ({ ...current, records: next }));
          setScreen({ name: 'archive', facilityId: record.facilityId });
        }).catch(() => {
          Alert.alert('기록을 삭제하지 못했어요.', '시설 이력에서 기록을 다시 열어 주세요.');
        }).finally(() => {
          deleteLock.current = false;
          setDeleting(false);
        });
      } },
    ]);
  }

  function confirmFacilityDelete(facility: CustomFacility) {
    if (deleteLock.current) return;
    Alert.alert('시설을 삭제할까요?', facility.space + ' · ' + facility.name + ' 시설을 목록에서 삭제해요.', [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => {
        if (deleteLock.current) return;
        deleteLock.current = true;
        setDeleting(true);
        void deleteFacility(ownerId, facility.id).then((deleted) => {
          setDiary((current) => ({ ...current, customFacilities: current.customFacilities.map((entry) =>
            entry.id === deleted.id ? deleted : entry) }));
          setScreen({ name: 'archive', personalArchive: true });
        }).catch((error) => {
          Alert.alert('시설을 삭제하지 못했어요.', error instanceof Error ? error.message : '잠시 후 다시 시도해 주세요.');
        }).finally(() => {
          deleteLock.current = false;
          setDeleting(false);
        });
      } },
    ]);
  }

  if (loadState !== 'ready') {
    return (
      <View style={styles.center}>
        {loadState === 'loading' ? <ActivityIndicator color={palette.green} />
          : <>
            <Text style={styles.title}>기록을 불러오지 못했어요.</Text>
            <Button title="다시 불러오기" secondary onPress={() => void loadRecords()} />
          </>}
      </View>
    );
  }

  if (screen.name === 'cloud') {
    return <CloudScreen account={account} diary={diary} onDiary={setDiary}
      onOpenPersonalArchive={isOwner ? () => setScreen({ name: 'archive', personalArchive: true }) : undefined}
      backLabel={screen.from.name === 'home' ? homeLabel : tabs.find((tab) => tab.name === screen.from.name)?.label}
      onBack={() => setScreen(screen.from)} />;
  }

  if (screen.name === 'facility') {
    return <FacilityEditor ownerId={ownerId} onBack={() => setScreen(screen.from)} onSave={(facility) => {
      setDiary((current) => ({ ...current, customFacilities: [...current.customFacilities, facility] }));
      setScreen({ name: 'archive', facilityId: facility.id });
    }} />;
  }

  if (screen.name === 'editor') {
    const issueId = screen.issueId;
    const savedRecord = screen.recordId ? records.find((record) => record.id === screen.recordId) : undefined;
    const returnRecordId = screen.recordId ?? issueId;
    return <RecordEditor initialFacility={screen.facilityId} issueId={issueId} savedRecord={savedRecord} ownerId={ownerId} records={records}
      catalog={catalog} facilityIds={facilityIds}
      onCancel={() => setScreen(returnRecordId
        ? { name: 'detail', id: returnRecordId, facilityId: screen.facilityId }
        : screen.from ?? { name: 'archive', facilityId: screen.facilityId })}
      onSave={(record) => {
        setDiary((current) => ({ ...current, records: savedRecord
          ? current.records.map((item) => item.id === record.id ? record : item) : [...current.records, record] }));
        openRecord(record);
      }} />;
  }

  if (screen.name === 'detail') {
    const record = records.find((item) => item.id === screen.id);
    const facility = catalog[screen.facilityId];
    const related = record?.type === 'issue'
      ? timeline(records, screen.facilityId).filter((item) => item.issueId === record.id)
      : records.filter((item) => item.id === record?.issueId);
    return (
      <>
        <TopBack label="시설 이력" onPress={() => {
          if (!deleteLock.current) setScreen({ name: 'archive', facilityId: screen.facilityId });
        }} />
        <ScrollView contentContainerStyle={styles.content}>
          {record ? (
            <>
              <PageHeading title={recordTypes[record.type]}>
                <Text style={styles.muted}>{facility.space} · {facility.name} · {record.date}</Text>
              </PageHeading>
              <View style={styles.panel}>
                <Text style={styles.title}>상태 메모</Text>
                <Text style={styles.body}>{record.note || '등록한 메모가 없어요.'}</Text>
                {!!record.unchecked.length &&
                  <Text style={styles.muted}>미확인 · {record.unchecked.join(', ')}</Text>}
              </View>
              <View style={styles.panel}>
                <Text style={styles.title}>사진 {record.photoNames.length}장</Text>
                {record.photoNames.map((name, index) => (
                  <SavedPhoto key={name} ownerId={ownerId} name={name} description={'기록 사진 ' + (index + 1)} />
                ))}
              </View>
              {(record.type === 'issue' || record.issueId) && (
                <View style={styles.panel}>
                  <Text style={styles.title}>{record.type === 'issue' ? '연결된 조치' : '연결된 하자'}</Text>
                  {related.map((item) => <RecordRow key={item.id} item={item} facility={catalog[item.facilityId]} onPress={() => {
                    if (!deleteLock.current) openRecord(item);
                  }} />)}
                  {record.issueId && !related.length && <Text style={styles.muted}>연결된 하자 기록을 볼 수 없어요.</Text>}
                  {record.type === 'issue' && facilityIds.includes(record.facilityId) && (
                    <Button title="조치 기록 추가" secondary disabled={deleting}
                      onPress={() => setScreen({ name: 'editor', facilityId: record.facilityId, issueId: record.id })} />
                  )}
                </View>
              )}
              <View style={styles.wrap}>
                <Button title="기록 수정" secondary disabled={deleting}
                  onPress={() => setScreen({ name: 'editor', recordId: record.id, facilityId: record.facilityId })} />
                <Control accessibilityState={{ disabled: deleting }} disabled={deleting}
                  style={[styles.button, styles.deleteButton]} onPress={() => confirmDelete(record)}>
                  <Text style={[styles.buttonText, styles.deleteLabel]}>{deleting ? '삭제 중…' : '기록 삭제'}</Text>
                </Control>
              </View>
            </>
          ) : <PageHeading title="기록을 찾을 수 없어요." />}
        </ScrollView>
      </>
    );
  }

  const personalArchive = screen.name === 'archive' && !!(screen.personalArchive || screen.facilityId);
  const currentFacility = screen.name === 'archive' && screen.facilityId && historyFacilityIds.includes(screen.facilityId)
    ? screen.facilityId : undefined;
  const selectedCustomFacility = activeCustomFacilities.find((entry) => entry.id === currentFacility);
  const tabClearance = keyboardVisible ? 0 : tabHeight + 28;
  const rows = screen.name === 'management' ? [] : timeline(records, currentFacility);
  const homeFacilityLimit = 2;
  const homeFacilityIds = showAllHomeFacilities ? facilityIds : facilityIds.slice(0, homeFacilityLimit);
  return (
    <View style={styles.tabScreen}>
      <RootHeader keyboardVisible={keyboardVisible} onAccount={() => setScreen({ name: 'cloud', from: screen })} />
      {screen.name === 'management' ? (
        <CloudScreen account={account} diary={diary} onDiary={setDiary} management
          tabClearance={tabClearance} repairTarget={screen.repairTarget} onBack={() => setScreen({ name: 'home' })} />
      ) : <ScrollView key={personalArchive ? 'personalArchive' : screen.name}
        contentContainerStyle={[styles.content, { paddingBottom: tabClearance }]}>
        {screen.name === 'home' ? (
          <>
            <PageHeading title={homeLabel} large />
            {isOwner && ownerId ? (
              <OwnerHomeRepairs ownerId={ownerId} onOpen={(repairTarget) => setScreen({ name: 'management', repairTarget })} />
            ) : (
              <>
                <Control darkSurface style={styles.primaryAction}
                  onPress={() => setScreen({ name: 'editor', facilityId: 'basin', from: screen })}>
                  <View style={styles.actionIcon}><Icon name="add" size={24} color={palette.onDark} /></View>
                  <Text style={styles.primaryActionText}>새 점검 기록</Text>
                  <Icon name="next" size={17} color={palette.onDark} />
                </Control>
                <View style={styles.homeSection}>
                  <View style={styles.sectionHeadingRow}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>시설별 기록</Text>
                    <Button title="시설 추가" secondary onPress={() => setScreen({ name: 'facility', from: screen })} />
                  </View>
                  <View style={styles.tiles}>
                    {homeFacilityIds.map((id) => (
                      <Control key={id} onPress={() => setScreen({ name: 'archive', facilityId: id })}
                        style={[styles.tile, id === 'window' && styles.windowTile]}>
                        <View style={styles.tileHeader}>
                          <View style={styles.tileIcon}><Icon name={isCustomFacilityId(id) ? 'facility' : id} size={21} /></View>
                          <Icon name="next" size={14} color={palette.muted} />
                        </View>
                        <Text style={styles.muted}>{catalog[id].space}</Text>
                        <Text style={styles.tileTitle}>{catalog[id].name}</Text>
                        <Text style={styles.muted}>기록 {records.filter((record) => record.facilityId === id).length}건</Text>
                      </Control>
                    ))}
                  </View>
                  {facilityIds.length > homeFacilityLimit && (
                    <Control accessibilityLabel={showAllHomeFacilities ? '시설 접기' : '시설 더보기'}
                      accessibilityState={{ expanded: showAllHomeFacilities }} style={styles.moreFacilities}
                      onPress={() => setShowAllHomeFacilities((expanded) => !expanded)}>
                      <Text style={styles.backText}>{showAllHomeFacilities ? '접기' : '더보기'}</Text>
                      <Icon name={showAllHomeFacilities ? 'collapse' : 'expand'} size={15} />
                    </Control>
                  )}
                </View>
                <View style={styles.homeSection}>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>최근 기록</Text>
                  <View style={styles.panel}>
                    {rows.slice(0, 3).map((item) => <RecordRow key={item.id} item={item} facility={catalog[item.facilityId]} onPress={() => openRecord(item)} />)}
                    {!rows.length && <Text style={styles.muted}>아직 남긴 기록이 없어요.</Text>}
                  </View>
                </View>
              </>
            )}
          </>
        ) : (
          <FacilityArchive account={account} personal={personalArchive}>
            <View style={styles.wrap}>
              <Chip title="전체" selected={!currentFacility} onPress={() => setScreen({ name: 'archive', personalArchive: true })} />
              {historyFacilityIds.map((id) => (
                <Chip key={id} title={isCustomFacilityId(id) ? catalog[id].space + ' · ' + catalog[id].name : catalog[id].name} selected={currentFacility === id}
                  onPress={() => setScreen({ name: 'archive', facilityId: id })} />
              ))}
            </View>
            <View style={styles.panel}>
              {rows.map((item) => <RecordRow key={item.id} item={item} facility={catalog[item.facilityId]} onPress={() => openRecord(item)} />)}
              {!rows.length && <Text style={styles.body}>아직 남긴 기록이 없어요.</Text>}
            </View>
            {(!currentFacility || facilityIds.includes(currentFacility)) && <Button title="새 기록 작성" disabled={deleting}
              onPress={() => setScreen({ name: 'editor', facilityId: currentFacility ?? 'basin', from: screen })} />}
            {selectedCustomFacility && (
              <>
                <Control accessibilityState={{ disabled: deleting || !!rows.length }} disabled={deleting || !!rows.length}
                  style={[styles.button, styles.deleteButton]} onPress={() => confirmFacilityDelete(selectedCustomFacility)}>
                  <Text style={[styles.buttonText, styles.deleteLabel]}>{deleting ? '삭제 중…' : '시설 삭제'}</Text>
                </Control>
                {!!rows.length && <Text style={styles.muted}>점검 기록이 있는 시설은 삭제할 수 없어요.</Text>}
              </>
            )}
            <Button title="시설 추가" secondary onPress={() => setScreen({ name: 'facility', from: screen })} />
          </FacilityArchive>
        )}
      </ScrollView>}
      {!keyboardVisible && <TabBar selected={screen.name} homeLabel={homeLabel} onTab={(name) => {
        if (screen.name !== name || personalArchive) setScreen({ name });
      }} onHeight={setTabHeight} />}
    </View>
  );
}

export default function App() {
  const { width } = useWindowDimensions();
  const isWeb = Platform.OS === 'web';
  const centerPhone = isWeb && width >= 480;
  const [reduceTransparency, setReduceTransparency] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let live = true;
    const subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduceTransparency);
    void AccessibilityInfo.isReduceTransparencyEnabled().then((value) => {
      if (live) setReduceTransparency(value);
    });
    return () => { live = false; subscription.remove(); };
  }, []);
  const useGlass = Platform.OS === 'ios' && !reduceTransparency && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
  return (
    <UseGlass.Provider value={useGlass}>
      <SafeAreaProvider style={centerPhone && styles.webStage}>
        <SafeAreaView style={[styles.safe, isWeb && styles.webPhone, centerPhone && styles.webPhoneFramed]}>
          <StatusBar barStyle="dark-content" />
          <Roomory />
        </SafeAreaView>
      </SafeAreaProvider>
    </UseGlass.Provider>
  );
}

const webGlass = {
  backgroundColor: 'rgba(255, 255, 255, 0.82)',
  borderColor: 'rgba(255, 255, 255, 0.95)',
  boxShadow: '0 3px 16px rgba(25, 38, 32, 0.12)',
  backdropFilter: 'blur(18px) saturate(150%)',
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.canvas },
  webStage: { alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: '#E2E9E4' },
  webPhone: { width: '100%' },
  webPhoneFramed: {
    maxWidth: 430, maxHeight: 900, overflow: 'hidden', borderRadius: 28,
    boxShadow: '0 12px 48px rgba(25, 38, 32, 0.18)',
  },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 20, gap: 20, paddingBottom: 32 },
  sectionStack: { gap: 20 },
  hidden: { display: 'none' },
  tabScreen: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16 },
  topBar: { minHeight: 52, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wordmark: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: { width: 26, height: 26, borderRadius: 8, backgroundColor: palette.green, justifyContent: 'center', alignItems: 'center' },
  brandDoor: { width: 10, height: 13, borderRadius: 3, borderWidth: 1.5, borderColor: palette.onDark, borderBottomRightRadius: 1, borderBottomLeftRadius: 1 },
  brand: { fontSize: 14, fontWeight: '700', color: palette.ink, letterSpacing: 1.5 },
  backButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 5, borderRadius: 999 },
  backText: { fontSize: 16, color: palette.green, fontWeight: '600' },
  accountButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  glassBackground: { ...StyleSheet.absoluteFill, borderRadius: 999 },
  glassFallback: { backgroundColor: palette.paper, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.line },
  glassWeb: webGlass,
  tabPosition: { position: 'absolute', left: 0, right: 0, bottom: 6, alignItems: 'center', paddingHorizontal: 18 },
  tabBar: { flexDirection: 'row', width: '100%', maxWidth: 450, borderRadius: 999, padding: 5, gap: 4 },
  tab: { flex: 1, minHeight: 54, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, paddingVertical: 6, gap: 4, borderRadius: 999 },
  tabSelected: { backgroundColor: 'rgba(34, 75, 59, 0.10)' },
  tabLabel: { color: palette.muted, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  tabLabelSelected: { color: palette.green, fontWeight: '700' },
  primaryAction: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 17, paddingVertical: 16, gap: 13, borderRadius: 24, backgroundColor: palette.dark },
  actionIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#315745' },
  primaryActionText: { flex: 1, color: palette.paper, fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  homeSection: { gap: 11 },
  sectionTitle: { fontSize: 22, fontWeight: '700', letterSpacing: -0.4, color: palette.ink },
  heading: { gap: 6, paddingTop: 2 },
  headingText: { fontSize: 26, fontWeight: '700', letterSpacing: -0.6, color: palette.ink },
  largeHeading: { fontSize: 41, letterSpacing: -1.4 },
  title: { fontSize: 19, fontWeight: '600', letterSpacing: -0.3, color: palette.ink },
  body: { fontSize: 17, lineHeight: 25, color: palette.ink },
  label: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: palette.ink },
  muted: { fontSize: 14, lineHeight: 20, color: palette.muted },
  panel: { backgroundColor: palette.paper, borderRadius: 22, padding: 20, gap: 12 },
  sectionHeadingRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  moreFacilities: { minHeight: 44, flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: 6,
    paddingHorizontal: 18, borderRadius: 999 },
  historyToggle: { flexDirection: 'row', alignItems: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { padding: 15, flexBasis: '46%', flexGrow: 1, borderRadius: 22, gap: 3, backgroundColor: '#E3EDE4' },
  windowTile: { backgroundColor: '#E6EEF0' },
  tileHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  tileIcon: { width: 37, height: 37, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: palette.paper, marginBottom: 3 },
  tileTitle: { fontSize: 23, color: palette.ink, fontWeight: '600', letterSpacing: -0.4 },
  recordRow: { minHeight: 59, flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.line },
  rowText: { flex: 1 },
  recordDot: { width: 10, height: 10, borderRadius: 5 },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 8, borderRadius: 999, backgroundColor: palette.green, borderWidth: 1, borderColor: palette.green },
  buttonText: { color: palette.paper, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  secondary: { backgroundColor: 'transparent' },
  secondaryText: { color: palette.green },
  deleteButton: { backgroundColor: 'transparent', borderColor: palette.warning },
  deleteLabel: { color: palette.warning },
  socialButtons: { gap: 10 },
  socialButton: { flexDirection: 'row', gap: 10, minHeight: 48, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: '#747775', backgroundColor: '#FFFFFF' },
  kakaoButton: { borderColor: '#FEE500', backgroundColor: '#FEE500' },
  socialIcon: { width: 20, height: 20 },
  socialLabel: { color: '#1F1F1F', fontSize: 15, fontWeight: '500', flexShrink: 1, textAlign: 'center' },
  kakaoLabel: { color: 'rgba(0, 0, 0, 0.85)' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, borderRadius: 999, borderWidth: 2, borderColor: palette.line, backgroundColor: palette.paper, justifyContent: 'center', paddingHorizontal: 13 },
  chipActive: { borderColor: palette.focus, backgroundColor: palette.mint },
  chipText: { color: palette.ink, fontSize: 14, fontWeight: '500', textAlign: 'center' },
  chipTextActive: { color: palette.green, fontWeight: '700' },
  segmentGroup: { flexDirection: 'row', minHeight: 48, padding: 4, gap: 3, borderRadius: 16, backgroundColor: '#E4EAE5' },
  segment: { flex: 1, paddingHorizontal: 5, paddingVertical: 7, minHeight: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  segmentSelected: { backgroundColor: palette.paper },
  segmentLabel: { fontSize: 15, fontWeight: '600', textAlign: 'center', color: palette.muted },
  refreshButton: { width: 48, height: 48, borderRadius: 24, backgroundColor: palette.paper, alignItems: 'center', justifyContent: 'center' },
  unitSummary: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 13, padding: 16, borderRadius: 22, backgroundColor: palette.mint },
  unitSummaryIcon: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 23, backgroundColor: palette.paper },
  unitName: { fontSize: 25, color: palette.ink, fontWeight: '700', letterSpacing: -0.7 },
  statusBadge: { overflow: 'hidden', backgroundColor: palette.pearl, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, color: palette.green, fontSize: 13, fontWeight: '700' },
  pendingBadge: { backgroundColor: '#F2EBDB', color: '#684D1E' },
  repairTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  focusRing: { outlineWidth: 2, outlineColor: palette.focus, outlineStyle: 'solid', outlineOffset: 2 },
  focusRingOnDark: { outlineColor: palette.onDark },
  pressed: { transform: [{ scale: 0.95 }] },
  disabled: { opacity: 0.5 },
  input: { borderWidth: 1, borderColor: palette.line, backgroundColor: palette.pearl, color: palette.ink, borderRadius: 11, minHeight: 46, paddingHorizontal: 14, paddingVertical: 9, fontSize: 16 },
  inputFocused: { borderColor: palette.focus, outlineWidth: 2, outlineColor: palette.focus, outlineStyle: 'solid', outlineOffset: 1 },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  inviteInput: { height: 88, textAlignVertical: 'top' },
  guide: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line, paddingTop: 12, gap: 6 },
  photo: { width: '100%', height: 225, borderRadius: 11, backgroundColor: palette.canvas },
  photoFallback: { justifyContent: 'center', alignItems: 'center' },
  photoOption: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumbnail: { width: 55, height: 55, borderRadius: 8, backgroundColor: palette.canvas },
  error: { color: palette.warning, fontSize: 14, lineHeight: 21 },
});
