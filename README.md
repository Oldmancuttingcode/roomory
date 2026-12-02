# ROOMORY

집 안 시설의 입주·거주·퇴실 상태를 개인 기록으로 남기는 Expo 앱입니다. 기본 시설은 세면대, 창틀, 싱크대, 변기, 샤워기, 현관문, 벽·천장, 바닥입니다. **우리 집 → 시설 추가**에서 공간과 시설 이름을 입력하면 직접 추가한 시설에도 점검을 남길 수 있습니다. 사진은 기기의 앱 문서 디렉터리에, 시설 목록과 점검 기록은 AsyncStorage에 저장합니다.

잘못 입력한 시설은 **시설 이력 → 해당 시설 → 시설 삭제**에서 지울 수 있습니다. 직접 추가한 시설에 점검 기록이 없을 때 삭제할 수 있습니다. 계정에서 시설 삭제를 백업하면 다른 기기에서 복원할 때도 새 기록용 시설 목록에서 제외됩니다. 다른 기기에 남아 있던 점검 기록을 복원하면 시설 이력에서 계속 볼 수 있습니다.

## 실행

Node.js 22.13 이상이 설치된 PC에서 `roomory` 폴더를 열고 실행합니다.

```powershell
npm install
npx expo start --tunnel
```

아이폰 Expo Go와 PC Expo CLI는 같은 Expo 계정으로 로그인합니다. 기존 앱을 업데이트하는 경우, 같은 `roomory` 폴더와 같은 Expo 계정으로 열어 주세요.

## Supabase DB 연결

