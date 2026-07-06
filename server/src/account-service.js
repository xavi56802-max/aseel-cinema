import { db, authAdmin } from "./firebase.js";
import { config } from "./config.js";
import { allocatePublicId, avatarPath, cleanText, hashPassword, INITIAL_BALANCE, maskedEmail, nowUtc, profileView, requireAccount, verifyPassword } from "./model.js";

const DEFAULT_PRIVACY = {
  showOnline: true,
  showLastSeen: true,
  showGameStats: true,
  friendRequests: "everyone",
  messages: "friends",
  coins: "everyone",
  gifts: "everyone"
};
const DEFAULT_SETTINGS = {
  gameSound: true, music: true, giftSound: true, vibration: true, effects: true,
  heavyAnimations: true, notifications: true, language: "ar", theme: "dark",
  fontSize: "medium", imageQuality: "auto"
};

function validateProfile(input = {}) {
  const gender = input.gender === "female" ? "female" : "male";
  const name = cleanText(input.name, 40);
  if (name.length < 2) throw Object.assign(new Error("اكتب اسمًا صحيحًا"), { status:400, code:"INVALID_NAME" });
  const bio = cleanText(input.bio, 160);
  return { name, gender, avatar: avatarPath(input.avatar, gender), bio };
}
function validateGamePassword(password) {
  const value=String(password || "");
  if (value.length < 8 || value.length > 72 || !/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    throw Object.assign(new Error("كلمة المرور يجب أن تحتوي أحرفًا وأرقامًا ولا تقل عن 8 خانات"), {status:400,code:"WEAK_PASSWORD"});
  }
  return value;
}

export async function savePendingAccount(decoded, input) {
  const profile = validateProfile(input);
  const gamePassword = validateGamePassword(input.gamePassword);
  const hash = await hashPassword(gamePassword);
  await db.ref(`pendingAccounts/${decoded.uid}`).set({
    profile,
    gamePasswordHash: hash,
    email: decoded.email || "",
    provider: decoded.firebase?.sign_in_provider || "password",
    createdAt: nowUtc()
  });
  return { ok:true };
}

export async function completeAccount(decoded, input = {}) {
  const existing = await db.ref(`users/${decoded.uid}`).get();
  if (existing.child("profile/publicId").exists()) return accountPayload(decoded.uid, existing.val());

  let pending = (await db.ref(`pendingAccounts/${decoded.uid}`).get()).val();
  const provider = decoded.firebase?.sign_in_provider || "";
  if (provider === "password" && !decoded.email_verified) {
    throw Object.assign(new Error("يجب تأكيد البريد الإلكتروني"), { status:403, code:"EMAIL_NOT_VERIFIED" });
  }
  if (!pending) {
    const profile = validateProfile(input);
    const gamePassword = validateGamePassword(input.gamePassword);
    pending = { profile, gamePasswordHash: await hashPassword(gamePassword), email: decoded.email || "", provider, createdAt: nowUtc() };
  }
  const publicId = await allocatePublicId(decoded.uid);
  const joinedAt = nowUtc();
  const user = {
    profile: {
      uid: decoded.uid,
      publicId,
      ...pending.profile,
      joinedAt,
      online: false,
      lastSeenAt: joinedAt,
      friendCount: 0,
      privacy: DEFAULT_PRIVACY,
      stats: { rounds:0, totalStake:0, totalPayout:0, highestPayout:0 }
    },
    wallet: { balance: INITIAL_BALANCE, initialGrantAt: joinedAt },
    private: { email: decoded.email || pending.email || "", gamePasswordHash: pending.gamePasswordHash, providers: { [provider || "unknown"]: true } },
    settings: DEFAULT_SETTINGS,
    createdAt: joinedAt,
    updatedAt: joinedAt
  };
  const result = await db.ref(`users/${decoded.uid}`).transaction(current => current?.profile?.publicId ? current : user, undefined, false);
  if (!result.committed || !result.snapshot.child("profile/publicId").exists()) throw new Error("تعذر تفعيل الحساب");
  await Promise.all([
    db.ref(`pendingAccounts/${decoded.uid}`).remove(),
    db.ref(`userPublic/${decoded.uid}`).set(user.profile)
  ]);
  return accountPayload(decoded.uid, result.snapshot.val());
}

