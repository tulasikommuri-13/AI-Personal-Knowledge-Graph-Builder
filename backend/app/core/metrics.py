"""Prometheus metrics shared by API, ingestion, and storage adapters."""
from prometheus_client import Counter, Histogram
from functools import wraps

HTTP_REQUESTS = Counter("knovi_http_requests_total", "HTTP requests", ["method", "route", "status"])
HTTP_LATENCY = Histogram("knovi_http_request_duration_seconds", "HTTP request latency", ["method", "route"])
INGESTION_STATUS = Counter("knovi_ingestion_status_total", "Ingestion transitions", ["status"])
STORE_OPERATIONS = Counter("knovi_store_operations_total", "Storage operations", ["store", "operation", "result"])
STORE_FAILURES = Counter("knovi_store_failures_total", "Storage operation failures", ["store", "operation"])


def instrument(store: str, operation: str):
    """Count operation success/failure while preserving the callable signature."""
    def decorate(fn):
        @wraps(fn)
        def wrapped(*args, **kwargs):
            try:
                result = fn(*args, **kwargs)
            except Exception:
                STORE_OPERATIONS.labels(store, operation, "error").inc()
                STORE_FAILURES.labels(store, operation).inc()
                raise
            STORE_OPERATIONS.labels(store, operation, "success").inc()
            return result
        return wrapped
    return decorate
