# Financial Balance Model

## Source of truth

`wallets/{uid}.withdrawableReward` is the only active withdrawable-reward balance.

The `reward_accounts` collection is retained only for account configuration and metadata:

- `uid`
- `asset`
- `minimumWithdrawal`
- `status`
- `updatedAt`

`reward_accounts` must not contain `rewardAvailable`, `rewardPending`, `withdrawnReward`, `pendingReward`, `availableReward`, or `withdrawnReward`. Reward balances, credits, debits, holds, and refunds are represented only in `wallets.withdrawableReward` and append-only/immutable entries in `ledger`.

Legacy collection `rewards/{uid}.balance` is not used for financial balances and is no longer created by profile initialization.

## Transactions

Reward mutations must update `wallets/{uid}.withdrawableReward` and create the corresponding `ledger` entry in the same Firestore transaction. Withdrawal holds and rejection refunds follow the same rule.

Gift rewards are included in the same Firestore transaction as gift debit/credit and gift ledger entries. The reward ledger idempotency key is `gift-reward:<gift operation id>:credit`, so retries and replayed gift operations cannot award the same reward twice.

There must be no fallback in API response code that reconstructs withdrawable reward from duplicate reward fields.

## Migration

Run `npm run migrate:financial-balances` after deployment to remove legacy duplicate balance fields.

The migration initializes a missing `wallets/{uid}.withdrawableReward` from the canonical wallet fallback `rewardAvailable`, then removes legacy balance fields from:

- `wallets/{uid}`
- `reward_accounts/{uid}`
- `rewards/{uid}`
