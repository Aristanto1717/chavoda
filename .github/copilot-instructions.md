# Chavoda workspace instructions

- Keep identity UID as the primary key; never use a Pi username as Firebase UID.
- Keep gift credits, Pi assets, and withdrawable rewards as separate financial records.
- The backend Admin SDK is the only authority permitted to mutate balances or ledgers.
- Use Firestore transactions and idempotency keys for every future financial operation.
- Never expose API keys, service-account secrets, Pi API credentials, or LiveKit secrets in the frontend.
- Implement Phase 1 foundation before gift and withdrawal features.
- Preserve ledger immutability: correct entries with compensating/reversal entries.
- Store monetary integer amounts and Pi values with explicit precision.
