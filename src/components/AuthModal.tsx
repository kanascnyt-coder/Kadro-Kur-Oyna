import React, { useState } from "react";
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db, googleProvider, handleFirestoreError, OperationType } from "../firebase";

export type AuthMode = "login" | "register" | "business" | "reset";
export type AccountRoleType = "player" | "facility_owner";

interface AuthModalProps {
  isOpen: boolean;
  initialMode?: AuthMode;
  onClose: () => void;
  onSuccess?: (accountType: AccountRoleType) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  initialMode = "login",
  onClose,
  onSuccess,
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [facilityName, setFacilityName] = useState("");
  const [cityDistrict, setCityDistrict] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setErrorMsg(null);
      setInfoMsg(null);
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  const isBusinessMode = mode === "business";
  const isRegisterMode = mode === "register" || mode === "business";

  const ensureUserProfile = async (
    uid: string,
    userEmail: string | null,
    displayName: string | null,
    selectedType: AccountRoleType
  ): Promise<AccountRoleType> => {
    const userRef = doc(db, "users", uid);
    try {
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        const finalType: AccountRoleType = selectedType;
        await setDoc(userRef, {
          uid,
          email: userEmail || "",
          displayName: displayName || userEmail?.split("@")[0] || "Kullanıcı",
          accountType: finalType,
          role: finalType === "facility_owner" ? "facility_owner" : "user",
          isAdmin: false,
          facilityName: finalType === "facility_owner" ? facilityName.trim() : "",
          cityDistrict: finalType === "facility_owner" ? cityDistrict.trim() : "",
          phone: phone.trim(),
          subscriptionStatus: finalType === "facility_owner" ? "trial_free" : "none",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return finalType;
      }

      const existingData = snap.data() as {
        accountType?: AccountRoleType;
        role?: string;
        facilityName?: string;
        cityDistrict?: string;
        phone?: string;
      };

      const resolvedType: AccountRoleType =
        selectedType === "facility_owner" ||
        existingData.accountType === "facility_owner" ||
        existingData.role === "facility_owner"
          ? "facility_owner"
          : "player";

      await setDoc(
        userRef,
        {
          email: userEmail || "",
          displayName: displayName || existingData.accountType || userEmail?.split("@")[0] || "Kullanıcı",
          accountType: resolvedType,
          role: resolvedType === "facility_owner" ? "facility_owner" : "user",
          facilityName:
            resolvedType === "facility_owner"
              ? facilityName.trim() || existingData.facilityName || ""
              : existingData.facilityName || "",
          cityDistrict:
            resolvedType === "facility_owner"
              ? cityDistrict.trim() || existingData.cityDistrict || ""
              : existingData.cityDistrict || "",
          phone: phone.trim() || existingData.phone || "",
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      return resolvedType;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const targetType: AccountRoleType = isBusinessMode ? "facility_owner" : "player";
      const result = await signInWithPopup(auth, googleProvider);
      const finalType = await ensureUserProfile(
        result.user.uid,
        result.user.email,
        result.user.displayName,
        targetType
      );
      onSuccess?.(finalType);
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Google girişi başarısız oldu.";
      setErrorMsg(message);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanEmail = email.trim();

    try {
      if (mode === "reset") {
        await sendPasswordResetEmail(auth, cleanEmail);
        setInfoMsg("Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.");
        return;
      }

      if (mode === "login") {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        const snap = await getDoc(doc(db, "users", cred.user.uid));
        const data = snap.exists() ? snap.data() : null;
        const resolvedType: AccountRoleType =
          data?.accountType === "facility_owner" || data?.role === "facility_owner"
            ? "facility_owner"
            : "player";
        onSuccess?.(resolvedType);
        onClose();
        return;
      }

      const targetType: AccountRoleType = isBusinessMode ? "facility_owner" : "player";
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      const cleanName = fullName.trim() || (isBusinessMode ? "İşletme Sahibi" : "Oyuncu Üye");

      if (cleanName) {
        await updateProfile(cred.user, { displayName: cleanName });
      }

      const finalType = await ensureUserProfile(
        cred.user.uid,
        cred.user.email,
        cleanName,
        targetType
      );

      onSuccess?.(finalType);
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "İşlem sırasında hata oluştu.";
      setErrorMsg(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0d1520] p-6 text-slate-100 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold tracking-tight">Üye Girişi ve Kayıt</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-sm text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            ✕
          </button>
        </div>

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={loading}
          className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-100 disabled:opacity-60"
        >
          <span>Google Hesabı ile Hızlı Giriş Yap</span>
          {isBusinessMode && (
            <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
              İşletme
            </span>
          )}
        </button>

        <div className="mb-4 text-center text-xs text-slate-400">veya e-posta ile</div>

        <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-900/90 p-1.5 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${
              mode === "login"
                ? "bg-emerald-500 text-slate-950"
                : "text-slate-300 hover:bg-slate-800"
            }`}
          >
            Giriş Yap
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${
              mode === "register"
                ? "bg-emerald-500 text-slate-950"
                : "text-slate-300 hover:bg-slate-800"
            }`}
          >
            Üye Ol
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("business");
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${
              mode === "business"
                ? "bg-emerald-500 text-slate-950"
                : "text-emerald-300 hover:bg-slate-800"
            }`}
          >
            İşletme Üye Ol
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("reset");
              setErrorMsg(null);
              setInfoMsg(null);
            }}
            className={`rounded-lg px-2 py-2 text-xs font-semibold transition ${
              mode === "reset"
                ? "bg-emerald-500 text-slate-950"
                : "text-slate-300 hover:bg-slate-800"
            }`}
          >
            Şifre Sıfırla
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {isRegisterMode && (
            <>
              <input
                type="text"
                required
                placeholder={isBusinessMode ? "İşletme Yetkilisi Ad Soyad" : "Ad Soyad"}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
              />

              {isBusinessMode && (
                <>
                  <input
                    type="text"
                    required
                    placeholder="Tesis / Halısaha Adı"
                    value={facilityName}
                    onChange={(e) => setFacilityName(e.target.value)}
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    placeholder="İl / İlçe (örn. İstanbul / Çatalca)"
                    value={cityDistrict}
                    onChange={(e) => setCityDistrict(e.target.value)}
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                  />
                  <input
                    type="tel"
                    placeholder="İletişim Telefonu (opsiyonel)"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                  />
                </>
              )}
            </>
          )}

          <input
            type="email"
            required
            placeholder="E-posta adresi"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
          />

          {mode !== "reset" && (
            <input
              type="password"
              required
              minLength={6}
              placeholder="Şifre (en az 6 karakter)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
            />
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
              {infoMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="mt-2 w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
          >
            {loading
              ? "İşleniyor..."
              : mode === "login"
              ? "Giriş Yap"
              : mode === "register"
              ? "Üye Ol"
              : mode === "business"
              ? "İşletme Hesabı Oluştur"
              : "Şifre Sıfırlama Bağlantısı Gönder"}
          </button>
        </form>
      </div>
    </div>
  );
};

export default AuthModal;
