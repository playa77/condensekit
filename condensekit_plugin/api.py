"""FastAPI router factory mounted at /api/plugins/condensekit by Hermes."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, Body, HTTPException, Query

from .errors import BusyError, CondenseError, ValidationError
from .service import ServiceRegistry


def _call(fn: Callable[[], Any]) -> Any:
    try:
        return fn()
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except BusyError as exc:
        raise HTTPException(status_code=409, detail={"message": str(exc), "code": "busy"}) from exc
    except CondenseError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def build_router(dashboard_services: Any) -> APIRouter:
    """Build the backend router bound to Hermes's DashboardServices factory."""
    router = APIRouter()
    registry = ServiceRegistry(dashboard_services)

    def service():
        return registry.get()

    @router.get("/bootstrap")
    def bootstrap() -> dict:
        return _call(lambda: service().bootstrap())

    @router.get("/settings")
    def get_settings() -> dict:
        return _call(lambda: service().public_config())

    @router.put("/settings")
    def put_settings(body: dict = Body(...)) -> dict:
        return _call(lambda: service().update_settings(body))

    @router.post("/settings/reset")
    def reset_settings() -> dict:
        return _call(lambda: service().reset_settings())

    @router.get("/batch")
    def get_batch() -> dict:
        return _call(lambda: service().batch_store.snapshot())

    @router.post("/batch/entries")
    def add_entries(body: dict = Body(...)) -> dict:
        return _call(lambda: service().add_entries(body))

    @router.patch("/batch/entries/{entry_id}")
    def update_entry(entry_id: str, body: dict = Body(...)) -> dict:
        def action():
            svc = service()
            return {"entry": svc.batch_store.update(entry_id, body), "batch": svc.batch_store.snapshot()}
        return _call(action)

    @router.delete("/batch/entries/{entry_id}")
    def delete_entry(entry_id: str) -> dict:
        def action():
            svc = service()
            svc.batch_store.remove(entry_id)
            return {"batch": svc.batch_store.snapshot()}
        return _call(action)

    @router.post("/batch/reorder")
    def reorder_batch(body: dict = Body(...)) -> dict:
        def action():
            svc = service()
            ids = body.get("ids")
            if not isinstance(ids, list):
                raise ValidationError("ids must be a list")
            return {"batch": svc.batch_store.reorder(ids)}
        return _call(action)

    @router.post("/batch/clear")
    def clear_batch() -> dict:
        def action():
            svc = service()
            return {"batch": svc.batch_store.clear()}
        return _call(action)

    @router.post("/batch/run")
    def run_batch(body: dict | None = Body(default=None)) -> dict:
        def action():
            if body is None:
                return {"run": service().start_batch()}
            if not isinstance(body, dict):
                raise ValidationError("Run options must be an object")
            parallel_llm = body.get("parallel_llm")
            if "parallel_llm" in body and not isinstance(parallel_llm, bool):
                raise ValidationError("parallel_llm must be a boolean")
            entry_ids = body.get("entry_ids") if "entry_ids" in body else None
            if "entry_ids" in body and (
                not isinstance(entry_ids, list)
                or not all(isinstance(entry_id, str) and entry_id for entry_id in entry_ids)
            ):
                raise ValidationError("entry_ids must be a list of task ids")
            return {"run": service().start_batch(parallel_llm=parallel_llm, entry_ids=entry_ids)}
        return _call(action)

    @router.get("/runs")
    def list_runs() -> dict:
        return _call(lambda: {"runs": service().batch_store.list_runs()})

    @router.get("/runs/{run_id}")
    def get_run(run_id: str) -> dict:
        def action():
            run = service().runner.run(run_id)
            if run is None:
                raise CondenseError("Unknown run")
            return run
        return _call(action)

    @router.post("/runs/{run_id}/cancel")
    def cancel_run(run_id: str) -> dict:
        return _call(lambda: {"run": service().cancel_batch(run_id)})

    @router.post("/runs/{run_id}/retry-failed")
    def retry_failed(run_id: str) -> dict:
        return _call(lambda: service().retry_failed(run_id))

    @router.get("/logs")
    def logs(after: int = Query(0, ge=0), limit: int = Query(300, ge=1, le=1000)) -> dict:
        def action():
            svc = service()
            return {"lines": svc.logs(after, limit), "next": svc.bootstrap()["log_seq"]}
        return _call(action)

    @router.post("/text/transform")
    def start_text_transform(body: dict = Body(...)) -> dict:
        return _call(lambda: service().text_tools.submit(body.get("text"), body.get("action")))

    @router.get("/text/transform/{job_id}")
    def get_text_transform(job_id: str) -> dict:
        return _call(lambda: service().text_tools.get(job_id))

    @router.post("/text/transform/{job_id}/cancel")
    def cancel_text_transform(job_id: str) -> dict:
        return _call(lambda: service().text_tools.cancel(job_id))

    @router.get("/status")
    def status() -> dict:
        return {"state": "running"}

    return router
