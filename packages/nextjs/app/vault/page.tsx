"use client";

import { useEffect, useState } from "react";
import { Address } from "@scaffold-ui/components";
import type { NextPage } from "next";
import { decodeEventLog, formatUnits, parseUnits } from "viem";
import type { Abi } from "viem";
import { useAccount, useBlockNumber, usePublicClient, useReadContract, useWriteContract } from "wagmi";
import {
  useDeployedContractInfo,
  useScaffoldReadContract,
  useScaffoldWriteContract,
  useTargetNetwork,
} from "~~/hooks/scaffold-eth";

const RECENT_BLOCKS = 1000;
const LOCAL_CHAIN_ID = 31337;

const ERC20_APPROVE_ABI = [
  {
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    name: "approve",
    outputs: [{ type: "bool" }],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    name: "allowance",
    outputs: [{ type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "account", type: "address" }],
    name: "balanceOf",
    outputs: [{ type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
] as const;

type RebalanceEv = { args: { tickLower: bigint; tickUpper: bigint } };
type DepositEv = { args: { assets: bigint; shares: bigint } };
type WithdrawEv = { args: { assets: bigint; shares: bigint } };

function useVaultRecentEvents(vaultAddress: `0x${string}` | undefined, abi: Abi | undefined) {
  const { targetNetwork } = useTargetNetwork();
  const chainId = targetNetwork.id;
  const [rebalanceEvents, setRebalanceEvents] = useState<RebalanceEv[]>([]);
  const [depositEvents, setDepositEvents] = useState<DepositEv[]>([]);
  const [withdrawEvents, setWithdrawEvents] = useState<WithdrawEv[]>([]);
  const publicClient = usePublicClient({ chainId });
  const { data: blockNumber } = useBlockNumber({
    chainId,
    watch: chainId === LOCAL_CHAIN_ID,
  });

  useEffect(() => {
    if (!vaultAddress || !abi || !publicClient || blockNumber === undefined) return;
    // Only fetch event history on local chain to avoid RPC overload / "Failed to fetch" on external chains
    if (chainId !== LOCAL_CHAIN_ID) return;
    let cancelled = false;
    const fromBlock = blockNumber - BigInt(RECENT_BLOCKS) > 0n ? blockNumber - BigInt(RECENT_BLOCKS) : 0n;
    const fetchLogs = async () => {
      try {
        const logs = await publicClient.getLogs({
          address: vaultAddress,
          fromBlock,
          toBlock: "latest",
        });
        if (cancelled) return;
        const rebalance: RebalanceEv[] = [];
        const deposit: DepositEv[] = [];
        const withdraw: WithdrawEv[] = [];
        for (const log of logs) {
          try {
            const decoded = decodeEventLog({ abi, data: log.data, topics: log.topics });
            if (decoded.eventName === "Rebalance" && decoded.args)
              rebalance.push({ args: decoded.args as unknown as RebalanceEv["args"] });
            if (decoded.eventName === "Deposit" && decoded.args)
              deposit.push({ args: decoded.args as unknown as DepositEv["args"] });
            if (decoded.eventName === "Withdraw" && decoded.args)
              withdraw.push({ args: decoded.args as unknown as WithdrawEv["args"] });
          } catch {
            // skip unparseable
          }
        }
        setRebalanceEvents(rebalance);
        setDepositEvents(deposit);
        setWithdrawEvents(withdraw);
      } catch {
        if (!cancelled) {
          setRebalanceEvents([]);
          setDepositEvents([]);
          setWithdrawEvents([]);
        }
      }
    };
    fetchLogs();
    return () => {
      cancelled = true;
    };
  }, [vaultAddress, abi, publicClient, blockNumber, chainId]);

  return { rebalanceEvents, depositEvents, withdrawEvents };
}

const VaultDashboard: NextPage = () => {
  const { address: connectedAddress } = useAccount();
  const { data: vaultInfo } = useDeployedContractInfo({ contractName: "Vault" });
  const vaultAddress = vaultInfo?.address;

  const { data: totalAssets } = useScaffoldReadContract({ contractName: "Vault", functionName: "totalAssets" });
  const { data: paused } = useScaffoldReadContract({ contractName: "Vault", functionName: "paused" });
  const { data: operator } = useScaffoldReadContract({ contractName: "Vault", functionName: "operator" });
  const { data: tokenIdPosition } = useScaffoldReadContract({ contractName: "Vault", functionName: "tokenIdPosition" });
  const { data: userShares } = useScaffoldReadContract({
    contractName: "Vault",
    functionName: "balanceOf",
    args: [connectedAddress],
  });
  const { data: idleAssetBalance } = useScaffoldReadContract({
    contractName: "Vault",
    functionName: "idleAssetBalance",
  });
  const { data: assetAddress } = useScaffoldReadContract({
    contractName: "Vault",
    functionName: "asset",
  });

  const { data: allowance } = useReadContract({
    address: assetAddress as `0x${string}` | undefined,
    abi: ERC20_APPROVE_ABI,
    functionName: "allowance",
    args: connectedAddress && vaultAddress ? [connectedAddress, vaultAddress] : undefined,
  });
  const { data: assetBalance } = useReadContract({
    address: assetAddress as `0x${string}` | undefined,
    abi: ERC20_APPROVE_ABI,
    functionName: "balanceOf",
    args: connectedAddress ? [connectedAddress] : undefined,
  });
  const { writeContractAsync: approveAsync, isPending: isApprovePending } = useWriteContract();

  const { rebalanceEvents, depositEvents, withdrawEvents } = useVaultRecentEvents(
    vaultAddress,
    vaultInfo?.abi as Abi | undefined,
  );

  const { writeContractAsync: depositAsync, isPending: isDepositPending } = useScaffoldWriteContract({
    contractName: "Vault",
    disableSimulate: true,
  });
  const { writeContractAsync: withdrawAsync, isPending: isWithdrawPending } = useScaffoldWriteContract({
    contractName: "Vault",
    disableSimulate: true,
  });
  const { writeContractAsync: pauseAsync, isPending: isPausePending } = useScaffoldWriteContract({
    contractName: "Vault",
  });
  const { writeContractAsync: unpauseAsync, isPending: isUnpausePending } = useScaffoldWriteContract({
    contractName: "Vault",
  });

  const [depositAmount, setDepositAmount] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");

  const { targetNetwork } = useTargetNetwork();

  const assetDecimals = 6;
  const totalAssetsFormatted = totalAssets !== undefined ? formatUnits(totalAssets, assetDecimals) : "—";
  const idleFormatted = idleAssetBalance !== undefined ? formatUnits(idleAssetBalance, assetDecimals) : "—";
  const userSharesFormatted = userShares !== undefined ? formatUnits(userShares, assetDecimals) : "—";
  const assetBalanceFormatted = assetBalance !== undefined ? formatUnits(assetBalance, assetDecimals) : "—";

  const allEmpty =
    totalAssets === undefined &&
    idleAssetBalance === undefined &&
    userShares === undefined &&
    assetBalance === undefined;

  if (!vaultAddress) {
    return (
      <div className="flex flex-col items-center justify-center py-12 px-4">
        <h1 className="text-3xl font-bold mb-4">ArbiRange Vault</h1>
        <p className="text-base-content/70">
          Deploy the Vault contract to use this dashboard. Run:{" "}
          <code className="bg-base-300 px-2 py-1 rounded">yarn deploy --file DeployVault.s.sol</code>
        </p>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8 px-4 max-w-5xl">
      <h1 className="text-3xl font-bold mb-6">ArbiRange Vault</h1>

      <div className="text-sm text-base-content/70 mb-4">
        Network: <span className="font-mono">{targetNetwork.name}</span> (id: {targetNetwork.id})
        {vaultAddress && (
          <>
            {" · "}
            Vault: <span className="font-mono">{vaultAddress}</span>
          </>
        )}
      </div>
      {allEmpty && (
        <div className="alert alert-warning mb-6 flex flex-col gap-2">
          <span className="font-semibold">Data not loading</span>
          <span>The RPC is not returning contract data (e.g. chain was reset). Do this:</span>
          <ol className="list-decimal list-inside space-y-1 text-sm">
            <li>
              Keep <code>yarn chain</code> running in a terminal.
            </li>
            <li>
              In another terminal, run:{" "}
              <code className="bg-base-300 px-1 rounded">yarn deploy --file DeployVault.s.sol</code>
            </li>
            <li>Hard refresh this page (Ctrl+Shift+R / Cmd+Shift+R).</li>
            <li>Re-approve and deposit if you want to test again.</li>
          </ol>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2 mb-8">
        <div className="card bg-base-100 shadow-xl">
          <div className="card-body">
            <h2 className="card-title">TVL & Position</h2>
            <p>
              <span className="font-semibold">Total assets:</span> {totalAssetsFormatted}
            </p>
            <p>
              <span className="font-semibold">Idle (withdrawable):</span> {idleFormatted}
            </p>
            <p>
              <span className="font-semibold">Position NFT id:</span>{" "}
              {tokenIdPosition !== undefined ? String(tokenIdPosition) : "—"}
            </p>
            <p>
              <span className="font-semibold">Paused:</span> {paused ? "Yes" : "No"}
            </p>
            <div className="flex items-center gap-1 flex-wrap">
              <span className="font-semibold">Operator:</span> {operator ? <Address address={operator} /> : "—"}
            </div>
          </div>
        </div>

        <div className="card bg-base-100 shadow-xl">
          <div className="card-body">
            <h2 className="card-title">Your position</h2>
            {connectedAddress ? (
              <>
                <p>
                  <span className="font-semibold">Your shares:</span> {userSharesFormatted}
                </p>
                <p>
                  <span className="font-semibold">Your asset balance:</span> {assetBalanceFormatted}
                </p>
                {assetBalance !== undefined && assetBalance === 0n && (
                  <p className="text-sm text-warning mt-1">
                    You have no asset (e.g. USDC) to deposit. On local dev, connect the deployer wallet—it received the
                    mock tokens at deployment.
                  </p>
                )}
                <div className="form-control mt-4">
                  <label className="label">
                    <span className="label-text">Deposit (asset units)</span>
                  </label>
                  <input
                    type="text"
                    className="input input-bordered w-full"
                    value={depositAmount}
                    onChange={e => setDepositAmount(e.target.value)}
                    placeholder="0"
                  />
                  {depositAmount &&
                    (() => {
                      let amount: bigint;
                      try {
                        amount = parseUnits(depositAmount, assetDecimals);
                      } catch {
                        return null;
                      }
                      const needsApproval =
                        assetAddress && vaultAddress && allowance !== undefined && allowance < amount;
                      const insufficientBalance = assetBalance !== undefined && amount > assetBalance;
                      return (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {insufficientBalance && (
                            <span className="text-sm text-warning self-center">
                              Amount exceeds your balance ({assetBalanceFormatted})
                            </span>
                          )}
                          {needsApproval && !insufficientBalance && (
                            <button
                              type="button"
                              className="btn btn-outline btn-primary"
                              disabled={isApprovePending}
                              onClick={async () => {
                                if (!assetAddress || !vaultAddress) return;
                                try {
                                  await approveAsync({
                                    address: assetAddress as `0x${string}`,
                                    abi: ERC20_APPROVE_ABI,
                                    functionName: "approve",
                                    args: [vaultAddress, amount],
                                  });
                                } catch (e) {
                                  console.error(e);
                                }
                              }}
                            >
                              {isApprovePending ? "Approving…" : "Approve asset"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={isDepositPending || !depositAmount || !!needsApproval || !!insufficientBalance}
                            onClick={async () => {
                              if (!depositAmount || !connectedAddress) return;
                              try {
                                await depositAsync({
                                  functionName: "deposit",
                                  args: [amount, connectedAddress],
                                });
                                setDepositAmount("");
                              } catch (e) {
                                console.error(e);
                              }
                            }}
                          >
                            {isDepositPending ? "Depositing…" : "Deposit"}
                          </button>
                        </div>
                      );
                    })()}
                  {!depositAmount && (
                    <button type="button" className="btn btn-primary mt-2" disabled>
                      Deposit
                    </button>
                  )}
                </div>
                <div className="form-control mt-4">
                  <label className="label">
                    <span className="label-text">Withdraw (asset units)</span>
                  </label>
                  <input
                    type="text"
                    className="input input-bordered w-full"
                    value={withdrawAmount}
                    onChange={e => setWithdrawAmount(e.target.value)}
                    placeholder="0"
                  />
                  <p className="text-sm text-base-content/70 mt-1">
                    Withdraw is limited to idle balance. Request a rebalance if needed.
                  </p>
                  <button
                    className="btn btn-secondary mt-2"
                    disabled={isWithdrawPending || !withdrawAmount}
                    onClick={async () => {
                      if (!withdrawAmount || !connectedAddress) return;
                      try {
                        const amount = parseUnits(withdrawAmount, assetDecimals);
                        await withdrawAsync({
                          functionName: "withdraw",
                          args: [amount, connectedAddress, connectedAddress],
                        });
                        setWithdrawAmount("");
                      } catch (e) {
                        console.error(e);
                      }
                    }}
                  >
                    {isWithdrawPending ? "Withdrawing…" : "Withdraw"}
                  </button>
                </div>
              </>
            ) : (
              <p className="text-base-content/70">Connect your wallet to deposit or withdraw.</p>
            )}
          </div>
        </div>
      </div>

      <div className="card bg-base-100 shadow-xl mb-8">
        <div className="card-body">
          <h2 className="card-title">Admin</h2>
          <p className="text-sm text-base-content/70">
            Pause / unpause (admin only). Operator can rebalance; only admin can pause.
          </p>
          <div className="flex gap-2 mt-2">
            <button
              className="btn btn-warning btn-sm"
              disabled={isPausePending || paused}
              onClick={async () => {
                try {
                  await pauseAsync({ functionName: "pause" });
                } catch (e) {
                  console.error(e);
                }
              }}
            >
              {isPausePending ? "…" : "Pause"}
            </button>
            <button
              className="btn btn-success btn-sm"
              disabled={isUnpausePending || !paused}
              onClick={async () => {
                try {
                  await unpauseAsync({ functionName: "unpause" });
                } catch (e) {
                  console.error(e);
                }
              }}
            >
              {isUnpausePending ? "…" : "Unpause"}
            </button>
          </div>
        </div>
      </div>

      <div className="card bg-base-100 shadow-xl">
        <div className="card-body">
          <h2 className="card-title">Recent events</h2>
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {rebalanceEvents
                  ?.slice(-5)
                  .reverse()
                  .map((ev, i) => (
                    <tr key={`rebalance-${i}`}>
                      <td>Rebalance</td>
                      <td className="font-mono text-xs">
                        tickLower={String(ev.args.tickLower)} tickUpper={String(ev.args.tickUpper)}
                      </td>
                    </tr>
                  ))}
                {depositEvents
                  ?.slice(-5)
                  .reverse()
                  .map((ev, i) => (
                    <tr key={`deposit-${i}`}>
                      <td>Deposit</td>
                      <td className="font-mono text-xs">
                        assets={String(ev.args.assets)} shares={String(ev.args.shares)}
                      </td>
                    </tr>
                  ))}
                {withdrawEvents
                  ?.slice(-5)
                  .reverse()
                  .map((ev, i) => (
                    <tr key={`withdraw-${i}`}>
                      <td>Withdraw</td>
                      <td className="font-mono text-xs">
                        assets={String(ev.args.assets)} shares={String(ev.args.shares)}
                      </td>
                    </tr>
                  ))}
                {!rebalanceEvents?.length && !depositEvents?.length && !withdrawEvents?.length && (
                  <tr>
                    <td colSpan={2} className="text-base-content/70">
                      No events yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VaultDashboard;
