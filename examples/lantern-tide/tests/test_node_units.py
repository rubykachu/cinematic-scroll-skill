"""Run the Node unit tests (mix rules, character rig, speck field); Node 20+ is picked from nvm when needed."""
import os
import subprocess
import unittest

from harness import DEMO_DIR, _node_env


class NodeUnitTests(unittest.TestCase):
    def test_node_unit_tests_pass(self):
        result = subprocess.run(["node", "--test", "tests/audio-core.test.mjs", "tests/character.test.mjs", "tests/perf.test.mjs", "tests/motion.test.mjs"], cwd=DEMO_DIR, env=_node_env(),
                                capture_output=True, text=True)
        print("\n" + "\n".join(l for l in result.stdout.splitlines() if l.startswith(("✔", "✖", "ℹ pass", "ℹ fail"))))
        self.assertEqual(result.returncode, 0, result.stdout[-3000:] + result.stderr[-1000:])


if __name__ == "__main__":
    unittest.main()
