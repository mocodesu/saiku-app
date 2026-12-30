import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const ACCESS = "vault.accessToken";
const REFRESH = "vault.refreshToken";

export const store = {
  async setSession(access: string, refresh: string) {
    if (Platform.OS === "web") {
      localStorage.setItem(ACCESS, access);
      localStorage.setItem(REFRESH, refresh);
      return;
    }
    await SecureStore.setItemAsync(ACCESS, access, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    await SecureStore.setItemAsync(REFRESH, refresh, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  },
  async getAccess() {
    if (Platform.OS === "web") return localStorage.getItem(ACCESS);
    return SecureStore.getItemAsync(ACCESS);
  },
  async getRefresh() {
    if (Platform.OS === "web") return localStorage.getItem(REFRESH);
    return SecureStore.getItemAsync(REFRESH);
  },
  async clear() {
    if (Platform.OS === "web") {
      localStorage.removeItem(ACCESS);
      localStorage.removeItem(REFRESH);
      return;
    }
    await SecureStore.deleteItemAsync(ACCESS);
    await SecureStore.deleteItemAsync(REFRESH);
  },
};
