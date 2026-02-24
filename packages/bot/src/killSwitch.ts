import type { Config } from "./config";
import type { VaultState } from "./reader";
import { type Address, isAddressEqual } from "viem";

export type KillSwitchResult = {
  allowed: boolean;
  reason: string;
};

/**
 * Do not send tx if: vault paused, operator changed, or dry run.
 */
export function checkKillSwitch(
  config: Config,
  vault: VaultState,
  operatorAddress: Address
): KillSwitchResult {
  if (config.dryRun) {
    return { allowed: false, reason: "dry_run" };
  }
  if (vault.paused) {
    return { allowed: false, reason: "vault_paused" };
  }
  if (!isAddressEqual(vault.operator, operatorAddress)) {
    return { allowed: false, reason: "operator_mismatch" };
  }
  return { allowed: true, reason: "ok" };
}
