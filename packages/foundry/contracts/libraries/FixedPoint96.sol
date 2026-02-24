// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity ^0.8.19;

/// @title Fixed-point Q96 constants (Uniswap V3 style)
/// @notice Uniswap V3 uses sqrt(price) encoded as Q64.96 (96 bits of fractional part). Q96 = 2^96.
library FixedPoint96 {
    uint8 internal constant RESOLUTION = 96;
    uint256 internal constant Q96 = 0x1000000000000000000000000;
}
