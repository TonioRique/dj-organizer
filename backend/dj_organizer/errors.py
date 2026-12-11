class UserError(ValueError):
    """A problem the user can act on. The message is shown as is."""


class ConflictError(UserError):
    """The request no longer matches the current state (busy, or an outdated preview)."""
