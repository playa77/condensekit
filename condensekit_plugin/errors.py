"""Typed failures shared by acquisition, engines, orchestration and the API."""


class CondenseError(Exception):
    """Base for expected, user-reportable failures."""


class ValidationError(CondenseError):
    pass


class ConfigError(CondenseError):
    pass


class ExtractionError(CondenseError):
    pass


class UnsupportedSourceError(ExtractionError):
    pass


class ModelError(CondenseError):
    def __init__(self, message: str, *, status: int | None = None):
        super().__init__(message)
        self.status = status


class ModelAuthError(ModelError):
    pass


class RateLimitError(ModelError):
    pass


class WebFetchError(CondenseError):
    def __init__(self, message: str, *, status: int | None = None):
        super().__init__(message)
        self.status = status


class TranscriptError(CondenseError):
    pass


class HermesRunError(CondenseError):
    pass


class OutputExists(CondenseError):
    """A non-destructive output allocation found an existing artifact."""


class OutputWriteError(CondenseError):
    pass


class Cancelled(CondenseError):
    pass


class RevisionConflict(CondenseError):
    def __init__(self, message: str, *, head: str | None = None):
        super().__init__(message)
        self.head = head


class BusyError(CondenseError):
    pass
