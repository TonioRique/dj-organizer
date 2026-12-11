"""Problems the user can act on.

Each carries a stable `code` and its `params` next to the English message, so the interface
can say the same thing in the language it is showing. The command line prints the message.
"""


class UserError(ValueError):
    """A problem the user can act on. The message is shown as is on the command line."""

    def __init__(self, message: str, code: str = "user", **params: object) -> None:
        super().__init__(message)
        self.code = code
        self.params = params

    def wire(self) -> dict:
        return problem(self.code, str(self), **self.params)


class ConflictError(UserError):
    """The request no longer matches the current state (busy, or an outdated preview)."""


def problem(code: str, message: str, **params: object) -> dict:
    return {"code": code, "message": message, "params": params}


def file_problem(file: str, code: str, message: str) -> dict:
    """Something that went wrong with one file while the rest went on."""
    return {"file": file, "code": code, "message": message}


def os_problem(file: str, error: OSError) -> dict:
    # The operating system already words its messages in the user's language.
    return file_problem(file, "os", error.strerror or str(error))
