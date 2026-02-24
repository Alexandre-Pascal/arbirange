// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@uniswap/v3-core/contracts/interfaces/IUniswapV3Pool.sol";

contract MockPool is IUniswapV3Pool {
    uint160 public sqrtPriceX96 = 79228162514264337593543950336; // 1:1 approx
    int24 public tick;
    address public override token0;
    address public override token1;
    uint24 public override fee;
    int24 public override tickSpacing;

    function setSlot0(uint160 _sqrtPriceX96, int24 _tick) external {
        sqrtPriceX96 = _sqrtPriceX96;
        tick = _tick;
    }

    function setTokens(address _token0, address _token1) external {
        token0 = _token0;
        token1 = _token1;
    }

    function setFee(uint24 _fee) external {
        fee = _fee;
    }

    function setTickSpacing(int24 _tickSpacing) external {
        tickSpacing = _tickSpacing;
    }

    function slot0()
        external
        view
        override
        returns (
            uint160,
            int24,
            uint16,
            uint16,
            uint16,
            uint8,
            bool
        )
    {
        return (sqrtPriceX96, tick, 0, 0, 0, 0, true);
    }

    function liquidity() external pure override returns (uint128) {
        return 0;
    }

    function factory() external pure override returns (address) {
        return address(0);
    }

    function maxLiquidityPerTick() external pure override returns (uint128) {
        return 0;
    }

    function feeGrowthGlobal0X128() external pure override returns (uint256) {
        return 0;
    }

    function feeGrowthGlobal1X128() external pure override returns (uint256) {
        return 0;
    }

    function protocolFees() external pure override returns (uint128, uint128) {
        return (0, 0);
    }

    function ticks(int24) external pure override returns (uint128, int128, uint256, uint256, int56, uint160, uint32, bool) {
        return (0, 0, 0, 0, 0, 0, 0, false);
    }

    function tickBitmap(int16) external pure override returns (uint256) {
        return 0;
    }

    function positions(bytes32) external pure override returns (uint128, uint256, uint256, uint128, uint128) {
        return (0, 0, 0, 0, 0);
    }

    function observations(uint256) external pure override returns (uint32, int56, uint160, bool) {
        return (0, 0, 0, false);
    }

    function observe(uint32[] calldata) external pure override returns (int56[] memory, uint160[] memory) {
        revert("not implemented");
    }

    function snapshotCumulativesInside(int24, int24)
        external
        pure
        override
        returns (int56 tickCumulativeInside, uint160 secondsPerLiquidityInsideX128, uint32 secondsInside)
    {
        return (0, 0, 0);
    }

    function increaseObservationCardinalityNext(uint16) external pure override {}

    function initialize(uint160) external pure override {}

    function mint(address, int24, int24, uint128, bytes calldata) external pure override returns (uint256, uint256) {
        revert("not implemented");
    }

    function collect(
        address,
        int24,
        int24,
        uint128,
        uint128
    ) external pure override returns (uint128, uint128) {
        revert("not implemented");
    }

    function burn(int24, int24, uint128) external pure override returns (uint256, uint256) {
        revert("not implemented");
    }

    function swap(
        address,
        bool,
        int256,
        uint160,
        bytes calldata
    ) external pure override returns (int256, int256) {
        revert("not implemented");
    }

    function flash(address, uint256, uint256, bytes calldata) external pure override {}

    function setFeeProtocol(uint8, uint8) external pure override {}

    function collectProtocol(address, uint128, uint128) external pure override returns (uint128, uint128) {
        revert("not implemented");
    }
}
