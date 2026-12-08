export interface MobileSecurityConfig {
  enabled: boolean;
  salt: string;
  passcodeHash: string;
  pinLength?: number;
  biometricsEnabled: boolean;
  biometricsCredentialId?: string;
  autoPromptBiometrics?: boolean; // legacy compatibility
  autoLockTimeoutSeconds: number; // 0 = immediately, 60 = 1 min, 300 = 5 min
}

const STORAGE_KEY = "ack-deck.mobile-security.v1";
const SESSION_UNLOCKED_KEY = "ack-deck.mobile-unlocked.session";
const LAST_ACTIVE_KEY = "ack-deck.mobile-last-active.session";

export function loadSecurityConfig(): MobileSecurityConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        enabled: false,
        salt: "",
        passcodeHash: "",
        biometricsEnabled: false,
        autoPromptBiometrics: false,
        autoLockTimeoutSeconds: 0,
      };
    }
    const parsed = JSON.parse(raw) as Partial<MobileSecurityConfig>;
    const validPinLength =
      typeof parsed.pinLength === "number" &&
      Number.isInteger(parsed.pinLength) &&
      parsed.pinLength >= 4 &&
      parsed.pinLength <= 12
        ? parsed.pinLength
        : undefined;
    return {
      enabled: Boolean(parsed.enabled),
      salt: String(parsed.salt || ""),
      passcodeHash: String(parsed.passcodeHash || ""),
      ...(validPinLength !== undefined ? { pinLength: validPinLength } : {}),
      biometricsEnabled: Boolean(parsed.biometricsEnabled),
      biometricsCredentialId: parsed.biometricsCredentialId,
      autoPromptBiometrics: Boolean(parsed.autoPromptBiometrics),
      autoLockTimeoutSeconds: Number.isFinite(parsed.autoLockTimeoutSeconds)
        ? Number(parsed.autoLockTimeoutSeconds)
        : 0,
    };
  } catch {
    return {
      enabled: false,
      salt: "",
      passcodeHash: "",
      biometricsEnabled: false,
      autoPromptBiometrics: false,
      autoLockTimeoutSeconds: 0,
    };
  }
}

export function saveSecurityConfig(cfg: MobileSecurityConfig): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  window.dispatchEvent(new CustomEvent("ack-mobile-security-changed", { detail: cfg }));
}

function bufferToBase64(buf: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < buf.length; i++) {
    bin += String.fromCharCode(buf[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64ToBuffer(b64: string): Uint8Array {
  if (!b64 || !/^[A-Za-z0-9+/=_-]+$/.test(b64)) {
    throw new Error("Invalid base64 credential id");
  }
  const normalized = b64.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const bin = atob(normalized + pad);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return arr;
}

const ATTEMPTS_KEY = "ack-deck.mobile-pin-attempts.v1";
const LOCKOUT_KEY = "ack-deck.mobile-pin-lockout.v1";

export function getLockoutRemainingSeconds(): number {
  try {
    const raw = window.localStorage.getItem(LOCKOUT_KEY);
    if (!raw) return 0;
    const until = Number(raw);
    const diff = Math.ceil((until - Date.now()) / 1000);
    if (diff <= 0) {
      window.localStorage.removeItem(LOCKOUT_KEY);
      return 0;
    }
    return diff;
  } catch {
    return 0;
  }
}

export function recordFailedAttempt(): { remainingLockout: number; failedCount: number } {
  try {
    const raw = Number(window.localStorage.getItem(ATTEMPTS_KEY) || 0) + 1;
    window.localStorage.setItem(ATTEMPTS_KEY, String(raw));
    if (raw >= 5) {
      const lockoutUntil = Date.now() + 30000; // 30 seconds
      window.localStorage.setItem(LOCKOUT_KEY, String(lockoutUntil));
      window.localStorage.removeItem(ATTEMPTS_KEY);
      return { remainingLockout: 30, failedCount: raw };
    }
    return { remainingLockout: 0, failedCount: raw };
  } catch {
    return { remainingLockout: 0, failedCount: 0 };
  }
}

export function resetFailedAttempts(): void {
  try {
    window.localStorage.removeItem(ATTEMPTS_KEY);
    window.localStorage.removeItem(LOCKOUT_KEY);
  } catch {}
}

export async function hashPasscode(passcode: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  try {
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      enc.encode(passcode),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: enc.encode(salt),
        iterations: 100000,
        hash: "SHA-256",
      },
      keyMaterial,
      256
    );
    const hashArray = Array.from(new Uint8Array(derived));
    return "pbkdf2$" + hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
  } catch {
    const data = enc.encode(`${salt}:${passcode}`);
    const digest = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(digest));
    return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
  }
}

