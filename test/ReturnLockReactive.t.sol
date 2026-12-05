// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";
import {RentalVault} from "../src/RentalVault.sol";
import {ReturnLockReactive} from "../src/ReturnLockReactive.sol";

/// @dev Stands in for Reactive Network's system contract at 0x8888...8888.
contract MockSystem {
    uint256 public subscriptions;
    ISystemContract.CallbackConfiguration_V_1_0[] internal _calls;

    receive() external payable {}
    function debt(address) external pure returns (uint256) { return 0; }
    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external { subscriptions++; }
    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory c) external { _calls.push(c); }
    function callCount() external view returns (uint256) { return _calls.length; }
    function callAt(uint256 i) external view returns (ISystemContract.CallbackConfiguration_V_1_0 memory) { return _calls[i]; }
}

/// @dev Plays the Callback Proxy on the origin chain.
contract MockProxy {
    receive() external payable {}
    function debt(address) external pure returns (uint256) { return 0; }
}

/// End-to-end loop in one EVM: vault event -> reactive contract -> cron tick -> callback -> payout.
contract ReturnLockReactiveTest is Test {
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address constant CRON_SOURCE = 0x0000000000000000000000000000000000fffFfF;
    uint256 constant CRON100 = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70;
    uint256 constant ORIGIN = 84532;

    MockSystem sys;
    MockProxy proxy;
    RentalVault vault;
    ReturnLockReactive rx;
    address renter = makeAddr("renter");
    address lender = makeAddr("lender");

    function setUp() public {
        vm.etch(SYSTEM, address(new MockSystem()).code);
        sys = MockSystem(payable(SYSTEM));
        proxy = new MockProxy();
        vault = new RentalVault(IPayable(payable(address(proxy))));
        rx = new ReturnLockReactive(ORIGIN, address(vault), CRON100);
        vault.setReactive(address(rx));
        vm.deal(renter, 10 ether);
    }

    // ---- helpers that play Reactive Network's part

    /// Forwards every vault log recorded since the last call to the reactive contract.
    function _relayVaultLogs() internal {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(vault)) continue;
            IReactive.LogRecord memory rec;
            rec.chainId = ORIGIN;
            rec.contractAddress = address(vault);
            rec.topic0 = uint256(logs[i].topics[0]);
            if (logs[i].topics.length > 1) rec.topic1 = uint256(logs[i].topics[1]);
            rec.data = logs[i].data;
            vm.prank(SYSTEM);
            rx.react(rec);
        }
    }

    function _cronTick() internal {
        IReactive.LogRecord memory rec;
        rec.chainId = 5318007;
        rec.contractAddress = CRON_SOURCE;
        rec.topic0 = CRON100;
        vm.prank(SYSTEM);
        rx.react(rec);
    }

    /// Delivers callback i the way the proxy does: first argument replaced by the reactive contract's address.
    function _deliver(uint256 i) internal {
        ISystemContract.CallbackConfiguration_V_1_0 memory c = sys.callAt(i);
        assertEq(c.chainId, ORIGIN);
        assertEq(c.recipient, address(vault));
        bytes memory p = c.payload;
        bytes32 sender = bytes32(uint256(uint160(address(rx))));
        assembly { mstore(add(p, 36), sender) }
        vm.prank(address(proxy));
        (bool ok,) = address(vault).call(p);
        assertTrue(ok);
    }

    function _open(uint64 window) internal returns (uint256 id) {
        vm.recordLogs();
        vm.prank(renter);
        id = vault.openRental{value: 1 ether}(lender, uint64(block.timestamp + 1 hours), window);
        _relayVaultLogs();
    }

    // ---- tests

    function test_subscribesToVaultEventsAndCron() public view {
        assertEq(sys.subscriptions(), 5);
    }

    function test_onlySystemCanCallReact() public {
        IReactive.LogRecord memory rec;
        vm.expectRevert();
        rx.react(rec);
    }

    function test_tracksOpenedRental() public {
        uint256 id = _open(300);
        assertEq(rx.openCount(), 1);
        assertEq(rx.dueAt(id), block.timestamp + 1 hours + 300);
    }

    function test_noCallbackBeforeDeadline() public {
        _open(300);
        _cronTick();
        assertEq(sys.callCount(), 0);
    }

    function test_fullLoop_ownerSilent_renterRefunded() public {
        uint256 id = _open(300);
        vm.warp(block.timestamp + 1 hours + 301);

        _cronTick();
        assertEq(sys.callCount(), 1);

        vm.recordLogs();
        _deliver(0);
        assertEq(renter.balance, 10 ether);

        _relayVaultLogs(); // RentalClosed reaches the reactive contract
        assertEq(rx.openCount(), 0);
        assertEq(rx.dueAt(id), 0);
    }

    function test_fullLoop_renterSilentOnClaim_claimPaid() public {
        uint256 id = _open(300);
        vm.recordLogs();
        vm.prank(lender);
        vault.claimDamage(id, 0.3 ether);
        _relayVaultLogs();
        assertEq(rx.dueAt(id), block.timestamp + 300);

        vm.warp(block.timestamp + 301);
        _cronTick();
        _deliver(0);
        assertEq(lender.balance, 0.3 ether);
        assertEq(renter.balance, 9.7 ether);
    }

    function test_noDuplicateRequestUntilRetryWindow() public {
        _open(300);
        vm.warp(block.timestamp + 1 hours + 301);
        _cronTick();
        _cronTick();
        assertEq(sys.callCount(), 1);
        vm.warp(block.timestamp + rx.RETRY_AFTER() + 1);
        _cronTick();
        assertEq(sys.callCount(), 2);
    }

    function test_confirmedReturnStopsTracking() public {
        uint256 id = _open(300);
        vm.recordLogs();
        vm.prank(lender);
        vault.markReturned(id);
        _relayVaultLogs();
        assertEq(rx.openCount(), 0);
        vm.warp(block.timestamp + 2 hours);
        _cronTick();
        assertEq(sys.callCount(), 0);
    }

    function test_ignoresLogsFromOtherContracts() public {
        IReactive.LogRecord memory rec;
        rec.chainId = ORIGIN;
        rec.contractAddress = makeAddr("impostor");
        rec.topic0 = uint256(keccak256("RentalOpened(uint256,address,address,uint256,uint64,uint64)"));
        rec.topic1 = 99;
        rec.data = abi.encode(uint256(1), uint64(1), uint64(1));
        vm.prank(SYSTEM);
        rx.react(rec);
        assertEq(rx.openCount(), 0);
    }
}
