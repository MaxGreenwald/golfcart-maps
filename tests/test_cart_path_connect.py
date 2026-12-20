"""Isolated cart paths join the legal street graph. Node cases live in cart_path_connect.test.mjs."""
import os
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class CartPathConnect(unittest.TestCase):
    def test_node_cart_path_connect(self):
        script = os.path.join(ROOT, "tests", "cart_path_connect.test.mjs")
        r = subprocess.run(["node", "--test", script], capture_output=True, text=True, timeout=90)
        self.assertEqual(r.returncode, 0, r.stdout + "\n" + r.stderr)


if __name__ == "__main__":
    unittest.main()
