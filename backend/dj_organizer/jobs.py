"""One long task at a time, in the background, with progress the interface can poll.

Only one, because they work on the same files: organizing while an export reads them would break it.
"""

import threading
from collections.abc import Callable

from .errors import ConflictError, UserError, problem


class Cancelled(Exception):
    pass


class JobRunner:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cancel = threading.Event()
        self._thread: threading.Thread | None = None
        self._state = self._new(0, None, "idle")

    @staticmethod
    def _new(number: int, kind: str | None, status: str) -> dict:
        return {
            "id": number,
            "kind": kind,
            "status": status,  # idle, running, done, failed or cancelled
            "done": 0,
            "total": 0,
            "current": "",
            "result": None,
            "error": None,
        }

    def snapshot(self) -> dict:
        with self._lock:
            return dict(self._state)

    def start(self, kind: str, task: Callable[[Callable], dict]) -> dict:
        with self._lock:
            if self._state["status"] == "running":
                raise ConflictError("Another task is still running.", "busy")
            self._cancel.clear()
            self._state = self._new(self._state["id"] + 1, kind, "running")
            snapshot = dict(self._state)
            self._thread = threading.Thread(target=self._run, args=(task,), daemon=True)
            self._thread.start()
            return snapshot

    def cancel(self) -> None:
        """Stops after the file in progress. What was already done stays done."""
        self._cancel.set()

    def wait(self, timeout: float | None = None) -> dict:
        if self._thread:
            self._thread.join(timeout)
        return self.snapshot()

    def _progress(self, done: int, total: int, current: str = "") -> None:
        self._update(done=done, total=total, current=current)
        if self._cancel.is_set() and done < total:
            raise Cancelled

    def _update(self, **changes) -> None:
        with self._lock:
            self._state.update(changes)

    def _run(self, task: Callable[[Callable], dict]) -> None:
        try:
            self._update(result=task(self._progress), status="done")
        except Cancelled:
            self._update(status="cancelled")
        except UserError as error:
            self._update(status="failed", error=error.wire())
        except Exception as error:  # the interface must hear about it, whatever it is
            self._update(
                status="failed",
                error=problem("unexpected", f"Unexpected problem: {error}", detail=str(error)),
            )
