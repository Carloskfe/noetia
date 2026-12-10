#!/usr/bin/env python3
"""NEM-027 E-1A-R2: legacy-serving policy guard (PD-6). Extends ../../r1/harness/compatibility_v2.py, which is
imported unchanged as a historical file.

PD-6: no mandatory protocol upgrade until compatibility evidence and adoption justify it, AND the PO separately
authorizes it. So 'enforce' (refusing legacy access) is unavailable without an explicit PO authorization record.
The default for an incompatible (K2) change stays 'withhold'. K3 stays blocked, and so does K2 activation
itself. TTL-based drainage is never a selectable strategy.
"""
import os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'r1', 'harness'))
import compatibility_v2 as v2      # noqa: E402

compatible = v2.compatible
simulate = v2.simulate
retirement_ok = v2.retirement_ok


def legacy_policy(change_class, requested, po_enforcement_authorization=None):
    """Returns (strategy | None, reason). po_enforcement_authorization must be a non-empty reference string."""
    if change_class in ('K0', 'K1'):
        return ('atomic', 'compatible_by_construction') if requested in (None, 'atomic') else (None, 'not_applicable')
    if change_class == 'K3':
        return None, 'K3_blocked'
    if change_class != 'K2':
        return None, 'unknown_class'
    if requested == 'ttl_drain':
        return None, 'ttl_drain_never_accepted'
    if requested in (None, 'withhold'):
        return 'withhold', 'default_no_mandatory_upgrade'
    if requested == 'enforce':
        ok = type(po_enforcement_authorization) is str and po_enforcement_authorization.strip() != ''
        return ('enforce', 'po_authorized') if ok else (None, 'PD-6:separate_po_authorization_required')
    return None, 'unknown_strategy'
