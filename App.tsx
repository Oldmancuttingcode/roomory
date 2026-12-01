import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ComponentRef, ReactNode } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Alert, AppState, BackHandler, Image, Keyboard, Platform, Pressable, ScrollView, Share, StatusBar,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import type { PressableProps, TextInputProps } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import type { SymbolViewProps } from 'expo-symbols';
import type { User } from '@supabase/supabase-js';
import {
  createDraft, facilities, recordTypes, standardTypes, timeline, validateDraft,
} from './src/records';
import type { Draft, DraftPhoto, FacilityId, Inspection } from './src/records';
import { guestDiaryCount, loadDiary, moveGuestDiary, photoFile, saveDiary } from './src/storage';
import { cloud, restoreDiary, uploadDiary } from './src/cloud';
import {
  acceptInvite, addBuilding, addUnit, changeRepair, createInvite, endTenancy, loadManagement, publishNotice,
  repairStatuses, requestId, saveUnit, sendRepair, unitStatuses, viewRepairPhoto,
} from './src/management';
import type { ManagementData, Notice, Repair, Unit, UnitStatus } from './src/management';

const palette = {
  canvas: '#F2F5F2', paper: '#FFFFFF', pearl: '#F8FAF8',
  ink: '#192620', muted: '#52615A', line: '#DCE4DE',
  green: '#224B3B', focus: '#397657', onDark: '#DEEFE1', mint: '#E1EEE2',
  dark: '#193E31', warning: '#A13127',
};

const facilityIds: FacilityId[] = ['basin', 'window'];

type TabScreen = { name: 'home' | 'archive' | 'management'; facilityId?: FacilityId };
type Screen = TabScreen
  | { name: 'cloud'; from: TabScreen }
  | { name: 'detail'; id: string; facilityId: FacilityId }
  | { name: 'editor'; facilityId: FacilityId; issueId?: string; from?: TabScreen };

const icons = {
  home: { ios: 'house', android: 'home' },
  archive: { ios: 'folder', android: 'folder_open' },
  management: { ios: 'building.2', android: 'apartment' },
  account: { ios: 'person.crop.circle', android: 'account_circle' },
  add: { ios: 'plus', android: 'add' },
  back: { ios: 'chevron.left', android: 'chevron_left' },
  next: { ios: 'chevron.right', android: 'chevron_right' },
  basin: { ios: 'drop', android: 'water_drop' },
  window: { ios: 'window.vertical.closed', android: 'window' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh' },
} satisfies Record<string, SymbolViewProps['name']>;

function Icon({ name, size = 21, color = palette.green }: {
  name: keyof typeof icons; size?: number; color?: string;
}) {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SymbolView name={icons[name]} size={size} tintColor={color} />
    </View>
  );
}

const UseGlass = createContext(false);

