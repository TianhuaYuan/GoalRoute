"""Declarative base, naming convention and opaque identifier helpers.

U-11: internal keys are BIGINT; public identifiers are opaque ULIDs. Clients
must not parse them.
"""

from __future__ import annotations

import secrets
import time

from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase

NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_N_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def new_public_id() -> str:
    """Return a 26-character ULID (48-bit millisecond timestamp + 80 random bits)."""

    value = (int(time.time() * 1000) << 80) | secrets.randbits(80)
    encoded = []
    for _ in range(26):
        encoded.append(_CROCKFORD[value & 0x1F])
        value >>= 5
    return "".join(reversed(encoded))


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)
