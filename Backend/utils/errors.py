"""
utils/errors.py — Application error type with a user-safe message.

Routes and services raise AppError instead of leaking raw exception text.
main.py converts it into a consistent JSON body: {"detail": "...", "code": "..."}.
"""


class AppError(Exception):
    def __init__(self, status_code: int, message: str, code: str = "error"):
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.code = code
