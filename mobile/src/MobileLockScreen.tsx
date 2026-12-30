import { useState, useEffect, useCallback, useId, useRef } from "react";
import { api, emptyState, json, readState, saveState } from "./store";
import { hapticLight, hapticSuccess, hapticWarning } from "./haptics";
import {
  loadSecurityConfig,
  isSecurityLocked,
  verifySecurityPasscode,
  authenticateBiometrics,
  unlockSecurity,
  disableSecurity,
  getLockoutRemainingSeconds,
  recordFailedAttempt,
  resetFailedAttempts,
  type MobileSecurityConfig,
} from "./mobileSecurity";

const MAX_PIN_DIGITS = 12;

function FaceIdIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8V6a2 2 0 0 1 2-2h2" />
      <path d="M16 4h2a2 2 0 0 1 2 2v2" />
      <path d="M20 16v2a2 2 0 0 1-2 2h-2" />
      <path d="M8 20H6a2 2 0 0 1-2-2v-2" />
      <path d="M9 9v2" />
      <path d="M15 9v2" />
      <path d="M12 9v4h-1" />
      <path d="M9 15.5c.8.9 1.9 1.5 3 1.5s2.2-.6 3-1.5" />
    </svg>
  );
}

function LockIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function BackspaceIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 6H9l-6 6 6 6h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1z" />
      <path d="M13 10l4 4" />
      <path d="M17 10l-4 4" />
    </svg>
  );
}

let globalBiometricsPrompted = false;

if (typeof window !== "undefined") {
  window.addEventListener("ack-mobile-lock-state-changed", () => {
    if (isSecurityLocked()) {
      globalBiometricsPrompted = false;
    }
  });
}

