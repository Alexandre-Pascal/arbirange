/**
 * Kill-switch checks before sending a rebalance transaction.
 * Ensures we never send when: dry run is on, vault is paused, or the bot wallet
 * is not the current operator (e.g. after an operator rotation).
 */
import type { Config } from "./config";
import type { VaultState } from "./reader";
import { type Address, isAddressEqual } from "viem";

export type KillSwitchResult = {
  /** If false, the bot must not send the rebalance tx. */
  allowed: boolean;
  /** Short reason code for logging (e.g. "dry_run", "vault_paused"). */
  reason: string;
};

/**
 * Returns whether the bot is allowed to send a rebalance tx.
 * Disallows when: dry run, vault paused, or operator address mismatch.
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
