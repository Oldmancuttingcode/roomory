# ROOMORY

세면대와 창틀의 입주·거주·퇴실 상태를 개인 기록으로 남기는 Expo 앱입니다. 사진은 기기의 앱 문서 디렉터리, 점검 기록과 사진 파일명은 AsyncStorage에 저장합니다.

## 실행

Node.js 22.13 이상이 설치된 PC에서 `roomory` 폴더를 열고 실행합니다.

```powershell
npm install
npx expo start --tunnel
```

아이폰 Expo Go와 PC Expo CLI는 같은 Expo 계정으로 로그인합니다. 기존 앱을 업데이트하는 경우, 같은 `roomory` 폴더와 같은 Expo 계정으로 열어 주세요. 이 버전의 로컬 기록 키는 이전 버전과 같습니다.

## Supabase DB 연결

1. [Supabase Dashboard](https://supabase.com/dashboard)에서 프로젝트를 하나 만듭니다.
2. 프로젝트의 **SQL Editor → New query**에 `supabase-setup.sql` 전체를 붙여넣고 **Run**을 누릅니다. `roomory_inspections` 테이블과 비공개 `roomory-inspection-photos` 버킷이 생성됩니다.
3. 프로젝트의 **Connect**에서 **Project URL**과 **Publishable key**를 복사합니다. 앱은 `sb_publishable_`로 시작하는 키를 사용합니다.
4. `roomory` 폴더에서 `Copy-Item .env.example .env`를 실행해 `.env`를 만들고 값을 채웁니다. 기존 `.env`가 있으면 두 줄만 추가하세요. 서비스 역할 키나 DB 비밀번호는 여기에 넣지 않습니다.

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
```

5. **Authentication → Users → Add user → Create new user**에서 앱 로그인에 사용할 테스트 이메일과 비밀번호를 등록합니다. 테스트 계정을 바로 쓰려면 생성할 때 이메일 자동 확인 옵션을 선택합니다. 이 이메일과 비밀번호를 앱 화면에서 사용합니다.
6. 실행 중인 서버를 끄고 `npm install`, `npx expo start --tunnel`을 순서대로 실행합니다. 아이폰에서 앱을 열고 테스트용 점검 기록을 한 건 만든 뒤 오른쪽 위 **계정**에서 로그인하고 **기록과 사진 등록**을 누릅니다.
7. Dashboard의 **Table Editor → roomory_inspections**에서 기록과 메모를, **Storage → roomory-inspection-photos**에서 사진을 확인합니다.

등록 버튼을 누르면 이 기기의 모든 개인 기록과 첨부 사진을 로그인한 사용자의 Supabase 계정으로 올립니다. 같은 기록을 다시 올리면 같은 ID에 갱신됩니다. 사진 업로드가 일부만 끝나거나 DB 쓰기가 실패한 경우, 사진이 비공개 버킷에 일부 남아 있을 수 있고 다시 등록하면 같은 경로를 사용합니다. 앱의 시설 이력은 계속 기기 저장소에서 조회합니다.

- [Supabase Expo 연결 문서](https://supabase.com/docs/guides/getting-started/quickstarts/expo-react-native)

## 임대인·임차인 공동 관리

새 Supabase 프로젝트에서는 `supabase-setup.sql`, `supabase-management.sql`, `supabase-accept-invite.sql`을 순서대로 실행합니다. 공동 관리가 이미 설정된 프로젝트에서 호실 연결만 업데이트하려면 `supabase-accept-invite.sql`을 실행합니다.

1. 하단 **공동 관리** 탭을 열고 임대인 테스트 계정으로 로그인합니다. **임대인 → 건물 등록 → 호실 등록 → 임차인 초대 코드 만들기**를 진행합니다. 다른 계정으로 전환하려면 오른쪽 위 **계정**에서 로그아웃합니다.
2. **건물 공지**에서 전체 공지를 게시하고, **호실 관리**에서 호실별 관리 상태와 특이사항을 저장합니다. 호실 내부 메모는 임대인만 볼 수 있습니다.
3. 다른 임차인 계정으로 로그인하고 **임차인** 탭에 초대 코드를 넣습니다. 같은 건물의 공지를 확인하고 수리 요청을 보냅니다. 기기에 점검 사진이 있으면 요청에 공유할 사진을 개별 선택할 수 있습니다.
4. 임대인 계정에서 해당 호실의 요청을 열고 방문 일정과 조치 내용을 등록합니다. 임차인 계정은 완료된 조치를 확인하거나 미해결로 다시 접수할 수 있습니다. 다른 계정이 변경한 내용은 **새로고침**으로 불러옵니다.

초대 코드나 공유 메시지 전체를 붙여넣을 수 있습니다. 초대 코드는 7일 이내에 최초 연결에 사용할 수 있습니다. 연결한 임차인이 같은 코드로 다시 시도하면 기존 연결이 표시됩니다. 임차인은 연결된 호실과 그 건물에 게시된 공지를 읽을 수 있습니다. 임대인은 맡고 있는 호실로 제출된 요청과 그 요청에 첨부한 사진을 읽을 수 있습니다.
