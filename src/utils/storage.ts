import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

export async function getLocalStorageItem(key: string): Promise<string | null> {
  return AsyncStorage.getItem(key);
}

export async function setLocalStorageItem(key: string, value: string): Promise<void> {
  await AsyncStorage.setItem(key, value);
}

export async function deleteLocalStorageItem(key: string): Promise<void> {
  await AsyncStorage.removeItem(key);
}

/**
 * Prefer SecureStore on native. Fall back to AsyncStorage on web / Expo Go
 * environments where SecureStore is unavailable so auth still works in browser.
 */
async function canUseSecureStore() {
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

export async function getStorageItem(key: string): Promise<string | null> {
  if (await canUseSecureStore()) {
    const secureValue = await SecureStore.getItemAsync(key);
    if (secureValue != null) return secureValue;

    // Migrate tokens written to AsyncStorage when SecureStore was unavailable
    // (common cause of "signed out after swipe" — process restarts read SecureStore only).
    try {
      const asyncValue = await AsyncStorage.getItem(key);
      if (asyncValue != null) {
        await SecureStore.setItemAsync(key, asyncValue);
        await AsyncStorage.removeItem(key);
        return asyncValue;
      }
    } catch {
      // Ignore migration failures and treat as missing.
    }
    return null;
  }
  return AsyncStorage.getItem(key);
}

export async function setStorageItem(key: string, value: string): Promise<void> {
  if (await canUseSecureStore()) {
    await SecureStore.setItemAsync(key, value);
    // Avoid leaving a stale AsyncStorage copy that could confuse future reads.
    await AsyncStorage.removeItem(key).catch(() => undefined);
    return;
  }
  await AsyncStorage.setItem(key, value);
}

export async function deleteStorageItem(key: string): Promise<void> {
  if (await canUseSecureStore()) {
    await SecureStore.deleteItemAsync(key);
    await AsyncStorage.removeItem(key).catch(() => undefined);
    return;
  }
  await AsyncStorage.removeItem(key);
}