function GlassBackground() {
  const useGlass = useContext(UseGlass);
  return useGlass
    ? <GlassView pointerEvents="none" glassEffectStyle="regular" style={styles.glassBackground} />
    : <View pointerEvents="none" style={[styles.glassBackground, styles.glassFallback]} />;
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

function photosFromAssets(assets: ImagePicker.ImagePickerAsset[]): DraftPhoto[] {
  return assets.map((asset) => {
    const extension = asset.uri.split(/[?#]/)[0]?.match(/\.(jpg|jpeg|png|webp|heic|heif|gif|avif|bmp)$/i)?.[1];
    const mimeExtension = asset.mimeType?.match(/^image\/(jpeg|png|webp|heic|heif|gif|avif|bmp)$/i)?.[1];
    const nameExtension = asset.fileName?.match(/\.(jpg|jpeg|png|webp|heic|heif|gif|avif|bmp)$/i)?.[1];
    return { uri: asset.uri, extension: (extension ?? mimeExtension ?? nameExtension ?? 'jpg').toLowerCase() };
  });
}

function RecordEditor({
  initialFacility, issueId, ownerId, records, onCancel, onSave,
}: {
  initialFacility: FacilityId; issueId?: string; ownerId: string | null; records: Inspection[];
  onCancel: () => void; onSave: (record: Inspection) => void;
}) {
  const [draft, setDraft] = useState(() => createDraft(initialFacility, issueId));
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string>();
  const lock = useRef(false);
  const pickerLock = useRef(false);
  const facility = facilities[draft.facilityId];

  function update(patch: Partial<Draft>) {
    setError(undefined);
    setDraft((current) => ({ ...current, ...patch }));
  }

  const goBack = useCallback(() => {
    if (lock.current || pickerLock.current) return;
    if (reviewing) {
      setReviewing(false);
      return;
    }
    if (draft.photos.length || draft.note.trim() || draft.unchecked.length) {
      Alert.alert('작성을 취소할까요?', '작성 중인 기록은 저장되지 않아요.', [
        { text: '계속 작성', style: 'cancel' },
        { text: '작성 취소', style: 'destructive', onPress: onCancel },
      ]);
      return;
    }
    onCancel();
  }, [draft.note, draft.photos.length, draft.unchecked.length, onCancel, reviewing]);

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
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setError('설정에서 카메라 접근을 허용하거나 앨범의 사진을 추가해 주세요.');
          return;
        }
      }
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 1 });
      if (!result.canceled) {
        const additions = photosFromAssets(result.assets);
        setDraft((current) => ({ ...current, photos: [...current.photos, ...additions] }));
      }
    } catch {
      setError('사진을 가져오지 못했어요. 다시 시도해 주세요.');
    } finally {
      setPicking(false);
      pickerLock.current = false;
    }
  }

  function checkDraft() {
    if (lock.current || pickerLock.current) return;
    const problem = validateDraft(draft, records);
    setError(problem);
    if (!problem) setReviewing(true);
  }

  async function save() {
    if (lock.current || pickerLock.current) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const entry = await saveDiary(ownerId, draft);
      setBusy(false);
      onSave(entry);
    } catch {
      setError('저장하지 못했어요. 작성한 내용과 사진은 이 화면에 남아 있어요.');
      setBusy(false);
    } finally {
      lock.current = false;
    }
  }

  return (
    <>
      <TopBack onPress={goBack} label={reviewing ? '작성으로' : '뒤로'} />
      <FormScrollView key={reviewing ? 'review' : 'edit'}>
        <PageHeading title={reviewing ? '기록 검토' : issueId ? '조치 기록 추가' : '새 기록'} />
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
            <View style={styles.panel}>
              <Text style={styles.title}>공간과 시설</Text>
              <View style={styles.wrap}>
                {(issueId ? [draft.facilityId] : facilityIds).map((id) => (
                  <Chip key={id} title={facilities[id].space + ' · ' + facilities[id].name}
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
            </View>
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
              <Button title="카메라 촬영" secondary disabled={picking} onPress={() => void addPhoto('camera')} />
              <Button title="앨범에서 추가" secondary disabled={picking} onPress={() => void addPhoto('library')} />
            </View>
          )}
          {draft.photos.map((photo, index) => (
            <View key={photo.uri + '-' + index} style={styles.guide}>
              <Photo uri={photo.uri} description={'기록 사진 ' + (index + 1)} />
              {!reviewing && <Button title={'사진 ' + (index + 1) + ' 제거'} secondary
                onPress={() => update({ photos: draft.photos.filter((_, i) => i !== index) })} />}
            </View>
          ))}
        </View>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <Button title={reviewing ? (busy ? '저장 중…' : '개인 기록 저장') : '기록 검토'}
          disabled={busy || picking} onPress={reviewing ? () => void save() : checkDraft} />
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
        <Text style={styles.brand}>ROOMORY</Text>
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

function TabBar({ selected, onTab, onHeight }: {
  selected: TabScreen['name']; onTab: (name: TabScreen['name']) => void; onHeight: (height: number) => void;
}) {
  return (
    <View pointerEvents="box-none" style={styles.tabPosition}>
      <View accessibilityRole="tablist" style={styles.tabBar} onLayout={(event) => onHeight(event.nativeEvent.layout.height)}>
        <GlassBackground />
        {tabs.map(({ name, label }) => (
          <Control key={name} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: selected === name }}
            onPress={() => onTab(name)} style={[styles.tab, selected === name && styles.tabSelected]}>
            <Icon name={name} size={22} color={selected === name ? palette.green : palette.muted} />
            <Text style={[styles.tabLabel, selected === name && styles.tabLabelSelected]}>{label}</Text>
          </Control>
        ))}
      </View>
    </View>
  );
}

