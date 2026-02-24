// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@uniswap/v3-core/contracts/interfaces/IUniswapV3Pool.sol";
import "./libraries/TickMath.sol";
import "./interfaces/INonfungiblePositionManagerMinimal.sol";
import "./libraries/LiquidityAmounts.sol";

/// @title ArbiRange Vault — ERC-4626 style vault with Uniswap V3 LP managed by Operator
/// @notice Asset = token0 (e.g. USDC). Users deposit/withdraw in token0. Withdraw v1 is limited to idle asset balance
///         (no withdrawal from LP without a prior rebalance to free tokens). The Operator (bot) calls rebalance()
///         to move idle tokens into a concentrated LP range or to recenter the range.
contract Vault is AccessControl, ReentrancyGuard, Pausable, ERC20 {
    using SafeERC20 for IERC20;

    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");

    // --- Uniswap V3 ---
    IUniswapV3Pool public immutable pool;
    INonfungiblePositionManagerMinimal public immutable positionManager;
    /// @dev NFT token ID of the current LP position; 0 means no position (all idle).
    uint256 public tokenIdPosition;
    IERC20 public immutable token0;
    IERC20 public immutable token1;
    uint24 public immutable feeTier;

    /// @dev Admin-configurable bounds for rebalance tick range (operator cannot exceed these).
    int24 public tickLowerMin;
    int24 public tickUpperMax;
    int24 public tickLowerMax;
    int24 public tickUpperMin;

    /// @dev Operator address (bot); must match OPERATOR_ROLE. Stored for easy off-chain checks.
    address public operator;
    address public feeRecipient;

    /// @notice ERC-4626 asset (token0). Deposit/withdraw are in this token.
    IERC20 public immutable asset;

    uint8 private _decimals;

    // --- Events ---
    event Deposit(address indexed sender, address indexed owner, uint256 assets, uint256 shares);
    event Withdraw(
        address indexed sender,
        address indexed receiver,
        address indexed owner,
        uint256 assets,
        uint256 shares
    );
    event Rebalance(
        int24 tickLower,
        int24 tickUpper,
        uint128 liquidity,
        uint256 amount0,
        uint256 amount1
    );
    event FeesCollected(uint256 amount0, uint256 amount1);
    event OperatorSet(address indexed previousOperator, address indexed newOperator);
    event FeeRecipientSet(address indexed previousRecipient, address indexed newRecipient);
    event RebalanceBoundsSet(int24 tickLowerMin, int24 tickUpperMax, int24 tickLowerMax, int24 tickUpperMin);

    // --- Errors ---
    error InvalidTickRange();
    error ExceedsTickBounds();
    error InsufficientAssetBalance();
    error ZeroAddress();

    /// @notice Deploy the vault with admin, operator, pool, tokens, and tick bounds. Admin and operator must be non-zero.
    constructor(
        address _admin,
        address _operator,
        address _feeRecipient,
        IUniswapV3Pool _pool,
        INonfungiblePositionManagerMinimal _positionManager,
        IERC20 _token0,
        IERC20 _token1,
        uint24 _feeTier,
        string memory _name,
        string memory _symbol,
        int24 _tickLowerMin,
        int24 _tickUpperMax,
        int24 _tickLowerMax,
        int24 _tickUpperMin
    ) ERC20(_name, _symbol) {
        if (_admin == address(0) || _operator == address(0) || _feeRecipient == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(OPERATOR_ROLE, _operator);
        operator = _operator;
        feeRecipient = _feeRecipient;
        pool = _pool;
        positionManager = _positionManager;
        token0 = _token0;
        token1 = _token1;
        feeTier = _feeTier;
        asset = _token0;
        _decimals = _tryDecimals(_token0);
        tickLowerMin = _tickLowerMin;
        tickUpperMax = _tickUpperMax;
        tickLowerMax = _tickLowerMax;
        tickUpperMin = _tickUpperMin;
    }

    function _tryDecimals(IERC20 token) private view returns (uint8) {
        (bool ok, bytes memory data) = address(token).staticcall(abi.encodeWithSignature("decimals()"));
        if (ok && data.length >= 32) {
            uint8 d = abi.decode(data, (uint8));
            if (d <= 18) return d;
        }
        return 18;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    /// @notice Total assets in token0 terms: idle token0 balance plus the value of the LP position (and any tokens owed) in token0.
    function totalAssets() public view returns (uint256) {
        uint256 balance0 = token0.balanceOf(address(this));
        if (tokenIdPosition == 0) return balance0;
        (
            ,
            ,
            ,
            ,
            ,
            int24 tickLower,
            int24 tickUpper,
            uint128 liquidity,
            ,
            ,
            uint128 tokensOwed0,
            uint128 tokensOwed1
        ) = positionManager.positions(tokenIdPosition);
        if (liquidity == 0) return balance0 + tokensOwed0 + _valueInToken0Safe(tokensOwed1);
        (uint160 sqrtPriceX96, , , , , , ) = pool.slot0();
        // Value of position in token0: amounts at current price + uncollected fees in token0 terms
        uint160 sqrtRatioALower = TickMath.getSqrtRatioAtTick(tickLower);
        uint160 sqrtRatioBUpper = TickMath.getSqrtRatioAtTick(tickUpper);
        (uint256 amount0, uint256 amount1) = LiquidityAmounts.getAmountsForLiquidity(
            sqrtPriceX96,
            sqrtRatioALower,
            sqrtRatioBUpper,
            liquidity
        );
        return balance0 + amount0 + tokensOwed0 + _valueInToken0Safe(uint256(amount1) + tokensOwed1);
    }

    /// @notice Idle token0 balance held by the vault (withdrawable without a rebalance).
    function idleAssetBalance() public view returns (uint256) {
        return token0.balanceOf(address(this));
    }

    /// @dev Converts a token1 amount to token0 terms using the pool's current sqrt price (price = (sqrtPriceX96/2^96)^2).
    function _valueInToken0Safe(uint256 amount1) internal view returns (uint256) {
        if (amount1 == 0) return 0;
        (uint160 sqrtPriceX96, , , , , , ) = pool.slot0();
        return (amount1 * uint256(sqrtPriceX96) / (1 << 96)) * uint256(sqrtPriceX96) / (1 << 96);
    }

    /// @notice ERC-4626: shares from assets using current totalAssets and totalSupply.
    function _convertToShares(uint256 assets, uint256 totalAssets_, uint256 totalSupply_) internal view returns (uint256) {
        if (totalSupply_ == 0) return assets;
        return (assets * totalSupply_) / totalAssets_;
    }

    /// @notice ERC-4626: assets from shares using current totalAssets and totalSupply.
    function _convertToAssets(uint256 shares, uint256 totalAssets_, uint256 totalSupply_) internal view returns (uint256) {
        if (totalSupply_ == 0) return shares;
        return (shares * totalAssets_) / totalSupply_;
    }

    /// @notice Deposit token0 and receive vault shares. Receiver gets the minted shares.
    function deposit(uint256 assets, address receiver) external nonReentrant whenNotPaused returns (uint256 shares) {
        uint256 totalSupply_ = totalSupply();
        uint256 totalAssets_ = totalAssets();
        if (totalSupply_ == 0) {
            shares = assets;
        } else {
            shares = _convertToShares(assets, totalAssets_, totalSupply_);
        }
        if (receiver == address(0)) receiver = msg.sender;
        token0.safeTransferFrom(msg.sender, address(this), assets);
        _mint(receiver, shares);
        emit Deposit(msg.sender, receiver, assets, shares);
        return shares;
    }

    /// @notice Withdraw up to maxWithdraw(owner) token0 to receiver, burning owner's shares. Requires allowance if caller != owner.
    function withdraw(uint256 assets, address receiver, address owner) external nonReentrant whenNotPaused returns (uint256 shares) {
        uint256 maxWithdraw_ = maxWithdraw(owner);
        if (assets > maxWithdraw_) revert InsufficientAssetBalance();
        uint256 totalSupply_ = totalSupply();
        uint256 totalAssets_ = totalAssets();
        shares = totalSupply_ == 0 ? assets : (assets * totalSupply_ + totalAssets_ - 1) / totalAssets_;
        if (msg.sender != owner) {
            _spendAllowance(owner, msg.sender, shares);
        }
        if (receiver == address(0)) receiver = msg.sender;
        _burn(owner, shares);
        token0.safeTransfer(receiver, assets);
        emit Withdraw(msg.sender, receiver, owner, assets, shares);
        return shares;
    }

    /// @notice Redeem shares for token0 (up to idle balance). Requires allowance if caller != owner. Reverts if assets > idle.
    function redeem(uint256 shares, address receiver, address owner) external nonReentrant whenNotPaused returns (uint256 assets) {
        uint256 maxRedeem_ = maxRedeem(owner);
        if (shares > maxRedeem_) revert InsufficientAssetBalance();
        uint256 totalSupply_ = totalSupply();
        uint256 totalAssets_ = totalAssets();
        assets = _convertToAssets(shares, totalAssets_, totalSupply_);
        if (assets > idleAssetBalance()) revert InsufficientAssetBalance();
        if (msg.sender != owner) {
            _spendAllowance(owner, msg.sender, shares);
        }
        if (receiver == address(0)) receiver = msg.sender;
        _burn(owner, shares);
        token0.safeTransfer(receiver, assets);
        emit Withdraw(msg.sender, receiver, owner, assets, shares);
        return assets;
    }

    /// @notice Maximum token0 that can be withdrawn: equals idle token0 (v1 does not withdraw from LP without a rebalance).
    function maxWithdraw(address) public view returns (uint256) {
        return idleAssetBalance();
    }

    /// @notice Maximum shares that can be redeemed such that the corresponding assets do not exceed idle (maxWithdraw).
    function maxRedeem(address owner) public view returns (uint256) {
        uint256 supply = balanceOf(owner);
        if (supply == 0) return 0;
        uint256 assets = maxWithdraw(owner);
        if (assets == 0) return 0;
        uint256 totalSupply_ = totalSupply();
        uint256 totalAssets_ = totalAssets();
        if (totalSupply_ == 0) return 0;
        uint256 maxSharesFromIdle = (assets * totalSupply_ + totalAssets_ - 1) / totalAssets_;
        return supply < maxSharesFromIdle ? supply : maxSharesFromIdle;
    }

    /// @notice Pause deposits, withdrawals, and rebalances. Admin only.
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    /// @notice Unpause. Admin only.
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /// @notice Set a new operator (bot). Revokes OPERATOR_ROLE from previous, grants to new. Admin only.
    function setOperator(address newOperator) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newOperator == address(0)) revert ZeroAddress();
        address prev = operator;
        _revokeRole(OPERATOR_ROLE, prev);
        _grantRole(OPERATOR_ROLE, newOperator);
        operator = newOperator;
        emit OperatorSet(prev, newOperator);
    }

    /// @notice Set address that receives collected LP fees. Admin only.
    function setFeeRecipient(address newRecipient) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newRecipient == address(0)) revert ZeroAddress();
        address prev = feeRecipient;
        feeRecipient = newRecipient;
        emit FeeRecipientSet(prev, newRecipient);
    }

    /// @notice Set allowed tick bounds for rebalance (operator cannot set tickLower/tickUpper outside these). Admin only.
    function setRebalanceBounds(int24 _tickLowerMin, int24 _tickUpperMax, int24 _tickLowerMax, int24 _tickUpperMin)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        tickLowerMin = _tickLowerMin;
        tickUpperMax = _tickUpperMax;
        tickLowerMax = _tickLowerMax;
        tickUpperMin = _tickUpperMin;
        emit RebalanceBoundsSet(_tickLowerMin, _tickUpperMax, _tickLowerMax, _tickUpperMin);
    }

    /// @notice Operator rebalances: (1) decrease and collect existing LP position if any, then burn the NFT; (2) mint a new
    ///         position with all current idle token0/token1 using the given tick range. The liquidity parameter is not used;
    ///         the vault mints with amount0Desired/amount1Desired equal to its token balances. amount0Min/amount1Min are
    ///         passed through to the position manager mint.
    function rebalance(
        int24 tickLower,
        int24 tickUpper,
        uint128 liquidity,
        uint256 amount0Min,
        uint256 amount1Min
    ) external nonReentrant whenNotPaused onlyRole(OPERATOR_ROLE) {
        if (tickLower >= tickUpper) revert InvalidTickRange();
        if (tickLower < tickLowerMin || tickLower > tickLowerMax || tickUpper < tickUpperMin || tickUpper > tickUpperMax) {
            revert ExceedsTickBounds();
        }

        uint256 amount0;
        uint256 amount1;

        // Decrease liquidity, collect tokens and fees, then burn the old position NFT.
        if (tokenIdPosition != 0) {
            (, , , , , , , uint128 existingLiquidity, , , , ) = positionManager.positions(tokenIdPosition);
            if (existingLiquidity > 0) {
                positionManager.decreaseLiquidity(
                    INonfungiblePositionManagerMinimal.DecreaseLiquidityParams({
                        tokenId: tokenIdPosition,
                        liquidity: existingLiquidity,
                        amount0Min: 0,
                        amount1Min: 0,
                        deadline: block.timestamp
                    })
                );
            }
            positionManager.collect(
                INonfungiblePositionManagerMinimal.CollectParams({
                    tokenId: tokenIdPosition,
                    recipient: address(this),
                    amount0Max: type(uint128).max,
                    amount1Max: type(uint128).max
                })
            );
            positionManager.burn(tokenIdPosition);
            tokenIdPosition = 0;
        }

        // Mint new position with full idle balance (liquidity param is ignored).
        token0.forceApprove(address(positionManager), type(uint256).max);
        token1.forceApprove(address(positionManager), type(uint256).max);

        uint256 bal0 = token0.balanceOf(address(this));
        uint256 bal1 = token1.balanceOf(address(this));

        if (bal0 > 0 || bal1 > 0) {
            (uint256 tokenId, uint128 liq, uint256 a0, uint256 a1) = positionManager.mint(
                    INonfungiblePositionManagerMinimal.MintParams({
                        token0: address(token0),
                        token1: address(token1),
                        fee: feeTier,
                        tickLower: tickLower,
                        tickUpper: tickUpper,
                        amount0Desired: bal0,
                        amount1Desired: bal1,
                        amount0Min: amount0Min,
                        amount1Min: amount1Min,
                        recipient: address(this),
                        deadline: block.timestamp
                    })
                );
            tokenIdPosition = tokenId;
            amount0 = a0;
            amount1 = a1;
        }

        token0.forceApprove(address(positionManager), 0);
        token1.forceApprove(address(positionManager), 0);

        emit Rebalance(tickLower, tickUpper, liquidity, amount0, amount1);
    }

    /// @notice Collect accrued fees from the current LP position and send them to feeRecipient (if set). Operator only.
    function collectFees() external nonReentrant whenNotPaused onlyRole(OPERATOR_ROLE) {
        if (tokenIdPosition == 0) return;
        (uint256 amount0, uint256 amount1) = positionManager.collect(
            INonfungiblePositionManagerMinimal.CollectParams({
                tokenId: tokenIdPosition,
                recipient: address(this),
                amount0Max: type(uint128).max,
                amount1Max: type(uint128).max
            })
        );
        if (feeRecipient != address(0)) {
            if (amount0 > 0) token0.safeTransfer(feeRecipient, amount0);
            if (amount1 > 0) token1.safeTransfer(feeRecipient, amount1);
        }
        emit FeesCollected(amount0, amount1);
    }
}
