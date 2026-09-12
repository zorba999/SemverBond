# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }
"""
Which transfer path can actually pay an externally-owned account?

`gl.get_contract_at(addr).emit_transfer()` resolves the recipient as a GenVM
contract, so paying a plain wallet fails the triggered message with
"Contract <addr> not found" while the calling transaction still reports
SUCCESS. That is how a refund can silently not happen.

`gl.evm.contract_interface` sends through EthSend with empty calldata, which
on an EVM chain is exactly a plain native transfer and should reach a wallet.

This contract exists only to settle that question on the real network. It is
not part of the dapp.
"""

from genlayer import *


@gl.evm.contract_interface
class Payee:
    """Any address, treated as an EVM recipient rather than a GenVM contract."""

    class View:
        pass

    class Write:
        pass


class RefundProbe(gl.Contract):
    attempts: DynArray[str]

    def __init__(self):
        pass

    @gl.public.write.payable
    def pay_back_evm(self) -> str:
        """Refund the caller through the EVM path."""
        amount = u256(int(gl.message.value))
        Payee(gl.message.sender_address).emit_transfer(value=amount)
        self.attempts.append(f"evm {int(amount)}")
        return "evm transfer queued"

    @gl.public.write.payable
    def pay_back_genvm(self) -> str:
        """Refund the caller through the GenVM path, the one that fails."""
        amount = u256(int(gl.message.value))
        gl.get_contract_at(gl.message.sender_address).emit_transfer(
            value=amount, on="finalized"
        )
        self.attempts.append(f"genvm {int(amount)}")
        return "genvm transfer queued"

    @gl.public.write.payable
    def keep(self) -> str:
        """Accept value and hold it, as a control."""
        self.attempts.append(f"kept {int(gl.message.value)}")
        return "kept"

    @gl.public.write.payable
    def __on_errored_message__(self) -> None:
        """
        A failed outbound transfer returns its value here.

        Records who the runtime says the sender is, because restoring the
        credit correctly depends on being able to identify the recipient the
        failed payout was meant for.
        """
        self.attempts.append(
            f"returned value={int(gl.message.value)}"
            f" sender={gl.message.sender_address.as_hex}"
            f" origin={gl.message.origin_address.as_hex}"
            f" self={gl.message.contract_address.as_hex}"
        )

    @gl.public.view
    def held(self) -> str:
        return str(int(gl.get_contract_at(gl.message.contract_address).balance))

    @gl.public.view
    def log(self) -> list:
        return [str(a) for a in self.attempts]
