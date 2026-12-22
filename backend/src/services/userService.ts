import { db, FieldValue } from "../lib/firebaseAdmin.js";

export interface AuthUser {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
}

export interface EnsureUserResult {
  created: boolean;
  uid: string;
}

export async function ensureUserProfile(user: AuthUser): Promise<EnsureUserResult> {
  const userRef = db.collection("users").doc(user.uid);
  const snapshot = await userRef.get();
  const now = FieldValue.serverTimestamp();

  if (snapshot.exists) {
    const existing = snapshot.data() as FirebaseFirestore.DocumentData;
    const batch = db.batch();
    batch.set(
      userRef,
      {
        email: user.email ?? "",
        displayName: user.name ?? "",
        photoURL: user.picture ?? "",
        gender: existing.gender ?? null,
        birthYear: typeof existing.birthYear === "number" ? existing.birthYear : null,
        ageRangePreference: existing.ageRangePreference ?? null,
        genderPreference: existing.genderPreference ?? null,
        bio: typeof existing.bio === "string" ? existing.bio : "",
        isDiscoverable: existing.isDiscoverable !== false,
        updatedAt: now
      },
      { merge: true }
    );

    const walletRef = db.collection("wallets").doc(user.uid);
    const rewardRef = db.collection("rewards").doc(user.uid);
    const [walletSnapshot, rewardSnapshot] = await Promise.all([
      walletRef.get(),
      rewardRef.get()
    ]);

    if (!walletSnapshot.exists) {
      batch.set(walletRef, {
        userId: user.uid,
        giftCredit: 0,
        piAsset: "0",
        withdrawableReward: 0,
        updatedAt: now
      });
    }
    if (!rewardSnapshot.exists) {
      batch.set(rewardRef, {
        userId: user.uid,
        balance: 0,
        updatedAt: now
      });
    }

    await batch.commit();
    return { created: false, uid: user.uid };
  }

  const batch = db.batch();
  batch.set(userRef, {
    uid: user.uid,
    email: user.email ?? "",
    displayName: user.name ?? "",
    photoURL: user.picture ?? "",
    gender: null,
    birthYear: null,
    ageRangePreference: null,
    genderPreference: null,
    bio: "",
    isDiscoverable: true,
    role: "user",
    createdAt: now,
    updatedAt: now
  });
  batch.set(db.collection("wallets").doc(user.uid), {
    userId: user.uid,
    giftCredit: 0,
    piAsset: "0",
    withdrawableReward: 0,
    updatedAt: now
  });
  batch.set(db.collection("rewards").doc(user.uid), {
    userId: user.uid,
    balance: 0,
    updatedAt: now
  });
  await batch.commit();

  return { created: true, uid: user.uid };
}
