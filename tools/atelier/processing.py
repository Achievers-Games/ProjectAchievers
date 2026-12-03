"""Exécution des tâches : les modèles restent derrière le verrou de calcul de la file."""

import threading
import traceback

import import_v2
import pipeline


def run_next(queue):
    """Traiter au plus une tâche ; séparable de la boucle et testable sans lancer de modèle."""
    item = queue.claim_next()
    if item is None:
        return False
    name = item["name"]
    try:
        with queue.work:
            if "rebuild" in item:
                pipeline.rebuild(queue.sortie / name, item["rebuild"])
            else:
                prepare = import_v2.prepare if item.get("v2") else pipeline.prepare
                prepare(queue.entree / item["file"], queue.sortie, name)
        queue.complete(name)
    except Exception as error:  # noqa: BLE001 — une carte ne doit pas arrêter les suivantes
        traceback.print_exc()
        queue.fail(name, error)
    return True


def worker(queue, stop=None):
    stop = stop if stop is not None else threading.Event()
    while not stop.is_set():
        try:
            queue.scan()
            if run_next(queue):
                continue
        except Exception:  # noqa: BLE001 — le dossier d'entrée peut être indisponible un moment
            traceback.print_exc()
        stop.wait(2)
