"""Démarrage de l'atelier en développement et dans l'application Windows."""

import argparse
import os
import socket
import sys
import threading
import webbrowser
from pathlib import Path

import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parent))
from http_api import app_for  # noqa: E402
from work_queue import Queue  # noqa: E402
from processing import worker  # noqa: E402
import import_v2  # noqa: E402


def serve_desktop(queue):
    token = os.environ.pop("ACHIEVERS_ATELIER_SESSION")
    server = uvicorn.Server(uvicorn.Config(
        app_for(queue, token), log_level="warning", timeout_graceful_shutdown=1,
    ))

    def wait_for_window():
        sys.stdin.readline()
        server.should_exit = True

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen(socket.SOMAXCONN)
        print(f"ATELIER_PORT={listener.getsockname()[1]}", flush=True)
        threading.Thread(target=wait_for_window, daemon=True).start()
        server.run(sockets=[listener])


def main():
    parser = argparse.ArgumentParser(description="Atelier des cartes animées")
    parser.add_argument("--entree", required=True, help="Dossier surveillé : les images à transformer")
    parser.add_argument("--sortie", required=True, help="Dossier des cartes produites")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--sans-navigateur", action="store_true")
    parser.add_argument("--desktop", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--import-v2", type=Path, help="Ajouter un dossier ou lot de cartes v2 à la file")
    parser.add_argument("--comparer", action="store_true", help="Préparer aussi les mêmes images avec l’ancien pipeline")
    args = parser.parse_args()
    if args.import_v2:
        queue = Queue(args.entree, args.sortie)
        queue.entree.mkdir(parents=True, exist_ok=True)
        count = import_v2.enqueue(args.import_v2, queue.entree, args.comparer,
                                  {item["file"] for item in queue.items.values()})
        print(f"{count} carte(s) v2 ajoutée(s).")
        return
    if sys.platform == "win32":
        preload_scipy()
    queue = Queue(args.entree, args.sortie)
    queue.entree.mkdir(parents=True, exist_ok=True)
    queue.sortie.mkdir(parents=True, exist_ok=True)
    threading.Thread(target=worker, args=(queue,), daemon=True).start()
    if args.desktop:
        serve_desktop(queue)
        return
    if not args.sans_navigateur:
        threading.Timer(1.5, lambda: webbrowser.open(f"http://localhost:{args.port}")).start()
    uvicorn.run(app_for(queue), host="127.0.0.1", port=args.port, log_level="warning")


def preload_scipy():
    # Charger les extensions BLAS et sparse sur le thread principal avant les requêtes.
    # Sous Windows, leur premier chargement peut bloquer la création d'un thread AnyIO.
    from scipy.sparse import csgraph, linalg  # noqa: F401


if __name__ == "__main__":
    main()