export function accountPayload(uid, user) {
  return {
    complete: Boolean(user?.profile?.publicId),
    profile: user?.profile ? profileView(user.profile) : null,
    balance: Number(user?.wallet?.balance || 0),
    settings: user?.settings || DEFAULT_SETTINGS,
    privacy: user?.profile?.privacy || DEFAULT_PRIVACY
  };
}

export async function getAccount(uid) { return accountPayload(uid, await requireAccount(uid)); }

export async function loginByPublicId(publicId, password) {
  const id = String(publicId || "").replace(/\D/g, "");
  if (!/^\d{7}$/.test(id)) throw Object.assign(new Error("بيانات الدخول غير صحيحة"), {status:401,code:"INVALID_CREDENTIALS"});
  const uid = (await db.ref(`publicIds/${id}`).get()).val();
  if (!uid) throw Object.assign(new Error("بيانات الدخول غير صحيحة"), {status:401,code:"INVALID_CREDENTIALS"});
  const privateData = (await db.ref(`users/${uid}/private`).get()).val();
  if (!await verifyPassword(String(password || ""), privateData?.gamePasswordHash)) {
    throw Object.assign(new Error("بيانات الدخول غير صحيحة"), {status:401,code:"INVALID_CREDENTIALS"});
  }
  return { customToken: await authAdmin.createCustomToken(uid) };
}

export async function updateGamePassword(decoded, currentPassword, newPassword) {
  const next = validateGamePassword(newPassword);
  const uid = decoded.uid;
  const ref = db.ref(`users/${uid}/private/gamePasswordHash`);
  const currentHash = (await ref.get()).val();
  if (currentPassword) {
    if (!await verifyPassword(String(currentPassword), currentHash)) {
      throw Object.assign(new Error("كلمة المرور الحالية غير صحيحة"), {status:403,code:"WRONG_PASSWORD"});
    }
  } else {
    const authAgeSeconds = Date.now() / 1000 - Number(decoded.auth_time || 0);
    if (!Number.isFinite(authAgeSeconds) || authAgeSeconds > 300) {
      throw Object.assign(new Error("أعد المصادقة ثم حاول مجددًا"), {status:401,code:"REAUTH_REQUIRED"});
    }
  }
  await ref.set(await hashPassword(next));
  return {ok:true};
}

export async function requestResetByPublicId(publicId) {
  const id=String(publicId || "").replace(/\D/g,"");
  const uid=(await db.ref(`publicIds/${id}`).get()).val();
  if (!uid) return {ok:true,message:"إذا كانت البيانات صحيحة فسيصل رابط الاستعادة إلى البريد المرتبط"};
  const user=await authAdmin.getUser(uid);
  if (user.email) {
    await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(config.firebaseWebApiKey)}`, {
      method:"POST", headers:{"content-type":"application/json"},
      body:JSON.stringify({requestType:"PASSWORD_RESET",email:user.email})
    }).catch(()=>{});
  }
  return {ok:true,message:"إذا كانت البيانات صحيحة فسيصل رابط الاستعادة إلى البريد المرتبط",masked:maskedEmail(user.email)};
}

export async function updateProfile(uid, input) {
  const patch = validateProfile(input);
  const ref = db.ref(`users/${uid}/profile`);
  const current=(await ref.get()).val();
  const profile={...current,...patch};
  await Promise.all([ref.update(patch),db.ref(`userPublic/${uid}`).set(profile)]);
  return profileView(profile);
}

export async function updatePreferences(uid, input={}) {
  const allowedSettings=["gameSound","music","giftSound","vibration","effects","heavyAnimations","notifications","language","theme","fontSize","imageQuality"];
  const allowedPrivacy=["showOnline","showLastSeen","showGameStats","friendRequests","messages","coins","gifts"];
  const settings={}, privacy={}, sourceSettings=input.settings||{}, sourcePrivacy=input.privacy||{};
  for (const key of allowedSettings) if (key in sourceSettings) settings[key]=sourceSettings[key];
  for (const key of allowedPrivacy) if (key in sourcePrivacy) privacy[key]=sourcePrivacy[key];
  const updates={};
  for (const [k,v] of Object.entries(settings)) updates[`users/${uid}/settings/${k}`]=v;
  for (const [k,v] of Object.entries(privacy)) { updates[`users/${uid}/profile/privacy/${k}`]=v; updates[`userPublic/${uid}/privacy/${k}`]=v; }
  if (Object.keys(updates).length) await db.ref().update(updates);
  return getAccount(uid);
}