export async function isBiometricsAvailable(): Promise<boolean> {
  if (typeof window === "undefined" || !window.PublicKeyCredential) return false;
  try {
    if (PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    return true;
  } catch {
    return false;
  }
}

export async function registerBiometrics(): Promise<string> {
  if (typeof window === "undefined" || !window.PublicKeyCredential) {
    throw new Error("Bu cihazda Face ID / Biyometri desteği bulunmuyor.");
  }
  if (biometricsInFlight) {
    throw new Error("Biyometrik doğrulama zaten devam ediyor.");
  }
  biometricsInFlight = true;
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userId = crypto.getRandomValues(new Uint8Array(16));

    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: "ACKDeck", id: window.location.hostname },
        user: {
          id: userId,
          name: "owner@ackdeck",
          displayName: "ACKDeck Sahibi",
        },
        pubKeyCredParams: [
          { alg: -7, type: "public-key" }, // ES256
          { alg: -257, type: "public-key" }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
          residentKey: "preferred",
        },
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!cred) {
      throw new Error("Biyometrik kayıt oluşturulamadı veya iptal edildi.");
    }

    return bufferToBase64(new Uint8Array(cred.rawId));
  } finally {
    biometricsInFlight = false;
    lastUnlockedAt = Date.now();
    updateLastActive();
  }
}

let biometricsInFlight = false;

export async function authenticateBiometrics(credentialId?: string): Promise<boolean> {
  if (typeof window === "undefined" || !window.PublicKeyCredential) return false;
  if (biometricsInFlight) {
    console.warn("[ACKDeck Biometrics Auth] In-flight request active, ignoring duplicate prompt");
    return false;
  }
  biometricsInFlight = true;
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const allowCredentials: PublicKeyCredentialDescriptor[] = credentialId
      ? [
          {
            id: base64ToBuffer(credentialId).buffer as ArrayBuffer,
            type: "public-key",
            transports: ["internal"],
          },
        ]
      : [];

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: window.location.hostname,
        userVerification: "required",
        allowCredentials: allowCredentials.length ? allowCredentials : undefined,
        timeout: 60000,
      },
    });
    return Boolean(assertion);
  } catch (err) {
    console.warn("[ACKDeck Biometrics Auth]", err);
    return false;
  } finally {
    biometricsInFlight = false;
  }
}

export async function setSecurityPasscode(
  passcode: string,
  enableBiometrics?: boolean
): Promise<MobileSecurityConfig> {
  if (typeof passcode !== "string" || !/^\d{4,12}$/.test(passcode)) {
    throw new Error("Şifre 4 ile 12 basamaklı rakamlardan oluşmalıdır.");
  }

  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = bufferToBase64(saltBytes);
  const passcodeHash = await hashPasscode(passcode, salt);

  const existing = loadSecurityConfig();
  let biometricsEnabled = false;
  let biometricsCredentialId: string | undefined = undefined;

  if (enableBiometrics === undefined) {
    if (existing.enabled) {
      biometricsEnabled = existing.biometricsEnabled;
      biometricsCredentialId = existing.biometricsCredentialId;
    }
  } else if (enableBiometrics) {
    if (existing.biometricsEnabled && existing.biometricsCredentialId) {
      biometricsEnabled = true;
      biometricsCredentialId = existing.biometricsCredentialId;
    } else {
      try {
        biometricsCredentialId = await registerBiometrics();
        biometricsEnabled = Boolean(biometricsCredentialId);
      } catch (e) {
        console.warn("Face ID kaydı başarısız oldu, şifre ile devam ediliyor:", e);
      }
    }
  }

  const nextConfig: MobileSecurityConfig = {
    enabled: true,
    salt,
    passcodeHash,
    pinLength: passcode.length,
    biometricsEnabled,
    biometricsCredentialId,
    autoLockTimeoutSeconds: existing.autoLockTimeoutSeconds,
  };

  saveSecurityConfig(nextConfig);
  unlockSecurity();
  return nextConfig;
}

export async function verifySecurityPasscode(passcode: string): Promise<boolean> {
  const cfg = loadSecurityConfig();
  if (!cfg.enabled) return true;
  const computedHash = await hashPasscode(passcode, cfg.salt);
  let matched = computedHash === cfg.passcodeHash;
  let upgradedHash = false;

  // Backward compatibility: If stored hash is legacy single-round SHA-256
  if (!matched && cfg.passcodeHash && !cfg.passcodeHash.startsWith("pbkdf2$")) {
    const enc = new TextEncoder();
    const digest = await crypto.subtle.digest("SHA-256", enc.encode(`${cfg.salt}:${passcode}`));
    const legacyHash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
    if (legacyHash === cfg.passcodeHash) {
      matched = true;
      upgradedHash = true;
    }
  }

  if (!matched) return false;

  const validLength =
    passcode.length >= 4 && passcode.length <= 12 ? passcode.length : undefined;
  if (upgradedHash || (!cfg.pinLength && validLength !== undefined)) {
    const nextPinLength = cfg.pinLength ?? validLength;
    saveSecurityConfig({
      ...cfg,
      passcodeHash: upgradedHash ? computedHash : cfg.passcodeHash,
      ...(nextPinLength !== undefined ? { pinLength: nextPinLength } : {}),
    });
  }

  return true;
}

