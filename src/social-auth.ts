import { isRunningInExpoGo } from 'expo';
import { openAuthSessionAsync } from 'expo-web-browser';
import { cloud, socialProviderEnabled } from './cloud';
import type { SocialProvider } from './cloud';

const redirectUri = 'roomory://auth/callback';
let authInProgress = false;

export async function signInWithSocialProvider(provider: SocialProvider) {
  if (!cloud || authInProgress) return;
  if (isRunningInExpoGo()) throw new Error('소셜 로그인은 Roomory 개발 빌드나 설치된 앱에서 사용할 수 있어요.');

  const providerName = provider === 'google' ? 'Google' : '카카오';
  const loginError = providerName + ' 로그인을 완료하지 못했어요. 다시 시도해 주세요.';
  authInProgress = true;
  try {
    if (!await socialProviderEnabled(provider)) {
      throw new Error(providerName + ' 로그인이 아직 연결되지 않았어요. 이메일로 로그인할 수 있어요.');
    }

    const { data, error } = await cloud.auth.signInWithOAuth({
      provider,
      options: { redirectTo: redirectUri, skipBrowserRedirect: true },
    });
    if (error || !data.url || new URL(data.url).searchParams.get('code_challenge_method') !== 's256') {
      throw new Error(loginError);
    }

    const result = await openAuthSessionAsync(data.url, redirectUri);
    if (result.type === 'cancel' || result.type === 'dismiss') return;
    if (result.type !== 'success') throw new Error(loginError);

    const callback = new URL(result.url);
    const codes = callback.searchParams.getAll('code');
    if (callback.protocol + '//' + callback.host + callback.pathname !== redirectUri ||
      callback.username || callback.password || callback.hash || callback.searchParams.has('error') ||
      codes.length !== 1 || !codes[0]) {
      throw new Error(loginError);
    }

    const { data: session, error: exchangeError } = await cloud.auth.exchangeCodeForSession(
      codes[0], { flowId: data.flowId ?? undefined },
    );
    if (exchangeError || !session.session) throw new Error(loginError);
    return session.session.user;
  } finally {
    authInProgress = false;
  }
}