function RecordRow({ item, onPress }: { item: Inspection; onPress: () => void }) {
  return (
    <Control onPress={onPress} style={styles.recordRow}>
      <View style={[styles.recordDot, { backgroundColor: facilities[item.facilityId].tint }]} />
      <View style={styles.rowText}>
        <Text style={styles.label}>{facilities[item.facilityId].name} · {recordTypes[item.type]}</Text>
        <Text style={styles.muted}>{item.date} · 사진 {item.photoNames.length}장</Text>
      </View>
      <Icon name="next" size={14} color={palette.muted} />
    </Control>
  );
}

function CloudScreen({ account, records, onRecords, onBack, backLabel, management = false, tabClearance }: {
  account: User | null; onRecords: (records: Inspection[]) => void;
  records: Inspection[]; onBack: () => void; backLabel?: string; management?: boolean; tabClearance?: number;
}) {
  const client = cloud;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [guestCount, setGuestCount] = useState(0);
  const lock = useRef(false);
  const ownerId = account?.id;

  useEffect(() => {
    if (!ownerId || management) return;
    let live = true;
    void guestDiaryCount(ownerId).then((count) => {
      if (live) setGuestCount(count);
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

  return (
    <>
      {backLabel && <TopBack label={backLabel} onPress={() => { if (!lock.current) onBack(); }} />}
      <FormScrollView tabClearance={tabClearance}>
        <PageHeading title={management ? '공동 관리' : '계정'} large />
        {(!management || !account) && <View style={styles.panel}>
          {!client ? (
            <Text style={styles.body}>Supabase 연결 설정이 필요해요. README의 DB 연결 단계를 확인해 주세요.</Text>
          ) : account ? (
            <>
              <Text style={styles.label}>{account.email ?? '룸모리 계정'}</Text>
              <View style={styles.guide}>
                <Text accessibilityRole="header" style={styles.title}>개인 기록 백업 및 복원</Text>
                <Text style={styles.body}>이 계정에 저장된 기기 기록 {records.length}건과 사진을 백업할 수 있어요.</Text>
              </View>
              <Button title="기록과 사진 백업" disabled={busy || !records.length}
                onPress={() => void run(async () => {
                  const counts = await uploadDiary(account.id, records);
                  setMessage('기록 ' + counts.recordCount + '건과 사진 ' + counts.photoCount + '장을 백업했어요.');
                })} />
              <Button title="백업에서 복원" secondary disabled={busy}
                onPress={() => void run(async () => {
                  const restored = await restoreDiary(account.id);
                  onRecords(restored.records);
                  setMessage(restored.backupCount
                    ? '백업 기록 ' + restored.backupCount + '건과 첨부 사진을 확인해 시설 이력에 반영했어요.'
                    : '이 계정에 백업된 기록이 없어요.');
                })} />
              {guestCount > 0 && <Button title={'로그인 전 기록 옮기기 (' + guestCount + '건)'} secondary disabled={busy}
                onPress={() => Alert.alert('이 계정으로 기록을 옮길까요?',
                  '로그인 없이 저장한 이 기기의 기록과 사진을 ' + (account.email ?? '현재 계정') +
                  '(으)로 옮겨요. 옮기면 이 계정으로 로그인해 볼 수 있어요.', [
                    { text: '취소', style: 'cancel' },
                    { text: '옮기기', onPress: () => void run(async () => {
                      onRecords(await moveGuestDiary(account.id));
                      setGuestCount(0);
                      setMessage('기기 기록을 이 계정으로 옮겼어요. 새 기기에서도 보려면 백업해 주세요.');
                    }) },
                  ])} />}
              <Button title="로그아웃" secondary disabled={busy} onPress={() => void run(async () => {
                const { error } = await client.auth.signOut({ scope: 'local' });
                if (error) throw new Error('로그아웃하지 못했어요. 다시 시도해 주세요.');
              })} />
            </>
          ) : (
            <>
              <Text style={styles.title}>룸모리 계정 로그인</Text>
              <Field accessibilityLabel="이메일" value={email} onChangeText={setEmail}
                placeholder="이메일" autoCapitalize="none"
                autoCorrect={false} keyboardType="email-address" editable={!busy} />
              <Field accessibilityLabel="비밀번호" value={password} onChangeText={setPassword}
                placeholder="비밀번호" secureTextEntry editable={!busy} />
              <Button title={busy ? '로그인 중…' : '로그인'} disabled={busy || !email.trim() || !password}
                onPress={() => void run(async () => {
                  const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
                  if (error) throw new Error('로그인하지 못했어요. Supabase에서 만든 계정과 비밀번호를 확인해 주세요.');
                  setPassword('');
                })} />
            </>
          )}
          {busy && <ActivityIndicator color={palette.green} />}
          {!!message && <Text accessibilityRole="alert" style={styles.body}>{message}</Text>}
        </View>}
        {management && account && <ManagementHub records={records} />}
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

function ManagementHub({ records }: { records: Inspection[] }) {
  const [selectedRole, setRole] = useState<'tenant' | 'owner'>();
  const [data, setData] = useState<ManagementData>();
  const [busy, setBusy] = useState(true);
  const [result, setResult] = useState<ManagementResult>();
  const lock = useRef(false);
  const hasUnit = data?.units.some((item) => item.tenant_id === data.userId);
  const ownsBuilding = data?.buildings.some((item) => item.owner_id === data.userId);
  const role = selectedRole ?? (!hasUnit && ownsBuilding ? 'owner' : 'tenant');

  useEffect(() => {
    let live = true;
    void loadManagement().then((next) => {
      if (live) setData(next);
    }).catch((error: Error) => {
      if (live) setResult({ message: error.message, failed: true });
    }).finally(() => {
      if (live) setBusy(false);
    });
    return () => { live = false; };
  }, []);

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
        setData(await loadManagement());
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

  return (
    <>
      <View style={styles.managementToolbar}>
        <View accessibilityRole="tablist" style={[styles.segmentGroup, styles.toolbarSegments]}>
          <Segment title="임차인" selected={role === 'tenant'} disabled={busy} onPress={() => setRole('tenant')} />
          <Segment title="임대인" selected={role === 'owner'} disabled={busy} onPress={() => setRole('owner')} />
        </View>
        <Control accessibilityLabel="새로고침" disabled={busy} onPress={() => run()} style={styles.refreshButton}>
          <Icon name="refresh" size={20} />
        </Control>
      </View>
      {busy && <ActivityIndicator color={palette.green} />}
      <ManagementMessage result={result} />
      {data && (role === 'owner'
        ? <OwnerManagement data={data} busy={busy} run={run} />
        : <TenantManagement data={data} records={records} busy={busy} run={run} />)}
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

function OwnerManagement({ data, busy, run }: { data: ManagementData } & ManagementActions) {
  const [buildingName, setBuildingName] = useState('');
  const [buildingId, setBuildingId] = useState('');
  const buildings = data.buildings.filter((building) => building.owner_id === data.userId);
  const building = buildings.find((item) => item.id === buildingId) ?? buildings[0];
  return (
    <>
      {building && <>
        <PageHeading title={building.name} />
        {buildings.length > 1 && <View style={styles.wrap}>
          {buildings.map((item) => <Chip key={item.id} title={item.name}
            selected={building.id === item.id} disabled={busy} onPress={() => setBuildingId(item.id)} />)}
        </View>}
        <OwnerBuilding key={building.id} buildingId={building.id} data={data} busy={busy} run={run} />
      </>}
      <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.title}>새 건물</Text>
        <Field accessibilityLabel="건물 이름" placeholder="건물 이름" value={buildingName} onChangeText={setBuildingName} maxLength={80} editable={!busy} />
        <Button title="건물 등록" secondary disabled={busy || !buildingName.trim()} onPress={() => run(async () => {
          await addBuilding(buildingName.trim());
          setBuildingName('');
        }, '건물을 등록했어요.')} />
      </View>
    </>
  );
}

function OwnerBuilding({ buildingId, data, busy, run }: { buildingId: string; data: ManagementData } & ManagementActions) {
  const [view, setView] = useState<'units' | 'notices'>('units');
  const [unitLabel, setUnitLabel] = useState('');
  const [unitId, setUnitId] = useState('');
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
        {unit && <OwnerUnit key={unit.id} unit={unit} data={data} busy={busy} run={run} />}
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

function OwnerUnit({ unit, data, busy, run }: { unit: Unit; data: ManagementData } & ManagementActions) {
  const entry = data.management.find((item) => item.unit_id === unit.id);
  const [status, setStatus] = useState<UnitStatus>(entry?.status ?? 'normal');
  const [note, setNote] = useState(entry?.note ?? '');
  const [result, setResult] = useState<ManagementResult>();
  const [code, setCode] = useState('');
  const [tenancyResult, setTenancyResult] = useState<ManagementResult>();
  const tenantId = unit.tenant_id;
  const repairs = data.repairs.filter((repair) => repair.unit_id === unit.id);
  const pending = repairs.filter(activeRepair);
  useEffect(() => {
    setStatus(entry?.status ?? 'normal');
    setNote(entry?.note ?? '');
  }, [entry?.status, entry?.note]);
  useEffect(() => {
    if (tenantId) setCode('');
  }, [tenantId]);
  // Keep cards in one keyed list so status changes preserve their feedback and open photo.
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
    ...pending.map((repair) => <RepairCard key={repair.id} repair={repair} owner busy={busy} run={run} />),
    <View key="unit-form" style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>호실 관리 정보</Text>
      {!unit.tenant_id && <Button title="임차인 초대 코드 만들기" secondary disabled={busy} onPress={() => run(async () => {
        setCode(await createInvite(unit.id));
      }, '초대 코드를 만들었어요.')} />}
      {!unit.tenant_id && !!code && <>
        <Text selectable style={styles.label}>{code}</Text>
        <Text style={styles.muted}>7일 동안 한 번 사용할 수 있어요.</Text>
        <Button title="초대 코드 공유" secondary onPress={() => {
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
    repairs.length > pending.length && <PageHeading key="completed-heading" title="완료된 수리 요청" />,
    ...repairs.filter((repair) => !activeRepair(repair)).map((repair) => (
      <RepairCard key={repair.id} repair={repair} owner busy={busy} run={run} />
    )),
  ];
}

function TenantManagement({ data, records, busy, run }: { data: ManagementData; records: Inspection[] } & ManagementActions) {
  const [invite, setInvite] = useState('');
  const [inviteResult, setInviteResult] = useState<ManagementResult>();
  const [unitId, setUnitId] = useState('');
  const units = data.units.filter((unit) => unit.tenant_id === data.userId);
  const unit = units.find((item) => item.id === unitId) ?? units[0];
  const building = data.buildings.find((item) => item.id === unit?.building_id);
  const repairs = data.repairs.filter((repair) => repair.unit_id === unit?.id && repair.tenant_id === data.userId);
  const current = [...repairs.filter((repair) => repair.status === 'done'), ...repairs.filter(activeRepair)];
  const confirmed = repairs.filter((repair) => repair.status === 'confirmed');
  const connectedUnits = new Set(units.map(({ id }) => id));
  const past = data.repairs.filter((repair) => repair.tenant_id === data.userId && !connectedUnits.has(repair.unit_id));
  return [
    ...(unit && building ? [
      units.length > 1 && <View key="unit-picker" style={styles.wrap}>
        {units.map((item) => <Chip key={item.id}
          title={(data.buildings.find((candidate) => candidate.id === item.building_id)?.name ?? '') + ' ' + item.label}
          selected={unit?.id === item.id} disabled={busy} onPress={() => setUnitId(item.id)} />)}
      </View>,
      <View key="unit-summary" style={styles.unitSummary}>
        <View style={styles.unitSummaryIcon}><Icon name="home" size={24} /></View>
        <View style={styles.rowText}>
          <Text style={styles.muted}>{building.name} · 내 호실</Text>
          <Text accessibilityRole="header" style={styles.unitName}>{unit.label}</Text>
        </View>
        <Text style={styles.statusBadge}>연결됨</Text>
      </View>,
      current.length > 0 && <PageHeading key="requests-heading" title="나의 수리 요청" />,
      ...current.map((repair) => <RepairCard key={repair.id} repair={repair} busy={busy} run={run} />),
      <NoticeList key="notices" notices={data.notices.filter((notice) => notice.building_id === building.id)} />,
      <RepairForm key={'new-request-' + unit.id} unit={unit} records={records} busy={busy} run={run} />,
    ] : []),
    <View key="invite" style={styles.panel}>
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
    </View>,
    confirmed.length > 0 && <PageHeading key="confirmed-heading" title="확인한 수리 요청" />,
    ...confirmed.map((repair) => <RepairCard key={repair.id} repair={repair} busy={busy} run={run} />),
    past.length > 0 && <PageHeading key="past-heading" title="이전 호실 수리 이력" />,
    ...past.map((repair) => <RepairCard key={repair.id} repair={repair} readOnly busy={busy} run={run} />),
  ];
}

function RepairForm({ unit, records, busy, run }: { unit: Unit; records: Inspection[] } & ManagementActions) {
  const [facilityId, setFacilityId] = useState<FacilityId>('basin');
  const [description, setDescription] = useState('');
  const [recordId, setRecordId] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [result, setResult] = useState<ManagementResult>();
  const retry = useRef<{ key: string; id: string } | undefined>(undefined);
  const available = timeline(records, facilityId).filter((item) => item.photoNames.length);
  const record = available.find((item) => item.id === recordId);

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>새 수리 요청</Text>
      <View style={styles.wrap}>
        {facilityIds.map((id) => <Chip key={id} title={facilities[id].name} selected={facilityId === id} disabled={busy} onPress={() => {
          setFacilityId(id); setRecordId(''); setPhotos([]);
        }} />)}
      </View>
      <Field accessibilityLabel="수리 요청 내용" placeholder="어떤 문제가 있나요?" value={description} onChangeText={setDescription}
        multiline style={styles.multiline} maxLength={1600} editable={!busy} />
      {!!available.length && <>
        <Text style={styles.label}>첨부할 점검 사진 선택</Text>
        <View style={styles.wrap}>
          {available.map((item) => <Chip key={item.id} title={item.date + ' · ' + recordTypes[item.type]}
            selected={recordId === item.id} disabled={busy} onPress={() => {
              if (recordId !== item.id) { setRecordId(item.id); setPhotos([]); }
            }} />)}
        </View>
        {record?.photoNames.map((name, index) => (
          <View key={name} style={styles.photoOption}>
            <Image accessible accessibilityLabel={'점검 사진 ' + (index + 1)}
              source={{ uri: photoFile(unit.tenant_id, name).uri }} style={styles.thumbnail} />
            <Chip title={'사진 ' + (index + 1) + (photos.includes(name) ? ' 공유 선택됨' : ' 공유')}
              selected={photos.includes(name)} disabled={busy} onPress={() => setPhotos((current) => current.includes(name)
                ? current.filter((photo) => photo !== name) : current.length < 12 ? [...current, name] : current)} />
          </View>
        ))}
        <Text style={styles.muted}>선택한 사진 {photos.length}장만 임대인에게 공유돼요. 최대 12장까지 첨부할 수 있어요.</Text>
      </>}
      <Button title="임대인에게 수리 요청 보내기" disabled={busy || !description.trim()} onPress={() => run(async () => {
        const details = description.trim();
        const key = JSON.stringify([unit.id, facilityId, details, photos]);
        if (retry.current?.key !== key) retry.current = { key, id: requestId() };
        await sendRepair({ id: retry.current.id, unit, facilityId, description: details, photoNames: photos });
        retry.current = undefined;
        setDescription('');
        setRecordId('');
        setPhotos([]);
      }, '임대인에게 수리 요청을 보냈어요.', setResult)} />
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

function RepairCard({ repair, owner = false, readOnly = false, busy, run }: {
  repair: Repair; owner?: boolean; readOnly?: boolean;
} & ManagementActions) {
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
  const canAct = owner && activeRepair(repair);
  return (
    <View style={styles.panel}>
      <View style={styles.repairTitleRow}>
        <Text accessibilityRole="header" style={[styles.title, styles.rowText]}>{facilities[repair.facility_id].name} 수리</Text>
        <Text style={[styles.statusBadge, activeRepair(repair) && styles.pendingBadge]}>{repairStatuses[repair.status]}</Text>
      </View>
      <Text style={styles.muted}>{new Date(repair.created_at).toLocaleDateString('ko-KR')}</Text>
      <Text style={styles.body}>{repair.description}</Text>
      {!canAct && !!repair.visit_at && <Text style={styles.label}>방문 일정 {localVisit(repair.visit_at)}</Text>}
      {!canAct && !!repair.action_note && <Text style={styles.body}>조치 내용 · {repair.action_note}</Text>}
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
      {canAct && <>
        <Field accessibilityLabel="수리 방문 일정" placeholder="방문 일정 YYYY-MM-DD HH:mm" value={visit} onChangeText={setVisit}
          autoCapitalize="none" maxLength={16} editable={!busy} />
        <Field accessibilityLabel="수리 조치 내용" placeholder="조치 내용" value={note} onChangeText={setNote}
          multiline style={styles.multiline} maxLength={1600} editable={!busy} />
        <View style={styles.wrap}>
          <Button title="처리 중으로 저장" secondary disabled={busy} onPress={() => run(
            () => changeRepair(repair.id, 'in_progress', parseVisit(visit), note.trim()), '수리 계획을 저장했어요.', setResult,
          )} />
          <Button title="조치 완료" disabled={busy || !note.trim()} onPress={() => run(
            () => changeRepair(repair.id, 'done', parseVisit(visit), note.trim()), '조치 완료로 등록했어요.', setResult,
          )} />
        </View>
      </>}
      {!owner && !readOnly && repair.status === 'done' && <View style={styles.wrap}>
        <Button title="수리 결과 확인" disabled={busy} onPress={() => run(
          () => changeRepair(repair.id, 'confirmed'), '수리 결과를 확인했어요.', setResult,
        )} />
        <Button title="미해결 · 다시 요청" secondary disabled={busy} onPress={() => run(
          () => changeRepair(repair.id, 'received'), '다시 접수했어요.', setResult,
        )} />
      </View>}
      <ManagementMessage result={result} />
    </View>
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
        setScreen((current) => current.name === 'editor' || current.name === 'detail' ? { name: 'home' } : current);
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
  const [records, setRecords] = useState<Inspection[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [tabHeight, setTabHeight] = useState(70);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  async function loadRecords() {
    setLoadState('loading');
    try {
      setRecords(await loadDiary(ownerId));
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }

  useEffect(() => { void loadRecords(); }, []);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => {
      setKeyboardVisible(true);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  useEffect(() => {
    if (screen.name === 'home' || screen.name === 'editor' || screen.name === 'cloud' || screen.name === 'management') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setScreen(screen.name === 'detail'
        ? { name: 'archive', facilityId: screen.facilityId } : { name: 'home' });
      return true;
    });
    return () => subscription.remove();
  }, [screen]);

  function openRecord(record: Inspection) {
    setScreen({ name: 'detail', id: record.id, facilityId: record.facilityId });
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
    return <CloudScreen account={account} records={records} onRecords={setRecords}
      backLabel={tabs.find((tab) => tab.name === screen.from.name)?.label}
      onBack={() => setScreen(screen.from)} />;
  }

  if (screen.name === 'editor') {
    const issueId = screen.issueId;
    return <RecordEditor initialFacility={screen.facilityId} issueId={issueId} ownerId={ownerId} records={records}
      onCancel={() => setScreen(issueId
        ? { name: 'detail', id: issueId, facilityId: screen.facilityId }
        : screen.from ?? { name: 'archive', facilityId: screen.facilityId })}
      onSave={(record) => {
        setRecords((existing) => [...existing, record]);
        openRecord(record);
      }} />;
  }

  if (screen.name === 'detail') {
    const record = records.find((item) => item.id === screen.id);
    const facility = facilities[screen.facilityId];
    const related = record?.type === 'issue'
      ? timeline(records, screen.facilityId).filter((item) => item.issueId === record.id)
      : records.filter((item) => item.id === record?.issueId);
    return (
      <>
        <TopBack label="시설 이력" onPress={() => setScreen({ name: 'archive', facilityId: screen.facilityId })} />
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
                  <Photo key={name} uri={photoFile(ownerId, name).uri} description={'기록 사진 ' + (index + 1)} />
                ))}
              </View>
              {(record.type === 'issue' || related.length > 0) && (
                <View style={styles.panel}>
                  <Text style={styles.title}>{record.type === 'issue' ? '연결된 조치' : '연결된 하자'}</Text>
                  {related.map((item) => <RecordRow key={item.id} item={item} onPress={() => openRecord(item)} />)}
                  {record.type === 'issue' && (
                    <Button title="조치 기록 추가" secondary
                      onPress={() => setScreen({ name: 'editor', facilityId: record.facilityId, issueId: record.id })} />
                  )}
                </View>
              )}
            </>
          ) : <PageHeading title="기록을 찾을 수 없어요." />}
        </ScrollView>
      </>
    );
  }

  const currentFacility = screen.name === 'archive' ? screen.facilityId : undefined;
  const tabClearance = keyboardVisible ? 0 : tabHeight + 28;
  const rows = screen.name === 'management' ? [] : timeline(records, currentFacility);
  return (
    <View style={styles.tabScreen}>
      <RootHeader keyboardVisible={keyboardVisible} onAccount={() => setScreen({ name: 'cloud', from: screen })} />
      {screen.name === 'management' ? (
        <CloudScreen account={account} records={records} onRecords={setRecords} management
          tabClearance={tabClearance} onBack={() => setScreen({ name: 'home' })} />
      ) : <ScrollView key={screen.name} contentContainerStyle={[styles.content, { paddingBottom: tabClearance }]}>
        {screen.name === 'home' ? (
          <>
            <PageHeading title="우리 집" large />
            <Control darkSurface style={styles.primaryAction}
              onPress={() => setScreen({ name: 'editor', facilityId: 'basin', from: screen })}>
              <View style={styles.actionIcon}><Icon name="add" size={24} color={palette.onDark} /></View>
              <Text style={styles.primaryActionText}>새 점검 기록</Text>
              <Icon name="next" size={17} color={palette.onDark} />
            </Control>
            <View style={styles.homeSection}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>시설별 기록</Text>
              <View style={styles.tiles}>
                {facilityIds.map((id) => (
                  <Control key={id} onPress={() => setScreen({ name: 'archive', facilityId: id })}
                    style={[styles.tile, id === 'window' && styles.windowTile]}>
                    <View style={styles.tileHeader}>
                      <View style={styles.tileIcon}><Icon name={id} size={21} /></View>
                      <Icon name="next" size={14} color={palette.muted} />
                    </View>
                    <Text style={styles.muted}>{facilities[id].space}</Text>
                    <Text style={styles.tileTitle}>{facilities[id].name}</Text>
                    <Text style={styles.muted}>기록 {records.filter((record) => record.facilityId === id).length}건</Text>
                  </Control>
                ))}
              </View>
            </View>
            <View style={styles.homeSection}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>최근 기록</Text>
              <View style={styles.panel}>
                {rows.slice(0, 3).map((item) => <RecordRow key={item.id} item={item} onPress={() => openRecord(item)} />)}
                {!rows.length && <Text style={styles.muted}>아직 남긴 기록이 없어요.</Text>}
              </View>
            </View>
          </>
        ) : (
          <>
            <PageHeading title="시설 이력" large />
            <View style={styles.wrap}>
              <Chip title="전체" selected={!currentFacility} onPress={() => setScreen({ name: 'archive' })} />
              {facilityIds.map((id) => (
                <Chip key={id} title={facilities[id].name} selected={currentFacility === id}
                  onPress={() => setScreen({ name: 'archive', facilityId: id })} />
              ))}
            </View>
            <View style={styles.panel}>
              {rows.map((item) => <RecordRow key={item.id} item={item} onPress={() => openRecord(item)} />)}
              {!rows.length && <Text style={styles.body}>아직 남긴 기록이 없어요.</Text>}
            </View>
            <Button title="새 기록 작성" onPress={() => setScreen({ name: 'editor', facilityId: currentFacility ?? 'basin', from: screen })} />
          </>
        )}
      </ScrollView>}
      {!keyboardVisible && <TabBar selected={screen.name} onTab={(name) => {
        if (screen.name !== name) setScreen({ name });
        else if (screen.name === 'archive' && screen.facilityId) setScreen({ name: 'archive' });
      }} onHeight={setTabHeight} />}
    </View>
  );
}

export default function App() {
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
      <SafeAreaProvider>
        <SafeAreaView style={styles.safe}>
          <StatusBar barStyle="dark-content" />
          <Roomory />
        </SafeAreaView>
      </SafeAreaProvider>
    </UseGlass.Provider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.canvas },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 20, gap: 20, paddingBottom: 32 },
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
  tiles: { flexDirection: 'row', gap: 12 },
  tile: { padding: 15, flex: 1, borderRadius: 22, gap: 3, backgroundColor: '#E3EDE4' },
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
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, borderRadius: 999, borderWidth: 2, borderColor: palette.line, backgroundColor: palette.paper, justifyContent: 'center', paddingHorizontal: 13 },
  chipActive: { borderColor: palette.focus, backgroundColor: palette.mint },
  chipText: { color: palette.ink, fontSize: 14, fontWeight: '500', textAlign: 'center' },
  chipTextActive: { color: palette.green, fontWeight: '700' },
  managementToolbar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  segmentGroup: { flexDirection: 'row', minHeight: 48, padding: 4, gap: 3, borderRadius: 16, backgroundColor: '#E4EAE5' },
  toolbarSegments: { flex: 1 },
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
