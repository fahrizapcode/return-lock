// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {IPayer} from "reactive-lib/interfaces/IPayer.sol";

/// @title RentalVault (ReturnLock)
/// @notice Holds rental deposits. Rule: silence means agreement.
///  - Owner confirms the return               -> full refund to the renter.
///  - Owner stays silent past the deadline    -> full refund to the renter.
///  - Owner claims damage, renter accepts or
///    stays silent past the window            -> owner gets the claim, renter gets the rest.
///  - Renter disputes and nobody resolves it  -> the claim is split in half.
/// Time-based outcomes are triggered by ReturnLockReactive (Reactive Network)
/// through the Callback Proxy calling settleDue().
/// @dev Callback fees are paid ONLY from the gas reserve (balance minus locked funds),
///      so a callback can never spend a renter's deposit.
contract RentalVault is IPayer {
    enum Status { None, Active, Claimed, Disputed, Closed }

    struct Rental {
        address renter;
        address owner;
        uint128 deposit;
        uint128 claimAmount;
        uint64 returnBy;
        uint64 window;
        uint64 deadline;
        Status status;
    }

    uint64 public constant MIN_WINDOW = 60;
    uint64 public constant MAX_WINDOW = 30 days;

    IPayable public immutable callbackProxy;
    address public immutable admin;

    /// @notice Reactive contract allowed to trigger settleDue (its address is injected by the proxy).
    address public reactive;

    uint256 public rentalCount;
    uint256 public totalLocked; // deposits still held + payouts owed but not yet withdrawn
    mapping(uint256 => Rental) public rentals;
    mapping(address => uint256) public owed;

    event RentalOpened(
        uint256 indexed id, address indexed renter, address indexed owner,
        uint256 deposit, uint64 returnBy, uint64 deadline
    );
    event ClaimOpened(uint256 indexed id, uint256 amount, uint64 deadline);
    event ClaimDisputed(uint256 indexed id, uint64 deadline);
    event RentalClosed(uint256 indexed id, uint256 toOwner, uint256 toRenter);
    event ReactiveSet(address reactive);

    error NotAllowed();
    error BadInput();
    error WrongStatus();
    error TooLate();
    error NothingOwed();
    error ReserveTooLow(uint256 required, uint256 available);

    constructor(IPayable callbackProxy_) {
        callbackProxy = callbackProxy_;
        admin = msg.sender;
    }

    /// @notice Gas top-ups for callback fees.
    receive() external payable {}

    function setReactive(address reactive_) external {
        if (msg.sender != admin) revert NotAllowed();
        reactive = reactive_;
        emit ReactiveSet(reactive_);
    }

    // ------------------------------------------------------------------ renter

    function openRental(address owner_, uint64 returnBy_, uint64 window_) external payable returns (uint256 id) {
        if (msg.value == 0 || msg.value > type(uint128).max) revert BadInput();
        if (owner_ == address(0) || owner_ == msg.sender) revert BadInput();
        if (returnBy_ <= block.timestamp) revert BadInput();
        if (window_ < MIN_WINDOW || window_ > MAX_WINDOW) revert BadInput();

        id = ++rentalCount;
        uint64 deadline = returnBy_ + window_;
        rentals[id] = Rental({
            renter: msg.sender,
            owner: owner_,
            deposit: uint128(msg.value),
            claimAmount: 0,
            returnBy: returnBy_,
            window: window_,
            deadline: deadline,
            status: Status.Active
        });
        totalLocked += msg.value;
        emit RentalOpened(id, msg.sender, owner_, msg.value, returnBy_, deadline);
    }

    function acceptClaim(uint256 id) external {
        Rental storage r = rentals[id];
        if (msg.sender != r.renter) revert NotAllowed();
        if (r.status != Status.Claimed) revert WrongStatus();
        _close(id, r.claimAmount);
    }

    function disputeClaim(uint256 id) external {
        Rental storage r = rentals[id];
        if (msg.sender != r.renter) revert NotAllowed();
        if (r.status != Status.Claimed) revert WrongStatus();
        if (block.timestamp > r.deadline) revert TooLate();
        r.status = Status.Disputed;
        r.deadline = uint64(block.timestamp) + r.window;
        emit ClaimDisputed(id, r.deadline);
    }

    // ------------------------------------------------------------------- owner

    function markReturned(uint256 id) external {
        Rental storage r = rentals[id];
        if (msg.sender != r.owner) revert NotAllowed();
        if (r.status != Status.Active) revert WrongStatus();
        _close(id, 0);
    }

    function claimDamage(uint256 id, uint256 amount) external {
        Rental storage r = rentals[id];
        if (msg.sender != r.owner) revert NotAllowed();
        if (r.status != Status.Active) revert WrongStatus();
        if (block.timestamp > r.deadline) revert TooLate();
        if (amount == 0 || amount > r.deposit) revert BadInput();
        r.status = Status.Claimed;
        r.claimAmount = uint128(amount);
        r.deadline = uint64(block.timestamp) + r.window;
        emit ClaimOpened(id, amount, r.deadline);
    }

    // -------------------------------------------------------- reactive callback

    /// @notice Called by the Callback Proxy. `rvm` is overwritten by Reactive Network
    ///         with the address of the reactive contract that requested the callback.
    /// @dev Never reverts when the rental is not due, so early or repeated callbacks are harmless.
    function settleDue(address rvm, uint256 id) external {
        if (msg.sender != address(callbackProxy)) revert NotAllowed();
        if (rvm != reactive) revert NotAllowed();
        _settle(id);
    }

    /// @notice Fallback for when the reactive loop is down (e.g. out of lREACT):
    ///         anyone may apply the same time-based rule once a rental is due.
    ///         Outcomes are identical to settleDue, so this cannot favour the caller.
    function settle(uint256 id) external {
        if (!_isDue(rentals[id])) revert WrongStatus();
        _settle(id);
    }

    function _settle(uint256 id) internal {
        Rental storage r = rentals[id];
        if (block.timestamp <= r.deadline) return;

        if (r.status == Status.Active) {
            _close(id, 0);                  // owner silent -> renter refunded
        } else if (r.status == Status.Claimed) {
            _close(id, r.claimAmount);      // renter silent -> claim paid
        } else if (r.status == Status.Disputed) {
            _close(id, r.claimAmount / 2);  // unresolved -> split
        }
    }

    function isDue(uint256 id) external view returns (bool) {
        return _isDue(rentals[id]);
    }

    function _isDue(Rental storage r) internal view returns (bool) {
        return (r.status == Status.Active || r.status == Status.Claimed || r.status == Status.Disputed)
            && block.timestamp > r.deadline;
    }

    // ----------------------------------------------------------------- payouts

    function withdraw() external {
        uint256 amt = owed[msg.sender];
        if (amt == 0) revert NothingOwed();
        owed[msg.sender] = 0;
        totalLocked -= amt;
        (bool ok,) = msg.sender.call{value: amt}("");
        if (!ok) revert NotAllowed();
    }

    function _close(uint256 id, uint256 toOwner) internal {
        Rental storage r = rentals[id];
        uint256 deposit = r.deposit;
        uint256 toRenter = deposit - toOwner;
        r.status = Status.Closed;
        totalLocked -= deposit;
        emit RentalClosed(id, toOwner, toRenter);
        _send(r.owner, toOwner);
        _send(r.renter, toRenter);
    }

    function _send(address to, uint256 amount) internal {
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount, gas: 50_000}("");
        if (!ok) {
            owed[to] += amount;
            totalLocked += amount;
        }
    }

    // ------------------------------------------------------- callback fee side

    /// @notice Balance available for callback fees: never includes deposits.
    function reserve() public view returns (uint256) {
        return address(this).balance - totalLocked;
    }

    /// @inheritdoc IPayer
    function pay(uint256 amount) external {
        if (msg.sender != address(callbackProxy)) revert NotAllowed();
        _payProxy(amount);
    }

    /// @notice Settles any outstanding callback debt from the gas reserve.
    function coverDebt() external {
        _payProxy(callbackProxy.debt(address(this)));
    }

    function _payProxy(uint256 amount) internal {
        if (amount == 0) return;
        uint256 available = reserve();
        if (amount > available) revert ReserveTooLow(amount, available);
        (bool ok,) = payable(address(callbackProxy)).call{value: amount}("");
        if (!ok) revert NotAllowed();
    }
}
