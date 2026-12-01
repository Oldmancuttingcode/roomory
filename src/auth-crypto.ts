import { digest, getRandomValues } from 'expo-crypto';

// Supabase uses these Web Crypto operations to create an S256 PKCE challenge.
if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
if (!globalThis.crypto.getRandomValues) {
  Object.defineProperty(globalThis.crypto, 'getRandomValues', { value: getRandomValues, configurable: true });
}
if (!globalThis.crypto.subtle) {
  Object.defineProperty(globalThis.crypto, 'subtle', { value: { digest }, configurable: true });
}
