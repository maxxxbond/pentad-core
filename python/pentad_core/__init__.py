"""Small v1 value builders, not a launcher or transport. GPL-3.0-only."""
import json

WIRE_VERSION = 1
MAX_REQUEST_BYTES = 1024 * 1024
MAX_SAFE_ID = 2 ** 53 - 1


def file_job(operation, inputs=(), options=None, *, text=None):
    """Build the existing Pentad file.run payload. A one-shot Tools CLI takes this *unwrapped*."""
    if not isinstance(operation, str) or not operation:
        raise ValueError("expected an operation name")
    if not isinstance(inputs, (tuple, list)) or not all(isinstance(s, str) for s in inputs):
        raise ValueError("expected a list of input file URIs")
    if options is not None and not isinstance(options, dict):
        raise ValueError("expected an options object")
    if text is not None and not isinstance(text, str):
        raise ValueError("expected a text string")
    value = {"operation": operation, "inputs": list(inputs), "options": dict(options or {})}
    if text is not None:
        value["text"] = text
    return value


def _positive_id(ident):
    if type(ident) is not int or not (1 <= ident <= MAX_SAFE_ID):
        raise ValueError("invalid worker request id")


def line(value):
    """UTF-8 JSONL encoding; reject non-JSON values and enforce the v1 byte limit."""
    body = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")
    if len(body) > MAX_REQUEST_BYTES:
        raise ValueError("worker request exceeds 1 MiB")
    return body + b"\n"


def request(ident, op, payload, timeout_ms=120000):
    _positive_id(ident)
    if not isinstance(op, str) or not op or not isinstance(payload, dict):
        raise ValueError("invalid worker request")
    if type(timeout_ms) is not int or not 1 <= timeout_ms <= 3600000:
        raise ValueError("invalid worker timeout in milliseconds")
    return {"type":"request","id":ident,"op":op,"payload":payload,"timeoutMs":timeout_ms}


def cancel(ident):
    _positive_id(ident)
    return {"type":"cancel", "id":ident}


ACTION_VERSION = 1
MAX_ACTION_MANIFEST_BYTES = 2 * 1024 * 1024


def action_manifest(actions):
    """Build portable provider metadata; the host's v1 registry validates
    descriptors and binds the provider identity. This builder does not grant
    access or run any action. Return an independent JSON-compatible value."""
    if not isinstance(actions, (tuple, list)) or len(actions) > 4096:
        raise ValueError("invalid action manifest")
    try:
        raw = json.dumps({"protocol": ACTION_VERSION, "actions": list(actions)},
                         ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")
    except (TypeError, ValueError, UnicodeError, RecursionError):
        raise ValueError("invalid action manifest") from None
    if len(raw) > MAX_ACTION_MANIFEST_BYTES:
        raise ValueError("action manifest exceeds limit")
    return json.loads(raw)
