"""
Shared fixtures for SemverBond direct-mode tests.

Direct mode runs the real GenVM in-process with no server, so these are
fast enough to run on every change. Web and LLM calls are mocked, which
means these tests cover contract logic and the settlement ledger, not
validator agreement: that is what the integration tests are for.
"""

import json
import os
import sys
import tempfile

import pytest

# gltest 0.29.2 loads a contract by writing the encoded message to a temp
# file, dup'ing it onto stdin, and then unlinking it. POSIX allows deleting
# a file that still has an open handle; Windows does not, so every direct
# test dies with WinError 32 before the contract is even loaded.
#
# The unlink is pure cleanup, so make it non-fatal and let the OS reclaim
# the file. Narrowed to PermissionError on paths inside the temp directory,
# so it cannot mask a real unlink failure in the project.
if sys.platform == "win32":  # pragma: no cover - platform shim
    _TMP = os.path.realpath(tempfile.gettempdir())
    _real_unlink = os.unlink

    def _tolerant_unlink(path, *args, **kwargs):
        try:
            return _real_unlink(path, *args, **kwargs)
        except PermissionError:
            if os.path.realpath(str(path)).startswith(_TMP):
                return None
            raise

    os.unlink = _tolerant_unlink


CONTRACT = "contracts/semver_bond.py"

GEN = 10**18
BOND = GEN // 2  # 0.5 GEN
STAKE = GEN // 200  # 0.005 GEN

REPO = "acme/widget"
CONTROL_URL = r".*raw\.githubusercontent\.com/acme/widget/HEAD/\.semverbond.*"
REGISTRY_URL = r".*registry\.npmjs\.org/widget.*"
COMMITS_URL = r".*api\.github\.com/repos/acme/widget/commits/.*"
COMPARE_URL = r".*api\.github\.com/repos/acme/widget/compare/.*"

POLICY = (
    "Public API means every name exported from src/index.js. "
    "Anything under src/internal/ is not public unless it appears in the docs. "
    "Removing a documented export is a major release and requires a "
    "deprecation notice shipped one release earlier."
)

WEAK_POLICY = (
    "We reserve the right to change any behaviour in any release for any "
    "reason. Users are expected to read the release notes before upgrading. "
    "Nothing here is guaranteed to keep working across versions at all."
)


def addr_hex(account):
    """
    Fixture accounts are raw 20-byte values; the contract speaks 0x-hex.

    Used both to build the `.semverbond` body the control proof looks for
    and to address the credits ledger, which is keyed by hex string.

    Fixtures hand back raw bytes, while values read back out of the VM come
    through as Address, so accept either.
    """
    if hasattr(account, "as_hex"):
        return account.as_hex
    if isinstance(account, str):
        return account if account.startswith("0x") else "0x" + account
    return "0x" + bytes(account).hex()


def sha(char):
    """A well-formed 40-char commit id, so _resolve_sha accepts it."""
    return char * 40


@pytest.fixture
def bond(direct_vm, direct_deploy, direct_alice):
    """A deployed contract with acme/widget registered and control proven."""
    contract = direct_deploy(CONTRACT)
    mock_identity(direct_vm, direct_alice)
    mock_policy_grade(direct_vm, strength=80)

    direct_vm.sender = direct_alice
    direct_vm.deal(direct_alice, 100 * GEN)
    direct_vm.value = BOND
    contract.register_package("npm", "widget", REPO, POLICY)
    direct_vm.value = 0
    return contract


def mock_identity(vm, owner_address):
    """Both halves of the identity proof resolve successfully."""
    vm.mock_web(
        CONTROL_URL,
        {"status": 200, "body": f"maintainer = {addr_hex(owner_address)}"},
    )
    vm.mock_web(
        REGISTRY_URL,
        {
            "status": 200,
            "body": json.dumps(
                {"name": "widget", "repository": {"url": f"git+https://github.com/{REPO}.git"}}
            ),
        },
    )


def mock_policy_grade(vm, strength, note="graded"):
    vm.mock_llm(
        r"(?s).*rate how ENFORCEABLE.*",
        json.dumps({"strength": strength, "note": note}),
    )


def mock_refs(vm, base_ref="v1.0.0", head_ref="v1.1.0"):
    """
    Each ref resolves to its OWN commit.

    Registered per-ref rather than as one pattern, because the contract
    rejects a claim whose two refs land on the same commit, which is
    exactly what a single shared mock would produce.
    """
    vm.mock_web(
        rf".*api\.github\.com/repos/{REPO}/commits/{base_ref}$",
        {"status": 200, "body": json.dumps({"sha": sha("a")})},
    )
    vm.mock_web(
        rf".*api\.github\.com/repos/{REPO}/commits/{head_ref}$",
        {"status": 200, "body": json.dumps({"sha": sha("b")})},
    )


def mock_compare(vm, files=None, commits=None):
    payload = {
        "status": "ahead",
        "total_commits": len(commits or []),
        "files": files
        if files is not None
        else [
            {
                "filename": "src/index.js",
                "status": "modified",
                "additions": 3,
                "deletions": 9,
                "patch": "@@ -1,9 +1,3 @@\n-export function parse(input) {}\n+// removed",
            }
        ],
        "commits": [{"commit": {"message": m}} for m in (commits or ["chore: release"])],
    }
    vm.mock_web(COMPARE_URL, {"status": 200, "body": json.dumps(payload)})


def mock_verdict(vm, breach, tier, confidence=90, change="src/index.js: parse removed"):
    vm.mock_llm(
        r"(?s).*impartial adjudicator.*",
        json.dumps(
            {
                "breach": breach,
                "tier": tier,
                "confidence": confidence,
                "clause": "Removing a documented export is a major release",
                "change": change,
                "reasoning": "test fixture",
            }
        ),
    )
