"""Base64 helpers used to pass text and binary values to psql safely."""
import base64


def encoded(value):
    return base64.b64encode(value).decode('ascii')
