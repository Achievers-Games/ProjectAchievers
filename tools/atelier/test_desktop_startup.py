"""Le protocole de démarrage utilisé par WebView2, éprouvé dans un vrai processus isolé."""

import os
from pathlib import Path
import queue
import subprocess
import sys
import tempfile
import threading
import time
import unittest

import httpx


class DesktopStartupTests(unittest.TestCase):
    def test_desktop_port_session_and_shutdown_from_another_working_directory(self):
        script = Path(__file__).resolve().with_name("server.py")
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            child = subprocess.Popen(
                [sys.executable, "-B", "-I", "-u", "-X", "utf8", str(script), "--desktop",
                 "--entree", str(root / "input"), "--sortie", str(root / "output")],
                cwd=root, env={**os.environ, "ACHIEVERS_ATELIER_SESSION": "startup-test"},
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                text=True, encoding="utf-8",
            )
            messages = queue.Queue()
            logs = []

            def read_port():
                for line in child.stdout:
                    logs.append(line)
                    if line.startswith("ATELIER_PORT="):
                        messages.put(int(line.partition("=")[2]))
                        return

            reader = threading.Thread(target=read_port, daemon=True)
            reader.start()
            try:
                try:
                    port = messages.get(timeout=25)
                except queue.Empty:
                    self.fail("Le moteur n'a pas annoncé son port : " + "".join(logs))
                with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False) as client:
                    for attempt in range(50):
                        try:
                            response = client.get("/")
                            break
                        except httpx.ConnectError:
                            if attempt == 49:
                                raise
                            time.sleep(0.1)
                    self.assertEqual(response.status_code, 403)
                    headers = {"X-Atelier-Session": "startup-test"}
                    self.assertEqual(client.get("/", headers=headers).status_code, 200)
                    self.assertEqual(client.get("/api/queue", headers=headers).json(), [])
                    self.assertEqual(client.get("/galerie", headers=headers).status_code, 200)
                    self.assertEqual(client.get("/cards/shared/card-engine.js", headers=headers).status_code, 200)
                child.stdin.close()
                self.assertEqual(child.wait(timeout=10), 0)
            finally:
                if child.poll() is None:
                    child.kill()
                    child.wait(timeout=5)
                if not child.stdin.closed:
                    child.stdin.close()
                reader.join(timeout=2)
                child.stdout.close()


if __name__ == "__main__":
    unittest.main()
