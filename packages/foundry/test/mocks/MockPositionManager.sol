// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "../../contracts/interfaces/INonfungiblePositionManagerMinimal.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract MockPositionManager is INonfungiblePositionManagerMinimal {
    uint256 nextTokenId = 1;
    mapping(uint256 => address) public ownerOfToken;
    mapping(uint256 => Position) public positionsData;

    struct Position {
        address token0;
        address token1;
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
        uint128 tokensOwed0;
        uint128 tokensOwed1;
    }

    function positions(uint256 tokenId)
        external
        view
        override
        returns (
            uint96 nonce,
            address operator,
            address token0Addr,
            address token1Addr,
            uint24 fee,
            int24 tickLower,
            int24 tickUpper,
            uint128 liquidity,
            uint256 feeGrowthInside0LastX128,
            uint256 feeGrowthInside1LastX128,
            uint128 tokensOwed0,
            uint128 tokensOwed1
        )
    {
        Position storage p = positionsData[tokenId];
        return (
            0,
            address(0),
            p.token0,
            p.token1,
            0,
            p.tickLower,
            p.tickUpper,
            p.liquidity,
            0,
            0,
            p.tokensOwed0,
            p.tokensOwed1
        );
    }

    function ownerOf(uint256 tokenId) external view override returns (address) {
        return ownerOfToken[tokenId];
    }

    function mint(MintParams calldata params)
        external
        payable
        override
        returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)
    {
        tokenId = nextTokenId++;
        ownerOfToken[tokenId] = params.recipient;
        if (params.amount0Desired > 0) {
            IERC20(params.token0).transferFrom(msg.sender, address(this), params.amount0Desired);
        }
        if (params.amount1Desired > 0) {
            IERC20(params.token1).transferFrom(msg.sender, address(this), params.amount1Desired);
        }
        liquidity = uint128(params.amount0Desired + params.amount1Desired);
        amount0 = params.amount0Desired;
        amount1 = params.amount1Desired;
        positionsData[tokenId] = Position({
            token0: params.token0,
            token1: params.token1,
            tickLower: params.tickLower,
            tickUpper: params.tickUpper,
            liquidity: liquidity,
            tokensOwed0: 0,
            tokensOwed1: 0
        });
    }

    function increaseLiquidity(IncreaseLiquidityParams calldata params)
        external
        payable
        override
        returns (uint128 liquidity, uint256 amount0, uint256 amount1)
    {
        revert("mock: not used in basic tests");
    }

    function decreaseLiquidity(DecreaseLiquidityParams calldata params)
        external
        payable
        override
        returns (uint256 amount0, uint256 amount1)
    {
        Position storage p = positionsData[params.tokenId];
        require(p.liquidity >= params.liquidity, "insufficient liquidity");
        p.liquidity -= params.liquidity;
        amount0 = uint256(params.liquidity) / 2;
        amount1 = uint256(params.liquidity) / 2;
        p.tokensOwed0 += uint128(amount0);
        p.tokensOwed1 += uint128(amount1);
    }

    function collect(CollectParams calldata params) external payable override returns (uint256 amount0, uint256 amount1) {
        Position storage p = positionsData[params.tokenId];
        amount0 = p.tokensOwed0 < params.amount0Max ? p.tokensOwed0 : params.amount0Max;
        amount1 = p.tokensOwed1 < params.amount1Max ? p.tokensOwed1 : params.amount1Max;
        p.tokensOwed0 -= uint128(amount0);
        p.tokensOwed1 -= uint128(amount1);
        if (amount0 > 0 && p.token0 != address(0)) IERC20(p.token0).transfer(params.recipient, amount0);
        if (amount1 > 0 && p.token1 != address(0)) IERC20(p.token1).transfer(params.recipient, amount1);
    }

    function burn(uint256 tokenId) external payable override {
        require(positionsData[tokenId].liquidity == 0, "has liquidity");
        delete ownerOfToken[tokenId];
        delete positionsData[tokenId];
    }

    function setPosition(
        uint256 tokenId,
        address _token0,
        address _token1,
        int24 tickLower,
        int24 tickUpper,
        uint128 liquidity
    ) external {
        positionsData[tokenId] = Position({
            token0: _token0,
            token1: _token1,
            tickLower: tickLower,
            tickUpper: tickUpper,
            liquidity: liquidity,
            tokensOwed0: 0,
            tokensOwed1: 0
        });
        ownerOfToken[tokenId] = msg.sender;
    }
}
