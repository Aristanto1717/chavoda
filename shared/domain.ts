export type AccountRole = "user" | "moderator" | "admin";
export type AccountStatus = "active" | "suspended" | "disabled";

export interface PiTalkUser {
  uid: string;
  authProvider: "google";
  email: string;
  displayName: string;
  username: string;
  photoURL: string;
  role: AccountRole;
  accountStatus: AccountStatus;
  piLinked: boolean;
}

export interface InternalWallet {
  uid: string;
  walletType: "internal";
  currency: "PI_CREDIT";
  giftCreditBalance: number;
  rewardPending: number;
  rewardAvailable: number;
  rewardWithdrawn: number;
}

export interface RewardAccount {
  uid: string;
  asset: "PI";
  pendingReward: number;
  availableReward: number;
  withdrawnReward: number;
  minimumWithdrawal: number;
}
