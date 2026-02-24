// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "./DeployHelpers.s.sol";
import "../contracts/Vault.sol";
import "../test/mocks/MockERC20.sol";
import "../test/mocks/MockPool.sol";
import "../test/mocks/MockPositionManager.sol";

/**
 * @notice Deploy script for ArbiRange Vault
 * @dev For local Anvil: deploys mocks (MockERC20 x2, MockPool, MockPositionManager) then Vault.
 *      For live networks: set env vars VAULT_POOL, VAULT_POSITION_MANAGER, VAULT_TOKEN0, VAULT_TOKEN1,
 *      and optionally VAULT_ADMIN, VAULT_OPERATOR, VAULT_FEE_RECIPIENT (default: deployer).
 * Example:
 *   yarn deploy --file DeployVault.s.sol
 *   yarn deploy --file DeployVault.s.sol --network arbitrumSepolia
 */
contract DeployVault is ScaffoldETHDeploy {
    uint24 constant FEE_TIER = 500; // 0.05% (e.g. USDC/WETH)
    int24 constant TICK_LOWER_MIN = -887220;
    int24 constant TICK_UPPER_MAX = 887220;
    int24 constant TICK_LOWER_MAX = 887220;
    int24 constant TICK_UPPER_MIN = -887220;

    function run() external ScaffoldEthDeployerRunner {
        address admin = deployer;
        address operator = deployer;
        address feeRecipient = deployer;

        IUniswapV3Pool pool;
        INonfungiblePositionManagerMinimal positionManager;
        IERC20 token0;
        IERC20 token1;

        if (block.chainid == 31337) {
            MockERC20 _token0 = new MockERC20("Mock USDC", "USDC", 6);
            MockERC20 _token1 = new MockERC20("Mock WETH", "WETH", 18);
            _token0.mint(deployer, 10_000_000 * 1e6);
            _token1.mint(deployer, 10_000 * 1e18);

            MockPool _pool = new MockPool();
            _pool.setTokens(address(_token0), address(_token1));
            _pool.setFee(FEE_TIER);
            _pool.setTickSpacing(60);
            _pool.setSlot0(79228162514264337593543950336, 0);

            MockPositionManager _positionManager = new MockPositionManager();

            pool = IUniswapV3Pool(address(_pool));
            positionManager = INonfungiblePositionManagerMinimal(address(_positionManager));
            token0 = IERC20(address(_token0));
            token1 = IERC20(address(_token1));
        } else {
            pool = IUniswapV3Pool(vm.envAddress("VAULT_POOL"));
            positionManager = INonfungiblePositionManagerMinimal(vm.envAddress("VAULT_POSITION_MANAGER"));
            token0 = IERC20(vm.envAddress("VAULT_TOKEN0"));
            token1 = IERC20(vm.envAddress("VAULT_TOKEN1"));
            if (vm.envOr("VAULT_ADMIN", address(0)) != address(0)) admin = vm.envAddress("VAULT_ADMIN");
            if (vm.envOr("VAULT_OPERATOR", address(0)) != address(0)) operator = vm.envAddress("VAULT_OPERATOR");
            if (vm.envOr("VAULT_FEE_RECIPIENT", address(0)) != address(0)) feeRecipient = vm.envAddress("VAULT_FEE_RECIPIENT");
        }

        Vault vault = new Vault(
            admin,
            operator,
            feeRecipient,
            pool,
            positionManager,
            token0,
            token1,
            FEE_TIER,
            "ArbiRange Vault",
            "arVault",
            TICK_LOWER_MIN,
            TICK_UPPER_MAX,
            TICK_LOWER_MAX,
            TICK_UPPER_MIN
        );
    }
}