export function disableSecurity(): void {
  saveSecurityConfig({
    enabled: false,
    salt: "",
    passcodeHash: "",
    biometricsEnabled: false,
    autoLockTimeoutSeconds: 0,
  });
  unlockSecurity();
}

export function isSecurityLocked(): boolean {
  const cfg = loadSecurityConfig();
  if (!cfg.enabled) return false;
  const unlocked = window.sessionStorage.getItem(SESSION_UNLOCKED_KEY);
  if (unlocked !== "true") return true;

  // Check timeout
  const lastActiveStr = window.sessionStorage.getItem(LAST_ACTIVE_KEY);
  if (lastActiveStr && cfg.autoLockTimeoutSeconds > 0) {
    const lastActive = Number(lastActiveStr);
    if (Date.now() - lastActive > cfg.autoLockTimeoutSeconds * 1000) {
      lockSecurity();
      return true;
    }
  }
  return false;
}

let backgroundTimestamp = 0;
let lastUnlockedAt = 0;

export function unlockSecurity(): void {
  backgroundTimestamp = 0;
  lastUnlockedAt = Date.now();
  window.sessionStorage.setItem(SESSION_UNLOCKED_KEY, "true");
  window.sessionStorage.setItem(LAST_ACTIVE_KEY, String(lastUnlockedAt));
  window.dispatchEvent(new Event("ack-mobile-lock-state-changed"));
}

export function lockSecurity(): void {
  const cfg = loadSecurityConfig();
  if (!cfg.enabled) return;
  backgroundTimestamp = 0;
  window.sessionStorage.removeItem(SESSION_UNLOCKED_KEY);
  window.dispatchEvent(new Event("ack-mobile-lock-state-changed"));
}

export function updateLastActive(): void {
  window.sessionStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
}

export function initAutoLockListener(): () => void {
  let lastTouchPing = 0;

  function onUserActivity() {
    const now = Date.now();
    if (now - lastTouchPing < 15_000) return;
    if (window.sessionStorage.getItem(SESSION_UNLOCKED_KEY) === "true") {
      lastTouchPing = now;
      updateLastActive();
    }
  }

  function recordBackgrounded() {
    const cfg = loadSecurityConfig();
    if (!cfg.enabled || biometricsInFlight) return;
    if (window.sessionStorage.getItem(SESSION_UNLOCKED_KEY) === "true") {
      backgroundTimestamp = Date.now();
      updateLastActive();
    }
  }

  function onVisibilityChange() {
    const cfg = loadSecurityConfig();
    if (!cfg.enabled) return;

    if (document.visibilityState === "hidden") {
      recordBackgrounded();
    } else if (document.visibilityState === "visible") {
      if (biometricsInFlight) {
        backgroundTimestamp = 0;
        return;
      }
      if (Date.now() - lastUnlockedAt < 3000) {
        backgroundTimestamp = 0;
        return;
      }
      if (window.sessionStorage.getItem(SESSION_UNLOCKED_KEY) === "true") {
        if (backgroundTimestamp > 0) {
          const elapsed = (Date.now() - backgroundTimestamp) / 1000;
          if (cfg.autoLockTimeoutSeconds === 0 || elapsed >= cfg.autoLockTimeoutSeconds) {
            lockSecurity();
          } else {
            updateLastActive();
          }
        } else if (cfg.autoLockTimeoutSeconds > 0) {
          const lastActiveStr = window.sessionStorage.getItem(LAST_ACTIVE_KEY);
          if (lastActiveStr) {
            const lastActive = Number(lastActiveStr);
            if (Number.isFinite(lastActive) && Date.now() - lastActive >= cfg.autoLockTimeoutSeconds * 1000) {
              lockSecurity();
            }
          }
        }
      }
      backgroundTimestamp = 0;
    }
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pagehide", recordBackgrounded);
  window.addEventListener("pointerdown", onUserActivity, { passive: true });
  window.addEventListener("keydown", onUserActivity, { passive: true });
  return () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("pagehide", recordBackgrounded);
    window.removeEventListener("pointerdown", onUserActivity);
    window.removeEventListener("keydown", onUserActivity);
  };
}
