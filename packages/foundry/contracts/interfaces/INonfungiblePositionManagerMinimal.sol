// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity ^0.8.19;

/// @title Minimal interface for Uniswap V3 Nonfungible Position Manager
/// @notice Used by ArbiRange Vault to mint/burn LP positions and to decrease liquidity and collect tokens/fees.
///         Only the functions and structs required by the Vault are declared here.
interface INonfungiblePositionManagerMinimal {
    /// @param token0,token1 Pool token addresses
    /// @param fee Pool fee tier (e.g. 3000 for 0.3%)
    /// @param tickLower,tickUpper Range bounds (must be valid for the pool's tickSpacing)
    /// @param amount0Desired,amount1Desired Max token amounts to add; actual amounts used may be less
    /// @param amount0Min,amount1Min Slippage bounds; mint reverts if amounts are below these
    struct MintParams {
        address token0;
        address token1;
        uint24 fee;
        int24 tickLower;
        int24 tickUpper;
        uint256 amount0Desired;
        uint256 amount1Desired;
        uint256 amount0Min;
        uint256 amount1Min;
        address recipient;
        uint256 deadline;
    }

    /// @dev Used to add liquidity to an existing position (not used by Vault in v1).
    struct IncreaseLiquidityParams {
        uint256 tokenId;
        uint256 amount0Desired;
        uint256 amount1Desired;
        uint256 amount0Min;
        uint256 amount1Min;
        uint256 deadline;
    }

    /// @dev Used when decreasing or removing liquidity from a position (Vault calls this before burn).
    struct DecreaseLiquidityParams {
        uint256 tokenId;
        uint128 liquidity;
        uint256 amount0Min;
        uint256 amount1Min;
        uint256 deadline;
    }

    /// @dev Used to collect tokens and fees from a position (Vault uses type(uint128).max for amount0Max/amount1Max).
    struct CollectParams {
        uint256 tokenId;
        address recipient;
        uint128 amount0Max;
        uint128 amount1Max;
    }

    /// @notice Returns position data: token0, token1, fee, tickLower, tickUpper, liquidity, fee growth, tokens owed.
    function positions(uint256 tokenId)
        external
        view
        returns (
            uint96 nonce,
            address operator,
            address token0,
            address token1,
            uint24 fee,
            int24 tickLower,
            int24 tickUpper,
            uint128 liquidity,
            uint256 feeGrowthInside0LastX128,
            uint256 feeGrowthInside1LastX128,
            uint128 tokensOwed0,
            uint128 tokensOwed1
        );

    function ownerOf(uint256 tokenId) external view returns (address owner);

    function mint(MintParams calldata params)
        external
        payable
        returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1);

    function increaseLiquidity(IncreaseLiquidityParams calldata params)
        external
        payable
        returns (uint128 liquidity, uint256 amount0, uint256 amount1);

    function decreaseLiquidity(DecreaseLiquidityParams calldata params)
        external
        payable
        returns (uint256 amount0, uint256 amount1);

    function collect(CollectParams calldata params) external payable returns (uint256 amount0, uint256 amount1);

    function burn(uint256 tokenId) external payable;
}
