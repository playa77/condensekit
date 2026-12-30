"""FastAPI router factory mounted at /api/plugins/condensekit by Hermes."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, Body, HTTPException, Query

from .errors import BusyError, CondenseError, RevisionConflict, ValidationError
from .service import ServiceRegistry


def _call(fn: Callable[[], Any]) -> Any:
    try:
        return fn()
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RevisionConflict as exc:
        raise HTTPException(status_code=409, detail={"message": str(exc), "head_rev": exc.head}) from exc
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
    def run_batch() -> dict:
        return _call(lambda: {"run": service().start_batch()})

    @router.get("/runs")
    def list_runs() -> dict:
        return _call(lambda: {"runs": service().batch_store.list_runs()})

    @router.get("/runs/{run_id}")
    def get_run(run_id: str) -> dict:
        def action():
            run = service().runner.run(run_id)
            if run is None:
                raise CondenseError("Unknown batch run")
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

    @router.get("/workdocs")
    def list_workdocs() -> dict:
        return _call(lambda: {"documents": service().work_store.list_documents()})

    @router.post("/workdocs")
    def create_workdoc(body: dict = Body(...)) -> dict:
        return _call(lambda: service().create_workdoc(body))

    @router.get("/workdocs/{doc_id}")
    def get_workdoc(doc_id: str, revision: str | None = Query(None)) -> dict:
        return _call(lambda: service().work_store.get(doc_id, revision))

    @router.put("/workdocs/{doc_id}")
    def save_workdoc(doc_id: str, body: dict = Body(...)) -> dict:
        def action():
            text = body.get("text")
            parent = body.get("parent")
            if not isinstance(text, str) or not isinstance(parent, str):
                raise ValidationError("Saving needs text and parent revision")
            return service().work_store.save(
                doc_id, text=text, parent=parent,
                operation=str(body.get("operation", "edit")), meta=body.get("meta") or {},
            )
        return _call(action)

    @router.post("/workdocs/{doc_id}/apply")
    def apply_proposed(doc_id: str, body: dict = Body(...)) -> dict:
        def action():
            result_rev = body.get("result_rev")
            parent = body.get("parent")
            if not isinstance(result_rev, str) or not isinstance(parent, str):
                raise ValidationError("Applying needs result_rev and parent")
            return service().work_store.replace_head_from(
                doc_id, source_rev=result_rev, parent=parent, operation="apply",
                meta={"result_rev": result_rev},
            )
        return _call(action)

    @router.post("/workdocs/{doc_id}/transform")
    def transform_workdoc(doc_id: str, body: dict = Body(...)) -> dict:
        def action():
            parent = body.get("parent")
            operation = body.get("operation")
            if not isinstance(parent, str) or operation not in {"translate", "proofread"}:
                raise ValidationError("Transform needs parent and operation translate|proofread")
            return service().quick.submit(
                doc_id, parent_rev=parent, operation=operation, target=str(body.get("target", "auto")),
            )
        return _call(action)

    @router.delete("/workdocs/{doc_id}")
    def delete_workdoc(doc_id: str) -> dict:
        def action():
            service().work_store.delete(doc_id)
            return {"ok": True}
        return _call(action)

    @router.get("/quick/{job_id}")
    def get_quick_job(job_id: str) -> dict:
        return _call(lambda: service().quick.get(job_id))

    @router.post("/quick/{job_id}/cancel")
    def cancel_quick_job(job_id: str) -> dict:
        return _call(lambda: service().quick.cancel(job_id))

    @router.get("/status")
    def status() -> dict:
        return {"state": "running"}

    return router
