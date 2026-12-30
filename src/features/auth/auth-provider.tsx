import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import { convex } from "@/providers/convex-provider";
import { store } from "@/lib/secure-store";
import { createIdentity, wrapMasterKeyWithPassphrase } from "@/lib/crypto/keys";

type AuthResponse = {
  userId?: string;
  sessionId?: string;
  accessToken: string;
  refreshToken: string;
  handle?: string;
};

type AuthContextValue = {
  isLoading: boolean;
  isAuthenticated: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  const applySession = useCallback(async (response: AuthResponse) => {
    await store.setSession(response.accessToken, response.refreshToken);
    setIsAuthenticated(true);
    setIsLoading(false);
    convex.setAuth(async ({ forceRefreshToken }) => {
      if (!forceRefreshToken) {
        const access = await store.getAccess();
        if (access) return access;
      }
      const refreshToken = await store.getRefresh();
      if (!refreshToken) return null;
      try {
        const rotated = await convex.action(api.auth.refresh, { refreshToken });
        await store.setSession(rotated.accessToken, rotated.refreshToken);
        return rotated.accessToken;
      } catch {
        await store.clear();
        return null;
      }
    }, (authenticated) => setIsAuthenticated(authenticated));
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const refreshToken = await store.getRefresh();
      if (!active) return;
      if (!refreshToken) {
        setIsAuthenticated(false);
        setIsLoading(false);
        return;
      }
      try {
        const response = await convex.action(api.auth.refresh, { refreshToken });
        await applySession(response);
      } catch {
        await store.clear();
        if (active) setIsAuthenticated(false);
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [applySession]);

  const signIn = useCallback(async (email: string, password: string) => {
    const response = await convex.action(api.auth.signIn, {
      email,
      password,
    });
    await applySession(response);
  }, [applySession]);

  const signUp = useCallback(async (email: string, password: string) => {
    const response = await convex.action(api.auth.signUp, {
      email,
      password,
    });
    await applySession(response);
    setTimeout(() => {
      try {
        const identity = createIdentity();
        const primary = wrapMasterKeyWithPassphrase(identity.masterKey, password);
        const recovery = wrapMasterKeyWithPassphrase(identity.masterKey, password);
        void convex.mutation(api.users.uploadKeyBundle, {
          publicKey: identity.pubB64,
          wrappedMasterKey: primary.wrappedMasterKey,
          wrappedPrivateKey: identity.wrappedPrivateKey,
          kdfParams: primary.kdfParams,
          wrappedMasterKeyForRecovery: recovery.wrappedMasterKey,
          recoverySalt: recovery.kdfParams.salt,
          recoveryKdfParams: {
            algo: recovery.kdfParams.algo,
            memKiB: recovery.kdfParams.memKiB,
            iterations: recovery.kdfParams.iterations,
            parallelism: recovery.kdfParams.parallelism,
          },
        }).catch((error) => {
          console.error("Key bundle provisioning failed", error);
        });
      } catch (error) {
        console.error("Local key bundle creation failed", error);
      }
      void convex.action(api.auth.requestEmailVerification, { email }).catch((error) => {
        console.error("Email verification request failed", error);
      });
    }, 0);
  }, [applySession]);

  const signOut = useCallback(async () => {
    const refreshToken = await store.getRefresh();
    if (refreshToken) {
      try {
        await convex.action(api.auth.signOut, { refreshToken });
      } catch {
        // Local sign-out remains authoritative for this device even if the network is unavailable.
      }
    }
    await store.clear();
    convex.clearAuth();
    setIsAuthenticated(false);
  }, []);

  const value = useMemo(() => ({
    isLoading,
    isAuthenticated,
    signIn,
    signUp,
    signOut,
  }), [isAuthenticated, isLoading, signIn, signOut, signUp]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider");
  return value;
}
