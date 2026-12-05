// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test} from "forge-std/Test.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {RentalVault} from "../src/RentalVault.sol";

contract MockProxy {
    uint256 public owedDebt;
    receive() external payable {}
    function debt(address) external view returns (uint256) { return owedDebt; }
    function setDebt(uint256 d) external { owedDebt = d; }
}

contract RentalVaultTest is Test {
    RentalVault v;
    MockProxy proxy;
    address rvm = makeAddr("reactive");
    address renter = makeAddr("renter");
    address lender = makeAddr("lender");
    uint64 constant WINDOW = 300;

    function setUp() public {
        proxy = new MockProxy();
        v = new RentalVault(IPayable(payable(address(proxy))));
        v.setReactive(rvm);
        vm.deal(renter, 10 ether);
    }

    function _open() internal returns (uint256) {
        vm.prank(renter);
        return v.openRental{value: 1 ether}(lender, uint64(block.timestamp + 1 hours), WINDOW);
    }

    function _settle(uint256 id) internal {
        vm.prank(address(proxy));
        v.settleDue(rvm, id);
    }

    function _status(uint256 id) internal view returns (RentalVault.Status s) {
        (,,,,,,, s) = v.rentals(id);
    }

    function test_markReturnedRefundsRenter() public {
        uint256 id = _open();
        vm.prank(lender);
        v.markReturned(id);
        assertEq(renter.balance, 10 ether);
        assertEq(v.totalLocked(), 0);
        assertTrue(_status(id) == RentalVault.Status.Closed);
    }

    function test_ownerSilenceRefundsRenter() public {
        uint256 id = _open();
        vm.warp(block.timestamp + 1 hours + WINDOW + 1);
        _settle(id);
        assertEq(renter.balance, 10 ether);
        assertEq(lender.balance, 0);
    }

    function test_claimAcceptedByRenter() public {
        uint256 id = _open();
        vm.prank(lender);
        v.claimDamage(id, 0.4 ether);
        vm.prank(renter);
        v.acceptClaim(id);
        assertEq(lender.balance, 0.4 ether);
        assertEq(renter.balance, 9.6 ether);
    }

    function test_renterSilenceAcceptsClaim() public {
        uint256 id = _open();
        vm.prank(lender);
        v.claimDamage(id, 0.4 ether);
        vm.warp(block.timestamp + WINDOW + 1);
        _settle(id);
        assertEq(lender.balance, 0.4 ether);
        assertEq(renter.balance, 9.6 ether);
    }

    function test_unresolvedDisputeSplitsClaim() public {
        uint256 id = _open();
        vm.prank(lender);
        v.claimDamage(id, 0.4 ether);
        vm.prank(renter);
        v.disputeClaim(id);
        vm.warp(block.timestamp + WINDOW + 1);
        _settle(id);
        assertEq(lender.balance, 0.2 ether);
        assertEq(renter.balance, 9.8 ether);
    }

    function test_settleBeforeDueDoesNothing() public {
        uint256 id = _open();
        _settle(id);
        assertTrue(_status(id) == RentalVault.Status.Active);
        assertEq(address(v).balance, 1 ether);
    }

    function test_settleTwicePaysOnce() public {
        uint256 id = _open();
        vm.warp(block.timestamp + 1 hours + WINDOW + 1);
        _settle(id);
        _settle(id);
        assertEq(renter.balance, 10 ether);
        assertEq(address(v).balance, 0);
    }

    function test_settleOnlyFromProxy() public {
        uint256 id = _open();
        vm.expectRevert(RentalVault.NotAllowed.selector);
        v.settleDue(rvm, id);
    }

    function test_settleOnlyFromOurReactiveContract() public {
        uint256 id = _open();
        vm.prank(address(proxy));
        vm.expectRevert(RentalVault.NotAllowed.selector);
        v.settleDue(makeAddr("someone else"), id);
    }

    function test_cannotClaimAfterDeadline() public {
        uint256 id = _open();
        vm.warp(block.timestamp + 1 hours + WINDOW + 1);
        vm.prank(lender);
        vm.expectRevert(RentalVault.TooLate.selector);
        v.claimDamage(id, 0.1 ether);
    }

    function test_cannotClaimMoreThanDeposit() public {
        uint256 id = _open();
        vm.prank(lender);
        vm.expectRevert(RentalVault.BadInput.selector);
        v.claimDamage(id, 1 ether + 1);
    }

    function test_onlyRenterCanDispute() public {
        uint256 id = _open();
        vm.prank(lender);
        v.claimDamage(id, 0.1 ether);
        vm.prank(lender);
        vm.expectRevert(RentalVault.NotAllowed.selector);
        v.disputeClaim(id);
    }

    function test_feesNeverTouchDeposits() public {
        _open();
        vm.prank(address(proxy));
        vm.expectRevert(abi.encodeWithSelector(RentalVault.ReserveTooLow.selector, 0.01 ether, 0));
        v.pay(0.01 ether);

        vm.deal(address(this), 1 ether);
        (bool ok,) = address(v).call{value: 0.05 ether}("");
        assertTrue(ok);
        assertEq(v.reserve(), 0.05 ether);
        vm.prank(address(proxy));
        v.pay(0.01 ether);
        assertEq(v.reserve(), 0.04 ether);
        assertEq(v.totalLocked(), 1 ether);
    }

    function test_coverDebtFromReserve() public {
        vm.deal(address(v), 0.02 ether);
        proxy.setDebt(0.015 ether);
        v.coverDebt();
        assertEq(address(proxy).balance, 0.015 ether);
    }

    function test_rejectingRecipientCanWithdrawLater() public {
        Rejecter bad = new Rejecter();
        vm.deal(address(bad), 1 ether);
        vm.prank(address(bad));
        uint256 id = v.openRental{value: 1 ether}(lender, uint64(block.timestamp + 1 hours), WINDOW);
        vm.prank(lender);
        v.markReturned(id);
        assertEq(v.owed(address(bad)), 1 ether);
        assertEq(v.reserve(), 0);
        bad.allow();
        vm.prank(address(bad));
        v.withdraw();
        assertEq(address(bad).balance, 1 ether);
        assertEq(v.totalLocked(), 0);
    }

    // ------------------------------------------------ public settle() fallback

    function test_publicSettleBeforeDueReverts() public {
        uint256 id = _open();
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(RentalVault.WrongStatus.selector);
        v.settle(id);
    }

    function test_publicSettleOwnerSilentRefundsRenter() public {
        uint256 id = _open();
        vm.warp(block.timestamp + 1 hours + WINDOW + 1);
        vm.prank(makeAddr("stranger"));
        v.settle(id);
        assertEq(renter.balance, 10 ether);
        assertEq(lender.balance, 0);
        assertEq(v.totalLocked(), 0);
    }

    function test_publicSettleRenterSilentPaysClaim() public {
        uint256 id = _open();
        vm.prank(lender);
        v.claimDamage(id, 0.4 ether);
        vm.warp(block.timestamp + WINDOW + 1);
        vm.prank(lender);
        v.settle(id);
        assertEq(lender.balance, 0.4 ether);
        assertEq(renter.balance, 9.6 ether);
    }

    function test_publicSettleUnresolvedDisputeSplits() public {
        uint256 id = _open();
        vm.prank(lender);
        v.claimDamage(id, 0.4 ether);
        vm.prank(renter);
        v.disputeClaim(id);
        vm.warp(block.timestamp + WINDOW + 1);
        vm.prank(renter);
        v.settle(id);
        assertEq(lender.balance, 0.2 ether);
        assertEq(renter.balance, 9.8 ether);
    }

    function test_publicSettleAfterReactiveSettleReverts() public {
        uint256 id = _open();
        vm.warp(block.timestamp + 1 hours + WINDOW + 1);
        _settle(id);
        vm.expectRevert(RentalVault.WrongStatus.selector);
        v.settle(id);
        assertEq(renter.balance, 10 ether);
    }

    function test_reactiveSettleAfterPublicSettlePaysOnce() public {
        uint256 id = _open();
        vm.warp(block.timestamp + 1 hours + WINDOW + 1);
        v.settle(id);
        _settle(id); // late callback: must be a no-op
        assertEq(renter.balance, 10 ether);
        assertEq(v.totalLocked(), 0);
    }
}

contract Rejecter {
    bool open;
    function allow() external { open = true; }
    receive() external payable { require(open, "no"); }
}
