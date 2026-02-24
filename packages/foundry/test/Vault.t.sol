// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "forge-std/Test.sol";
import "../contracts/Vault.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "./mocks/MockERC20.sol";
import "./mocks/MockPool.sol";
import "./mocks/MockPositionManager.sol";

contract VaultTest is Test {
    Vault public vault;
    MockERC20 public token0;
    MockERC20 public token1;
    MockPool public pool;
    MockPositionManager public positionManager;

    address public admin;
    address public operator;
    address public feeRecipient;
    address public user;

    uint24 constant FEE_TIER = 500; // 0.05%
    int24 constant TICK_LOWER_MIN = -887220;
    int24 constant TICK_UPPER_MAX = 887220;
    int24 constant TICK_LOWER_MAX = 887220;
    int24 constant TICK_UPPER_MIN = -887220;

    function setUp() public {
        admin = makeAddr("admin");
        operator = makeAddr("operator");
        feeRecipient = makeAddr("feeRecipient");
        user = makeAddr("user");

        token0 = new MockERC20("Token0", "TK0", 6);
        token1 = new MockERC20("Token1", "TK1", 18);
        pool = new MockPool();
        pool.setTokens(address(token0), address(token1));
        pool.setFee(FEE_TIER);
        pool.setTickSpacing(60);
        pool.setSlot0(79228162514264337593543950336, 0); // sqrtPrice 1:1 approx

        positionManager = new MockPositionManager();

        vault = new Vault(
            admin,
            operator,
            feeRecipient,
            IUniswapV3Pool(address(pool)),
            INonfungiblePositionManagerMinimal(address(positionManager)),
            IERC20(address(token0)),
            IERC20(address(token1)),
            FEE_TIER,
            "ArbiRange Vault",
            "arVault",
            TICK_LOWER_MIN,
            TICK_UPPER_MAX,
            TICK_LOWER_MAX,
            TICK_UPPER_MIN
        );

        token0.mint(user, 1_000_000 * 1e6);
        token1.mint(user, 1_000_000 * 1e18);
    }

    function test_FirstDeposit_OneToOneShares() public {
        vm.startPrank(user);
        token0.approve(address(vault), 1000 * 1e6);
        uint256 shares = vault.deposit(1000 * 1e6, user);
        vm.stopPrank();
        assertEq(shares, 1000 * 1e6);
        assertEq(vault.balanceOf(user), 1000 * 1e6);
        assertEq(vault.totalAssets(), 1000 * 1e6);
    }

    function test_Withdraw_LimitedToIdleBalance() public {
        vm.startPrank(user);
        token0.approve(address(vault), 1000 * 1e6);
        vault.deposit(1000 * 1e6, user);
        uint256 maxWithdraw = vault.maxWithdraw(user);
        assertEq(maxWithdraw, 1000 * 1e6);
        vault.withdraw(500 * 1e6, user, user);
        assertEq(token0.balanceOf(user), 1_000_000 * 1e6 - 1000 * 1e6 + 500 * 1e6);
        assertEq(vault.idleAssetBalance(), 500 * 1e6);
        vm.stopPrank();
    }

    function test_RevertWhen_WithdrawExceedsIdle() public {
        vm.startPrank(user);
        token0.approve(address(vault), 1000 * 1e6);
        vault.deposit(1000 * 1e6, user);
        vm.expectRevert(Vault.InsufficientAssetBalance.selector);
        vault.withdraw(1001 * 1e6, user, user);
        vm.stopPrank();
    }

    function test_Pause_BlocksDeposit() public {
        vm.prank(admin);
        vault.pause();
        vm.startPrank(user);
        token0.approve(address(vault), 1000 * 1e6);
        vm.expectRevert();
        vault.deposit(1000 * 1e6, user);
        vm.stopPrank();
    }

    function test_Pause_BlocksWithdraw() public {
        vm.startPrank(user);
        token0.approve(address(vault), 1000 * 1e6);
        vault.deposit(1000 * 1e6, user);
        vm.stopPrank();
        vm.prank(admin);
        vault.pause();
        vm.prank(user);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        vault.withdraw(100 * 1e6, user, user);
    }

    function test_Pause_BlocksRebalance() public {
        vm.prank(admin);
        vault.pause();
        vm.prank(operator);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        vault.rebalance(-100, 100, 0, 0, 0);
    }

    function test_Rebalance_MintsPosition() public {
        vm.startPrank(user);
        token0.approve(address(vault), 1000 * 1e6);
        vault.deposit(1000 * 1e6, user);
        vm.stopPrank();
        vm.prank(operator);
        vault.rebalance(-100, 100, 0, 0, 0);
        assertEq(vault.tokenIdPosition(), 1);
    }

    function test_RevertWhen_Rebalance_InvalidTickRange() public {
        vm.prank(operator);
        vm.expectRevert(Vault.InvalidTickRange.selector);
        vault.rebalance(100, -100, 0, 0, 0);
    }

    function test_RevertWhen_Rebalance_ExceedsBounds() public {
        vm.prank(operator);
        vm.expectRevert(Vault.ExceedsTickBounds.selector);
        vault.rebalance(-900000, 100, 0, 0, 0);
    }

    function test_OnlyOperator_CanRebalance() public {
        vm.prank(user);
        vm.expectRevert();
        vault.rebalance(-100, 100, 0, 0, 0);
    }

    function test_OnlyAdmin_CanPause() public {
        vm.prank(user);
        vm.expectRevert();
        vault.pause();
    }

    function test_CollectFees_WhenNoPosition_DoesNotRevert() public {
        vm.prank(operator);
        vault.collectFees();
    }
}