1. [Supabase Dashboard](https://supabase.com/dashboard)에서 프로젝트를 하나 만듭니다.
2. 프로젝트의 **SQL Editor → New query**에 `supabase-setup.sql` 전체를 붙여넣고 **Run**을 누릅니다. `roomory_inspections`, `roomory_facilities` 테이블과 비공개 `roomory-inspection-photos` 버킷이 생성됩니다.
3. 프로젝트의 **Connect**에서 **Project URL**과 **Publishable key**를 복사합니다. 앱은 `sb_publishable_`로 시작하는 키를 사용합니다.
4. `roomory` 폴더에서 `Copy-Item .env.example .env`를 실행해 `.env`를 만들고 값을 채웁니다. 기존 `.env`가 있으면 두 줄만 추가하세요. 서비스 역할 키나 DB 비밀번호는 여기에 넣지 않습니다.

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
```

5. **Authentication** 설정에서 이메일 로그인, 신규 회원가입, 이메일 확인을 활성화합니다. **URL Configuration**의 **Site URL**에는 인증 링크를 누른 뒤 이동할 서비스 주소를 설정합니다. **Confirm signup** 이메일 템플릿에 인증 링크(`{{ .ConfirmationURL }}`)를 포함하고, 팀 외부 주소에도 발송하려면 [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)를 설정합니다.
6. 실행 중인 서버를 끄고 `npm install`, `npx expo start --tunnel`을 순서대로 실행합니다. 아이폰에서 앱을 열고 오른쪽 위 **계정 → 회원가입**을 선택합니다. **임대인** 또는 **임차인**을 고르고 이메일과 비밀번호를 입력합니다. 받은 메일의 인증 링크를 누른 뒤 앱에서 로그인합니다. 테스트용 점검 기록을 한 건 만든 뒤 **계정 → 기록과 사진 백업**을 누릅니다.
7. Dashboard의 **Table Editor → roomory_inspections**에서 기록과 메모를, **Storage → roomory-inspection-photos**에서 사진을 확인합니다.

로그인 상태에서 추가한 시설과 저장한 기록은 해당 계정에서 볼 수 있습니다. 로그인 없이 추가한 시설과 기록은 기기에 보관됩니다. 원하는 계정으로 로그인한 뒤 **계정 → 로그인 전 시설·기록 옮기기**를 선택하면 해당 계정으로 옮겨집니다. **기록과 사진 백업**을 누르면 직접 추가한 시설 목록도 서버에 백업됩니다.

새 기기에서 같은 계정으로 로그인하고 **계정 → 백업에서 복원**을 누르면 추가한 시설과 백업한 기록·사진을 시설 이력에서 볼 수 있습니다. 복원할 때 백업의 최신 수정·삭제 내용도 반영됩니다. 기기에만 있는 시설과 기록은 유지되며 여러 번 복원해도 같은 항목이 중복되지 않습니다. 백업과 복원은 각각 버튼을 눌렀을 때 진행됩니다.

**시설 이력 → 기록 상세**에서 점검 날짜, 메모, 사진, 미확인 항목을 수정하거나 기록을 삭제할 수 있습니다. 하자를 삭제해도 연결된 조치 기록은 시설 이력에 남습니다. 기기 간에 수정·삭제를 반영하려면 변경한 기기에서 백업한 뒤 다른 기기에서 복원하세요. 기존 Supabase 프로젝트에서는 `supabase-setup.sql`을 다시 실행하고 사용하는 앱을 업데이트합니다. 삭제를 백업하면 기록과 사진이 복원 목록에서 제외되며, 예전에 백업한 사진 파일은 비공개 Storage에 남을 수 있습니다.

- [Supabase Expo 연결 문서](https://supabase.com/docs/guides/getting-started/quickstarts/expo-react-native)

### Google·카카오 로그인

1. Supabase의 **Authentication → URL Configuration → Redirect URLs**에 `roomory://auth/callback`을 추가합니다.
2. [Google Cloud](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)에서 웹 애플리케이션 OAuth 클라이언트를 만듭니다. 승인된 리디렉션 URI에는 Supabase Google 제공자 화면에 표시되는 `https://<프로젝트>.supabase.co/auth/v1/callback`을 등록합니다. Google Client ID와 Client Secret을 Supabase의 **Authentication → Sign In / Providers → Google**에 저장하고 활성화합니다.
3. [Kakao Developers](https://supabase.com/docs/guides/auth/social-sign-in/auth-kakao)에서 카카오 로그인을 활성화하고 REST API 키에 Supabase Kakao 제공자 화면의 콜백 URL을 등록합니다. REST API 키와 카카오 로그인 Client Secret을 Supabase의 **Kakao** 제공자에 저장하고 활성화합니다. 카카오 이메일 동의 권한이 없다면 **Allow users without an email**을 켭니다. 이메일이 없는 카카오 계정은 이메일 계정과 자동으로 연결되지 않습니다.
4. `npx expo run:ios` 또는 `npx expo run:android`로 앱을 빌드한 뒤 **계정 → Google로 계속하기** 또는 **카카오 로그인**을 선택합니다. 새 계정으로 로그인하고, 앱으로 돌아와 계정 화면이 열리는지와 로그아웃 후 다시 로그인되는지 확인합니다. Expo Go에서는 이메일 로그인과 회원가입을 테스트할 수 있습니다.

제공자의 Client Secret은 Supabase 대시보드에만 저장합니다. Google 또는 카카오 로그인 버튼은 첫 로그인에 계정을 만들고, 이후에는 같은 계정에 로그인합니다. 회원가입 화면에서 소셜 계정을 만들면 선택한 계정 유형이 저장됩니다. 로그인 화면에서 처음 연결했고 아직 유형이 없는 계정은 첫 공동 관리에서 유형을 선택합니다.

## 임대인·임차인 공동 관리

**공동 관리**에서는 가입할 때 선택한 **임대인 관리** 또는 **임차인 관리** 화면이 열립니다. 유형 선택 전에 가입한 계정은 등록한 건물이나 임차 이력이 있으면 해당 화면이 열립니다. 두 이력이 모두 있는 기존 계정은 **관리 화면 선택**에서 각각 열 수 있습니다. 기존 이력이 없는 계정은 처음 공동 관리를 열 때 유형을 선택합니다.

새 Supabase 프로젝트에서는 `supabase-setup.sql`, `supabase-management.sql`, `supabase-accept-invite.sql`, `supabase-repair-facilities.sql`을 순서대로 실행합니다. 공동 관리가 이미 설정된 프로젝트에서는 초대·퇴실 기능에 `supabase-accept-invite.sql`을, 직접 추가한 시설로 수리 요청을 보내는 기능에 `supabase-repair-facilities.sql`을 적용합니다.

1. 하단 **공동 관리** 탭을 열고 임대인 테스트 계정으로 로그인합니다. **임대인 → 건물 등록 → 호실 등록 → 임차인 초대 코드 만들기**를 진행합니다. 다른 계정으로 전환하려면 오른쪽 위 **계정**에서 로그아웃합니다.
2. **건물 공지**에서 전체 공지를 게시하고, **호실 관리**에서 호실별 관리 상태와 특이사항을 저장합니다. 호실 내부 메모는 임대인만 볼 수 있습니다.
3. 다른 임차인 계정으로 로그인하고 **임차인 관리**에서 초대 코드를 넣습니다. **건물 공지** 탭에서 같은 건물의 공지를 확인하고, **수리 요청** 탭에서 기본 시설이나 직접 추가한 시설로 요청을 보냅니다. 카메라, 앨범, 선택한 시설의 점검 기록에서 사진을 총 12장까지 첨부할 수 있습니다. 직접 추가한 시설의 위치와 이름은 요청을 보낸 시점의 값으로 이력에 남습니다.
4. 임대인 계정에서 해당 호실의 요청을 열고 방문 일정과 조치 내용을 등록합니다. 임차인 계정은 완료된 조치를 확인하거나 미해결로 다시 접수할 수 있습니다. 다른 계정이 변경한 내용은 **새로고침**으로 불러옵니다.
5. 임차인이 퇴실하면 임대인이 **호실 관리 정보 → 퇴실 처리**를 누릅니다. 기존 초대 코드는 만료되거나 사용한 상태로 남고, 같은 호실에서 새 초대 코드를 만들 수 있습니다. 이전 임차인은 **수리 요청 → 이전 호실 수리 이력**에서 본인의 요청을 볼 수 있습니다. 새 임차인에게는 본인이 낸 요청만 표시됩니다.
6. 임대인은 **건물 관리** 홈에서 진행 중인 수리 요청을 확인하고, 요청을 누르면 해당 호실의 처리 화면으로 이동합니다. **시설 이력**에서는 건물과 호실을 선택해 수리 요청, 방문 일정, 조치 내용과 공유 사진을 최신순으로 확인합니다. 연결된 임차인이 없는 호실도 같은 방식으로 열 수 있습니다. 이미 저장한 개인 기록은 **계정 → 개인 점검 기록 보기**에서 열 수 있습니다. 임차인은 **우리 집 → 시설별 기록**에서 개인 점검 기록을 확인합니다.

초대 코드나 공유 메시지 전체를 붙여넣을 수 있습니다. 초대 코드는 7일 이내에 최초 연결에 사용할 수 있습니다. 연결한 임차인이 같은 코드로 다시 시도하면 기존 연결이 표시됩니다. 임차인은 연결된 호실과 그 건물에 게시된 공지를 읽을 수 있습니다. 임대인은 맡고 있는 호실로 제출된 요청과 그 요청에 첨부한 사진을 읽을 수 있습니다.
