// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {AbstractReactive} from "reactive-lib/base/AbstractReactive.sol";
import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";

/// @title ReturnLockReactive
/// @notice Lives on Reactive Network. Mirrors every open rental's deadline from the
///         RentalVault events, and on each cron tick asks the vault to settle the
///         rentals whose deadline has passed. No bot, no keeper, no admin.
contract ReturnLockReactive is AbstractReactive {
    /// @dev Cron events come from the legacy system contract on Reactive Network.
    address internal constant CRON_SOURCE = 0x0000000000000000000000000000000000fffFfF;

    uint256 internal constant RENTAL_OPENED =
        uint256(keccak256("RentalOpened(uint256,address,address,uint256,uint64,uint64)"));
    uint256 internal constant CLAIM_OPENED = uint256(keccak256("ClaimOpened(uint256,uint256,uint64)"));
    uint256 internal constant CLAIM_DISPUTED = uint256(keccak256("ClaimDisputed(uint256,uint64)"));
    uint256 internal constant RENTAL_CLOSED = uint256(keccak256("RentalClosed(uint256,uint256,uint256)"));

    uint64 internal constant CALLBACK_GAS_LIMIT = 300_000;
    /// @dev After asking for a settlement, wait this long before asking again
    ///      (covers clock drift between chains and a failed callback).
    uint256 public constant RETRY_AFTER = 120;
    uint256 public constant MAX_SETTLEMENTS_PER_TICK = 10;

    uint256 public immutable originChainId;
    address public immutable vault;
    uint256 public immutable cronTopic;

    uint256[] internal _open;
    mapping(uint256 => uint256) internal _slot; // id => index in _open, plus one
    mapping(uint256 => uint256) public dueAt; // id => unix time to act after

    event Tracked(uint256 indexed id, uint256 dueAt);
    event Untracked(uint256 indexed id);
    event SettlementRequested(uint256 indexed id);

    constructor(uint256 originChainId_, address vault_, uint256 cronTopic_) payable {
        originChainId = originChainId_;
        vault = vault_;
        cronTopic = cronTopic_;

        SYSTEM.subscribe(originChainId_, vault_, RENTAL_OPENED, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(originChainId_, vault_, CLAIM_OPENED, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(originChainId_, vault_, CLAIM_DISPUTED, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(originChainId_, vault_, RENTAL_CLOSED, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(block.chainid, CRON_SOURCE, cronTopic_, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    /// @dev Never reverts on an unexpected log: a revert is still billed.
    function react(LogRecord calldata log) external onlySystem {
        if (log.contractAddress == CRON_SOURCE && log.topic0 == cronTopic) {
            _tick();
            return;
        }
        if (log.chainId != originChainId || log.contractAddress != vault) return;

        uint256 id = log.topic1;
        if (log.topic0 == RENTAL_OPENED) {
            (,, uint64 deadline) = abi.decode(log.data, (uint256, uint64, uint64));
            _track(id, deadline);
        } else if (log.topic0 == CLAIM_OPENED) {
            (, uint64 deadline) = abi.decode(log.data, (uint256, uint64));
            _track(id, deadline);
        } else if (log.topic0 == CLAIM_DISPUTED) {
            uint64 deadline = abi.decode(log.data, (uint64));
            _track(id, deadline);
        } else if (log.topic0 == RENTAL_CLOSED) {
            _untrack(id);
        }
    }

    function openCount() external view returns (uint256) {
        return _open.length;
    }

    function openIds() external view returns (uint256[] memory) {
        return _open;
    }

    /// @notice Lets anyone settle this contract's debt to the system contract from its balance.
    function coverDebt() external {
        _coverDebt();
    }

    function _tick() internal {
        uint256 requested;
        uint256 n = _open.length;
        for (uint256 i; i < n && requested < MAX_SETTLEMENTS_PER_TICK; ++i) {
            uint256 id = _open[i];
            if (block.timestamp <= dueAt[id]) continue;
            dueAt[id] = block.timestamp + RETRY_AFTER;
            ++requested;
            SYSTEM.requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0({
                chainId: originChainId,
                recipient: vault,
                gasLimit: CALLBACK_GAS_LIMIT,
                payload: abi.encodeWithSignature("settleDue(address,uint256)", address(0), id)
            }));
            emit SettlementRequested(id);
        }
    }

    function _track(uint256 id, uint256 deadline) internal {
        if (_slot[id] == 0) {
            _open.push(id);
            _slot[id] = _open.length;
        }
        dueAt[id] = deadline;
        emit Tracked(id, deadline);
    }

    function _untrack(uint256 id) internal {
        uint256 slot = _slot[id];
        if (slot == 0) return;
        uint256 last = _open[_open.length - 1];
        _open[slot - 1] = last;
        _slot[last] = slot;
        _open.pop();
        delete _slot[id];
        delete dueAt[id];
        emit Untracked(id);
    }
}
