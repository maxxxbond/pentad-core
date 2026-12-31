"""Language-neutral manifest builder, not a second registry or ranker."""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
from pentad_core import action_manifest, ACTION_VERSION, MAX_ACTION_MANIFEST_BYTES


class ActionManifestTests(unittest.TestCase):
    def test_build_fixture_roundtrip_without_mutating_sources(self):
        fixture = json.loads((Path(__file__).parent / "fixtures" / "action-providers-v1.json").read_text())
        self.assertEqual(ACTION_VERSION, 1)
        for provider in fixture["providers"]:
            source = provider["manifest"]
            value = action_manifest(source["actions"])
            self.assertEqual(value, source)
            value["actions"][0]["label"] = "Changed"
            self.assertNotEqual(value, source)

    def test_manifest_rejects_non_json_and_bounds(self):
        for invalid in (None, {}, [float("nan")], [object()], ["x"] * 4097,
                        ["x" * MAX_ACTION_MANIFEST_BYTES]):
            with self.subTest(kind=type(invalid).__name__):
                with self.assertRaises(ValueError):
                    action_manifest(invalid)