export function MobileLockScreen({ onUnlock }: { onUnlock: () => void }) {
  const [config, setConfig] = useState<MobileSecurityConfig>(loadSecurityConfig);
  const [pin, setPin] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [hintMsg, setHintMsg] = useState("");
  const [isShaking, setIsShaking] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isAuthenticatingBio, setIsAuthenticatingBio] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [lockoutSec, setLockoutSec] = useState(() => getLockoutRemainingSeconds());
  const titleId = useId();

  const pinRef = useRef("");
  const verifySeqRef = useRef(0);
  const verifyingRef = useRef(false);
  const unlockedRef = useRef(false);
  const isResettingRef = useRef(false);
  const mountedRef = useRef(true);
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const legacyVerifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setPinSync = useCallback((next: string) => {
    pinRef.current = next;
    setPin(next);
  }, []);

  const clearLegacyVerifyTimer = useCallback(() => {
    if (legacyVerifyTimerRef.current) {
      clearTimeout(legacyVerifyTimerRef.current);
      legacyVerifyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (shakeTimerRef.current) {
        clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = null;
      }
      clearLegacyVerifyTimer();
    };
  }, [clearLegacyVerifyTimer]);

  useEffect(() => {
    const handleSecChange = () => setConfig(loadSecurityConfig());
    window.addEventListener("ack-mobile-security-changed", handleSecChange);
    return () => window.removeEventListener("ack-mobile-security-changed", handleSecChange);
  }, []);

  const isLockedOut = lockoutSec > 0;

  useEffect(() => {
    if (!isLockedOut) return;
    const syncLockout = () => {
      if (!mountedRef.current) return;
      const remaining = getLockoutRemainingSeconds();
      setLockoutSec(remaining);
      if (remaining <= 0) setErrorMsg("");
    };
    const interval = setInterval(syncLockout, 500);
    const onResume = () => {
      if (document.visibilityState === "visible") syncLockout();
    };
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", syncLockout);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", syncLockout);
    };
  }, [isLockedOut]);

  const onUnlockRef = useRef(onUnlock);
  onUnlockRef.current = onUnlock;

  const bioInFlightRef = useRef(false);
  const autoPromptedRef = useRef(false);

  const performBioAuth = useCallback(async (credentialId?: string): Promise<boolean> => {
    if (bioInFlightRef.current || unlockedRef.current || isResettingRef.current || getLockoutRemainingSeconds() > 0) {
      return false;
    }
    bioInFlightRef.current = true;
    setIsAuthenticatingBio(true);
    setErrorMsg("");
    setHintMsg("");
    try {
      const ok = await authenticateBiometrics(credentialId);
      if (ok && !unlockedRef.current) {
        unlockedRef.current = true;
        hapticSuccess();
        resetFailedAttempts();
        unlockSecurity();
        onUnlockRef.current();
        return true;
      }
      return false;
    } catch (e) {
      console.warn("Face ID failed:", e);
      return false;
    } finally {
      bioInFlightRef.current = false;
      if (mountedRef.current) {
        setIsAuthenticatingBio(false);
      }
    }
  }, []);

  const triggerFaceId = useCallback(async () => {
    if (!config.biometricsEnabled || lockoutSec > 0 || isResettingRef.current) return;
    const ok = await performBioAuth(config.biometricsCredentialId);
    if (!ok && mountedRef.current && !unlockedRef.current && pinRef.current.length === 0) {
      setHintMsg("Face ID doğrulanamadı. Tekrar deneyin veya şifrenizi girin.");
    }
  }, [config.biometricsEnabled, config.biometricsCredentialId, lockoutSec, performBioAuth]);

  // Attempt Face ID automatically once on mount if biometrics is enabled (strictly once, no double-prompting)
  useEffect(() => {
    if (autoPromptedRef.current || globalBiometricsPrompted) return;
    const cfg = loadSecurityConfig();
    if (!cfg.enabled || !cfg.biometricsEnabled || getLockoutRemainingSeconds() > 0) return;

    autoPromptedRef.current = true;
    globalBiometricsPrompted = true;
    let cancelled = false;
    let promptStarted = false;

    // Prompt once on initial mount with minimal delay so iOS WebAuthn triggers cleanly
    const timer = setTimeout(async () => {
      if (cancelled) return;
      promptStarted = true;
      const ok = await performBioAuth(cfg.biometricsCredentialId);
      if (!ok && mountedRef.current && !unlockedRef.current && pinRef.current.length === 0) {
        setHintMsg("Face ID için aşağıdaki butona dokunun veya şifrenizi girin.");
      }
    }, 60);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (!promptStarted) {
        globalBiometricsPrompted = false;
      }
    };
  }, [performBioAuth]);

  const expectedLength =
    config.pinLength && config.pinLength >= 4 && config.pinLength <= MAX_PIN_DIGITS
      ? config.pinLength
      : null;
  const maxDigits = expectedLength ?? MAX_PIN_DIGITS;
  const busy = isVerifying || isShaking;

  const verifyAttempt = useCallback(
    async (candidate: string, triggerErrorOnMismatch: boolean): Promise<boolean> => {
      if (
        unlockedRef.current ||
        candidate.length < 4 ||
        getLockoutRemainingSeconds() > 0 ||
        (triggerErrorOnMismatch && verifyingRef.current)
      ) {
        return false;
      }

      const seq = ++verifySeqRef.current;
      if (triggerErrorOnMismatch) {
        verifyingRef.current = true;
        setIsVerifying(true);
      }

      try {
        const ok = await verifySecurityPasscode(candidate);
        if (!mountedRef.current || unlockedRef.current) return false;

        if (ok) {
          unlockedRef.current = true;
          clearLegacyVerifyTimer();
          hapticSuccess();
          resetFailedAttempts();
          unlockSecurity();
          onUnlockRef.current();
          return true;
        }

        if (!triggerErrorOnMismatch || seq !== verifySeqRef.current) {
          return false;
        }

        hapticWarning();
        const { remainingLockout } = recordFailedAttempt();
        setIsShaking(true);
        if (remainingLockout > 0) {
          setLockoutSec(remainingLockout);
          setErrorMsg("");
        } else {
          setErrorMsg("Hatalı şifre. Tekrar deneyin.");
        }
        if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = setTimeout(() => {
          shakeTimerRef.current = null;
          if (!mountedRef.current) return;
          setPinSync("");
          setIsShaking(false);
        }, 360);
        return false;
      } finally {
        if (triggerErrorOnMismatch) {
          verifyingRef.current = false;
          if (mountedRef.current) {
            setIsVerifying(false);
          }
        }
      }
    },
    [clearLegacyVerifyTimer, setPinSync]
  );

  const handleNumberPress = (digit: string) => {
    if (lockoutSec > 0 || verifyingRef.current || isResettingRef.current) return;
    let currentPin = pinRef.current;
    if (shakeTimerRef.current !== null) {
      clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
      setIsShaking(false);
      currentPin = "";
    }
    if (currentPin.length >= maxDigits) return;
    hapticLight();
    const nextPin = currentPin + digit;
    verifySeqRef.current += 1;
    clearLegacyVerifyTimer();
    setPinSync(nextPin);
    setErrorMsg("");
    setHintMsg("");

    if (expectedLength !== null) {
      if (nextPin.length === expectedLength) {
        void verifyAttempt(nextPin, true);
      }
      return;
    }

    if (nextPin.length >= MAX_PIN_DIGITS) {
      void verifyAttempt(nextPin, true);
    } else if (nextPin.length >= 4) {
      legacyVerifyTimerRef.current = setTimeout(() => {
        legacyVerifyTimerRef.current = null;
        if (!mountedRef.current || unlockedRef.current || isResettingRef.current || pinRef.current !== nextPin) return;
        void verifyAttempt(nextPin, false);
      }, 240);
    }
  };

  const handleDelete = () => {
    if (
      lockoutSec > 0 ||
      verifyingRef.current ||
      isResettingRef.current ||
      shakeTimerRef.current !== null ||
      pinRef.current.length === 0
    ) {
      return;
    }
    hapticLight();
    verifySeqRef.current += 1;
    clearLegacyVerifyTimer();
    setPinSync(pinRef.current.slice(0, -1));
    setErrorMsg("");
  };

  const handleConfirm = () => {
    const currentPin = pinRef.current;
    if (
      currentPin.length < 4 ||
      verifyingRef.current ||
      isResettingRef.current ||
      shakeTimerRef.current !== null ||
      lockoutSec > 0 ||
      getLockoutRemainingSeconds() > 0
    ) {
      return;
    }
    clearLegacyVerifyTimer();
    void verifyAttempt(currentPin, true);
  };

  const keyHandlersRef = useRef({ handleNumberPress, handleDelete, handleConfirm });
  keyHandlersRef.current = { handleNumberPress, handleDelete, handleConfirm };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        keyHandlersRef.current.handleNumberPress(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        keyHandlersRef.current.handleDelete();
      } else if (e.key === "Enter") {
        e.preventDefault();
        keyHandlersRef.current.handleConfirm();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleReset = async () => {
    if (isResettingRef.current) return;
    if (
      confirm(
        "Şifrenizi unuttuysanız kilidi kaldırmak için cihaz eşleşmesi sonlandırılacak ve yerel veriler temizlenecektir. Bilgisayarınızdan yeniden eşleştirmeniz gerekecektir.\n\nOnaylıyor musunuz?"
      )
    ) {
      isResettingRef.current = true;
      setIsResetting(true);
      clearLegacyVerifyTimer();
      try {
        await Promise.race([
          (async () => {
            const current = await readState();
            if (current.token) {
              const me = await api<{ id: string }>(current, "me");
              await api(current, "revoke", json({ deviceId: me.id }));
            }
          })(),
          new Promise<void>(resolve => setTimeout(resolve, 4000)),
        ]);
      } catch {}
      try {
        const registration = await navigator.serviceWorker?.getRegistration?.();
        await (await registration?.pushManager?.getSubscription())?.unsubscribe();
      } catch {}
      disableSecurity();
      resetFailedAttempts();
      try {
        await saveState({ ...emptyState(), sessionClosed: true });
      } catch {}
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const key = window.localStorage.key(i);
          if (key && (key.startsWith("ack-deck.") || key.startsWith("ack."))) {
            keysToRemove.push(key);
          }
        }
        for (const key of keysToRemove) {
          window.localStorage.removeItem(key);
        }
      } catch {}
      window.location.reload();
    }
  };

  const dotCount = expectedLength ?? Math.max(4, Math.min(MAX_PIN_DIGITS, pin.length));
  const dots = Array.from({ length: dotCount });

  return (
    <div
      className="mobile-lock-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="mobile-lock-container">
        {/* Brand & Icon */}
        <div className="mobile-lock-header">
          <div className="lock-icon-badge" aria-hidden="true">
            {config.biometricsEnabled ? <FaceIdIcon size={26} /> : <LockIcon size={24} />}
          </div>
          <h2 id={titleId} className="mobile-lock-title">
            ACKDeck Kilitli
          </h2>
          <p className="mobile-lock-desc">
            {lockoutSec > 0
              ? `Kilit geçici olarak devre dışı (${lockoutSec} sn)`
              : config.biometricsEnabled
              ? "Face ID ile doğrulayın veya şifrenizi girin"
              : "Devam etmek için şifrenizi girin"}
          </p>
        </div>

        {/* PIN Dots Display */}
        <div
          className={`lock-dots-display ${dotCount > 6 ? "is-compact" : ""} ${isShaking ? "is-shaking" : ""}`.trim()}
          aria-label={`Girilen basamak: ${pin.length}${expectedLength ? ` / ${expectedLength}` : ""}`}
        >
          {dots.map((_, i) => (
            <span
              key={i}
              className={`lock-dot ${i < pin.length ? "is-filled" : ""}`}
              aria-hidden="true"
            />
          ))}
        </div>

        <div className="lock-status-slot">
          {(errorMsg || lockoutSec > 0) ? (
            <p className="lock-error-text" role="alert">
              {lockoutSec > 0 ? `Çok fazla hatalı deneme. ${lockoutSec} saniye bekleyin.` : errorMsg}
            </p>
          ) : hintMsg ? (
            <p className="lock-hint-text" role="status">
              {hintMsg}
            </p>
          ) : null}
        </div>

        {/* Single Face ID Action */}
        {config.biometricsEnabled && (
          <button
            type="button"
            className="lock-faceid-btn"
            disabled={isAuthenticatingBio || lockoutSec > 0 || isResetting}
            onClick={() => void triggerFaceId()}
          >
            <FaceIdIcon size={17} />
            <span>{isAuthenticatingBio ? "Doğrulanıyor..." : "Face ID ile Aç"}</span>
          </button>
        )}

        {/* Numeric Keypad */}
        <div className="lock-keypad" role="group" aria-label="Sayısal şifre tuşları">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(n => (
            <button
              key={n}
              type="button"
              className="lock-key"
              disabled={lockoutSec > 0 || isResetting}
              onClick={() => handleNumberPress(n)}
            >
              <strong>{n}</strong>
            </button>
          ))}

          {/* Bottom Row */}
          <div className="lock-key-spacer" aria-hidden="true" />

          <button
            type="button"
            className="lock-key"
            disabled={lockoutSec > 0 || isResetting}
            onClick={() => handleNumberPress("0")}
          >
            <strong>0</strong>
          </button>

          <button
            type="button"
            className="lock-key lock-key-action"
            disabled={lockoutSec > 0 || isResetting || pin.length === 0}
            onClick={handleDelete}
            aria-label="Sil"
          >
            <span className="key-action-icon"><BackspaceIcon /></span>
          </button>
        </div>

        {/* Explicit PIN Confirm (only for legacy unknown-length PINs) */}
        {expectedLength === null && (
          <button
            type="button"
            className="lock-confirm-btn"
            disabled={pin.length < 4 || busy || lockoutSec > 0 || isResetting}
            onClick={handleConfirm}
          >
            <span aria-hidden="true">✓</span>
            <span>{isVerifying ? "PIN doğrulanıyor..." : "Onayla"}</span>
          </button>
        )}

        {/* Reset / Forgot PIN */}
        <div className="lock-footer">
          <button
            type="button"
            className="lock-reset-btn"
            disabled={isResetting}
            onClick={() => void handleReset()}
          >
            {isResetting ? "Sıfırlanıyor..." : "Şifremi Unuttum / Kilidi Sıfırla"}
          </button>
        </div>
      </div>
    </div>
  );
}
